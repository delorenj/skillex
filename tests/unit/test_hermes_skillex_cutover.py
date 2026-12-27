"""Preservation-first Skillex-only cutover regression tests; no live host writes."""

import importlib.util
from pathlib import Path

import pytest


def helper():
    source = Path(__file__).parents[2] / "scripts/hermes-skillex-cutover.py"
    spec = importlib.util.spec_from_file_location("cutover", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_preview_leaves_alias_and_shared_catalog_untouched(tmp_path):
    shared = tmp_path / "shared"
    shared.mkdir()
    (shared / "SKILL.md").write_text("foreign")
    profile = tmp_path / "pm"
    profile.mkdir()
    (profile / "skills").symlink_to(shared, target_is_directory=True)
    plan = helper().plan_root(profile, set())
    assert plan["alias"]
    assert (profile / "skills").is_symlink()
    assert (shared / "SKILL.md").read_text() == "foreign"
    helper().preserve_root(profile, plan, tmp_path / "quarantine")
    assert not (profile / "skills").is_symlink()
    assert (profile / "skills").is_dir()
    assert (shared / "SKILL.md").read_text() == "foreign"
    assert (tmp_path / "quarantine" / "skills-alias").is_symlink()


def test_real_root_and_owned_child_survive_preservation(tmp_path):
    profile = tmp_path / "pm"
    root = profile / "skills"
    root.mkdir(parents=True)
    target = tmp_path / "canonical"
    target.mkdir()
    (root / "owned").symlink_to(target)
    (root / "foreign").mkdir()
    (root / "foreign" / "SKILL.md").write_text("keep me")
    (root / "foreign" / "upstream").symlink_to(target)  # a link inside: strict policy refuses it
    ino = root.stat().st_ino
    child = (root / "owned").lstat().st_ino
    module = helper()
    plan = module.plan_root(profile, {"owned"})
    module.preserve_root(profile, plan, tmp_path / "quarantine")
    assert root.stat().st_ino == ino
    assert (root / "owned").lstat().st_ino == child
    assert (tmp_path / "quarantine" / "foreign" / "SKILL.md").read_text() == "keep me"


def test_changed_preview_refuses_before_mutation(tmp_path):
    profile = tmp_path / "pm"
    root = profile / "skills"
    root.mkdir(parents=True)
    (root / "foreign").write_text("old")
    module = helper()
    plan = module.plan_root(profile, set())
    (root / "foreign").write_text("new content")
    with pytest.raises(RuntimeError, match="changed"):
        module.preserve_root(profile, plan, tmp_path / "quarantine")
    assert (root / "foreign").read_text() == "new content"
    assert not (tmp_path / "quarantine").exists()


def test_config_only_changes_skill_roots(tmp_path):
    module = helper()
    delta = {"voice": {"enabled": True}}
    updated = module.skill_delta(delta)
    assert updated == {"voice": {"enabled": True}, "skills": {"external_dirs": []}}
    assert delta == {"voice": {"enabled": True}}


def test_hermes_bookkeeping_and_archived_skills_stay_but_an_archived_link_does_not(tmp_path):
    profile = tmp_path / "pm"
    root = profile / "skills"
    (root / ".curator_backups" / "2026-10-01").mkdir(parents=True)
    for name in (".curator_state", ".curator_suppressed", ".sync_state", ".usage.json"):
        (root / name).write_text("{}")
    (root / ".archive" / "old").mkdir(parents=True)
    (root / ".archive" / "old" / "SKILL.md").write_text("# retired")
    (root / ".hub").mkdir()
    (root / ".hub" / "lock.json").write_text('{"version": 1, "installed": {"x": {}}}')
    real = tmp_path / "real-state"
    real.write_text("{}")
    (root / ".sync_state").unlink()
    (root / ".sync_state").symlink_to(real)
    plan = helper().plan_root(profile, set())
    assert sorted(plan["children"]) == [".hub", ".sync_state"]
    (root / ".archive" / "lost").symlink_to(tmp_path)
    plan = helper().plan_root(profile, set())
    assert sorted(plan["children"]) == [".archive", ".hub", ".sync_state"]


def test_category_stubs_and_an_idle_hub_stay_but_seeded_payloads_are_preserved(tmp_path):
    profile = tmp_path / "pm"
    root = profile / "skills"
    (root / "autonomous-ai-agents").mkdir(parents=True)
    (root / "autonomous-ai-agents" / "DESCRIPTION.md").write_text("---\n---\n")
    (root / "creative" / "ascii-art").mkdir(parents=True)
    (root / "creative" / "DESCRIPTION.md").write_text("---\n---\n")
    (root / "creative" / "ascii-art" / "SKILL.md").write_text("# seeded")
    (root / "creative" / "ascii-art" / "upstream").symlink_to(tmp_path)  # a link: not kept
    (root / ".hub" / "index-cache").mkdir(parents=True)
    (root / ".hub" / "quarantine").mkdir()
    (root / ".hub" / "audit.log").write_text("")
    (root / ".hub" / "taps.json").write_text("[]")
    (root / ".hub" / "lock.json").write_text('{"version": 1, "installed": {}}')
    plan = helper().plan_root(profile, set())
    assert sorted(plan["children"]) == ["creative"]


def test_a_refused_desk_keeps_its_receipt_owned_links(tmp_path):
    """profile show on a refused strict desk: managed is null, preserved names the foreign."""
    profile = tmp_path / "pm"
    root = profile / "skills"
    root.mkdir(parents=True)
    (root / "alpha").symlink_to(tmp_path)
    (root / "learned").mkdir()
    (root / "learned" / "SKILL.md").write_text("# learned")
    (root / "foreign").symlink_to(tmp_path)
    (root / ".usage.json").write_text("{}")
    data = {
        "managed": None,
        "preserved": [{"name": "learned"}, {"name": "foreign"}, {"name": ".usage.json"}],
    }
    module = helper()
    owned = module.owned_names(profile, data)
    assert owned == {"alpha"}
    assert sorted(module.plan_root(profile, owned)["children"]) == ["foreign"]
    with pytest.raises(RuntimeError):
        module.owned_names(profile, {"managed": None})
    managed = {
        "managed": [{"name": "alpha", "state": "unchanged"}, {"name": "b", "state": "create"}]
    }
    assert module.owned_names(profile, managed) == {"alpha"}


def test_agent_written_skills_stay_unless_named_like_a_selected_skill(tmp_path):
    profile = tmp_path / "pm"
    root = profile / "skills"
    (root / "devops" / "ci-nightly-fix" / "references").mkdir(parents=True)
    (root / "devops" / "ci-nightly-fix" / "SKILL.md").write_text("# learned")
    (root / "devops" / "ci-nightly-fix" / "references" / "notes.md").write_text("notes")
    (root / "review" / "alpha").mkdir(parents=True)
    (root / "review" / "alpha" / "SKILL.md").write_text("# clash")
    plan = helper().plan_root(profile, set(), frozenset({"alpha"}))
    assert sorted(plan["children"]) == ["review"]
    assert sorted(helper().plan_root(profile, set())["children"]) == []


# The config gate asks THE canonical renderer for the expected config (base + delta + renderer pins).
# A bare deep_merge here once refused every terminal.cwd-pinned PM desk as drift and stripped the pin
# when it wrote (2026-10-18).
RENDERER = Path(
    __import__("os").environ.get(
        "HERMES_PROFILE_RENDERER",
        str(Path.home() / "code/33GOD/hermes-agent-template/scripts/hermes-profile-config.py"),
    )
)


@pytest.mark.skipif(
    not RENDERER.is_file(), reason="canonical hermes-agent-template renderer not on this host"
)
def test_configure_expects_and_preserves_renderer_pins(tmp_path, monkeypatch):
    import yaml

    fleet = tmp_path / "fleet"
    project = tmp_path / "project"
    project.mkdir()
    profile = fleet / "profiles" / "x-pm"
    profile.mkdir(parents=True)
    (fleet / "config.yaml").write_text(
        yaml.safe_dump(
            {
                "terminal": {"backend": "local", "cwd": "."},
                "skills": {"external_dirs": ["legacy"]},
            }
        )
    )
    (fleet / "agents-registry.yaml").write_text(
        yaml.safe_dump({"agents": {"x-pm": {"profile_name": "x-pm", "project_path": str(project)}}})
    )
    (profile / "config.delta.yaml").write_text("{}\n")
    monkeypatch.setenv("HERMES_FLEET_HOME", str(fleet))
    monkeypatch.delenv("HERMES_AGENTS_REGISTRY", raising=False)
    module = helper()
    renderer = module.load_renderer(RENDERER, fleet)
    base = renderer.load_yaml(renderer.BASE)
    cfg = profile / "config.yaml"

    # A stale render (written before the registry row existed) is not drift: it is re-pinned.
    renderer.write_generated(cfg, renderer.deep_merge(base, {}))
    assert module.configure(profile, renderer, apply=True) is True
    config = renderer.load_yaml(cfg)
    assert config["terminal"]["cwd"] == str(project)
    assert config["skills"]["external_dirs"] == []
    assert "terminal" not in renderer.load_yaml(profile / "config.delta.yaml")
    assert config == renderer.expected_config(
        base, renderer.load_yaml(profile / "config.delta.yaml"), "x-pm"
    )
    assert module.configure(profile, renderer, apply=True) is False  # converged: byte no-op

    # Real out-of-band drift is still refused before any write.
    config["operator"] = {"out_of_band": True}
    renderer.write_generated(cfg, config)
    before = cfg.read_bytes()
    with pytest.raises(RuntimeError, match="out-of-band config drift"):
        module.configure(profile, renderer, apply=True)
    assert cfg.read_bytes() == before


def test_hand_maintained_config_with_empty_external_dirs_is_left_untouched(tmp_path, monkeypatch):
    import yaml

    fleet = tmp_path / "fleet"
    profile = fleet / "profiles" / "x-pm"
    profile.mkdir(parents=True)
    (fleet / "config.yaml").write_text(yaml.safe_dump({"skills": {"external_dirs": ["legacy"]}}))
    (fleet / "agents-registry.yaml").write_text(yaml.safe_dump({"agents": {}}))
    cfg, delta = profile / "config.yaml", profile / "config.delta.yaml"
    cfg.write_text("memory:\n  provider: ''\nskills:\n  external_dirs: []\n")
    delta.write_text("skills:\n  external_dirs: []\n")
    monkeypatch.setenv("HERMES_FLEET_HOME", str(fleet))
    monkeypatch.delenv("HERMES_AGENTS_REGISTRY", raising=False)
    module = helper()
    renderer = module.load_renderer(RENDERER, fleet)
    before = (cfg.read_bytes(), delta.read_bytes())
    assert module.configure(profile, renderer, apply=True) is False
    assert (cfg.read_bytes(), delta.read_bytes()) == before

    # An external dir still declared in a hand-maintained config needs an explicit migration.
    cfg.write_text("skills:\n  external_dirs: [legacy]\n")
    with pytest.raises(RuntimeError, match="non-generated config"):
        module.configure(profile, renderer, apply=True)


def _fake_skillex(path, version="0.4.2"):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(f'#!/bin/sh\necho "{version}"\n')
    path.chmod(0o755)
    return path


def test_cli_resolves_like_the_resync_never_from_the_registry_checkout(tmp_path):
    """SKRILL-42: the registry root's dist/ came from a wip branch that predated link
    sources, so the cutover's sync refused a desk the installed CLI would accept."""
    module = helper()
    registry = tmp_path / "registry"
    _fake_skillex(registry / "dist/cli.js", "0.0.1")
    home = tmp_path / "home"
    bare = {"HOME": str(home), "PATH": str(tmp_path / "empty")}
    shim = _fake_skillex(home / ".local/share/mise/shims/skillex")
    argv, env = module.skillex_command(registry, bare)
    assert argv == [str(shim)] and env["PJ_SKILLS_REGISTRY_ROOT"] == str(registry)

    on_path = _fake_skillex(tmp_path / "bin/skillex")
    argv, _ = module.skillex_command(registry, dict(bare, PATH=str(on_path.parent)))
    assert argv == [str(on_path)]

    npm = _fake_skillex(tmp_path / "skillex-npm")
    argv, _ = module.skillex_command(registry, dict(bare, SKILLEX_BIN=str(npm)))
    assert argv == [str(npm)]
    for bad in (str(tmp_path / "missing"), str(tmp_path)):
        with pytest.raises(RuntimeError, match="SKILLEX_BIN="):
            module.skillex_command(registry, dict(bare, SKILLEX_BIN=bad))

    shim.unlink()
    with pytest.raises(RuntimeError, match="no usable skillex CLI"):
        module.skillex_command(registry, bare)
