#!/usr/bin/env python3
"""Explicit, preservation-first PM cutover. Preview by default; never restarts services.

Uses Skillex for selection/ownership and the fleet renderer for configuration.
Foreign objects are renamed into private quarantine, never deleted or adopted.
"""

import argparse
import copy
import datetime
import hashlib
import importlib.util
import json
import os
import stat
import subprocess
import uuid
from pathlib import Path

# Mirrors src/core/profile-policy.ts: Hermes bookkeeping that is never a skill.
SAFE_METADATA = {
    ".usage.json",
    ".usage.json.lock",
    ".curator_state",
    ".curator_suppressed",
    ".sync_state",
    ".bundled_manifest",
    ".curator_ledger.jsonl",
}
SAFE_METADATA_DIRS = {".curator_backups", ".locks"}


HUB_FILES = {"audit.log", "taps.json", "lock.json"}


def _real_dir(path):
    return path.is_dir() and not path.is_symlink()


def category_stub(path):
    """A bundled category holding only DESCRIPTION.md (pre-bf21d8d Hermes seeding)."""
    if not _real_dir(path):
        return False
    entries = list(path.iterdir())
    return (
        len(entries) == 1
        and entries[0].name == "DESCRIPTION.md"
        and entries[0].is_file()
        and not entries[0].is_symlink()
    )


def idle_hub(path):
    """A skills-hub directory that records no install: empty lock and quarantine, caches only."""
    if path.name != ".hub" or not _real_dir(path):
        return False
    for child in path.iterdir():
        if child.is_symlink():
            return False
        if child.is_file() and child.name in HUB_FILES:
            if child.name == "lock.json":
                try:
                    installed = json.loads(child.read_text()).get("installed")
                except (ValueError, AttributeError):
                    return False
                if not isinstance(installed, dict) or installed:
                    return False
        elif child.is_dir() and child.name == "quarantine":
            if any(child.iterdir()):
                return False
        elif child.is_dir() and child.name == "index-cache":
            if any(not entry.is_file() or entry.is_symlink() for entry in child.iterdir()):
                return False
        else:
            return False
    return True


LEARNED_SCAN_LIMIT = 20_000


def learned_skills(path):
    """Skill directory names in an agent-written tree, or None if it holds a link or special file.

    Mirrors learnedSkills in src/core/profile-policy.ts.
    """
    if path.name.startswith("."):
        return None
    return plain_tree_skills(path)


def curator_archive(path):
    """Hermes' store of retired agent-written skills; an archived link is a lost Skillex skill."""
    return path.name == ".archive" and plain_tree_skills(path) is not None


def plain_tree_skills(path):
    if not _real_dir(path):
        return None
    skills, pending, seen = [], [path], 0
    while pending:
        directory = pending.pop()
        for child in directory.iterdir():
            seen += 1
            if seen > LEARNED_SCAN_LIMIT or child.is_symlink():
                return None
            if child.is_dir():
                pending.append(child)
            elif not child.is_file():
                return None
            elif child.name == "SKILL.md":
                skills.append(directory.name)
    return skills


def safe_metadata(path, desired=frozenset()):
    """What strict policy keeps in place: mirrors assertStrictProfile in profile-policy.ts.

    Hermes bookkeeping, bundled category stubs, an idle hub, the curator's archive, and skills the desk's own agent
    wrote, unless one shares its name with a skill Skillex projects (`desired`).
    """
    if path.is_symlink():
        return False
    if path.name in SAFE_METADATA:
        return path.is_file()
    if path.name in SAFE_METADATA_DIRS and path.is_dir():
        return True
    if idle_hub(path) or curator_archive(path):
        return True
    if path.name not in desired and category_stub(path):
        return True
    learned = learned_skills(path)
    return learned is not None and not desired.intersection([path.name, *learned])


def fingerprint(path):
    info = path.lstat()
    value = [info.st_dev, info.st_ino, info.st_mode, info.st_size, info.st_mtime_ns]
    if stat.S_ISLNK(info.st_mode):
        value.append(os.readlink(path))
    elif stat.S_ISREG(info.st_mode):
        value.append(hashlib.sha256(path.read_bytes()).hexdigest())
    elif stat.S_ISDIR(info.st_mode):
        value.append({p.name: fingerprint(p) for p in sorted(path.iterdir())})
    else:
        raise RuntimeError(f"unsupported special object: {path}")
    return value


def plan_root(profile, owned, desired=frozenset()):
    if profile.is_symlink() or not profile.is_dir():
        raise RuntimeError(f"real named profile required: {profile}")
    root = profile / "skills"
    if root.is_symlink():
        return {"alias": True, "root": fingerprint(root), "children": {}}
    if not root.is_dir():
        raise RuntimeError(f"skills root missing or not a directory: {root}")
    children = {
        p.name: fingerprint(p)
        for p in sorted(root.iterdir())
        if p.name not in owned and not safe_metadata(p, desired)
    }
    info = root.lstat()
    return {"alias": False, "root": [info.st_dev, info.st_ino, info.st_mode], "children": children}


def preserve_root(profile, plan, quarantine):
    root = profile / "skills"
    if plan["alias"]:
        if not root.is_symlink() or fingerprint(root) != plan["root"]:
            raise RuntimeError("root alias changed since preview")
    else:
        info = root.lstat()
        if [info.st_dev, info.st_ino, info.st_mode] != plan["root"]:
            raise RuntimeError("root changed since preview")
        for name, expected in plan["children"].items():
            if fingerprint(root / name) != expected:
                raise RuntimeError(f"child changed since preview: {name}")
    quarantine.mkdir(parents=True, mode=0o700, exist_ok=False)
    journal = {"profile": str(profile), "plan": plan, "completed": []}

    def save():
        destination = quarantine / "journal.json"
        temp = quarantine / ".journal.tmp"
        temp.write_text(json.dumps(journal, indent=2) + "\n")
        os.chmod(temp, 0o600)
        os.replace(temp, destination)

    save()
    if plan["alias"]:
        root.rename(quarantine / "skills-alias")
        journal["completed"].append("skills-alias")
        save()
        root.mkdir(mode=0o700)
    else:
        for name in plan["children"]:
            # Recheck immediately before rename; do not remove changed local bytes.
            if fingerprint(root / name) != plan["children"][name]:
                raise RuntimeError(f"child changed during preservation: {name}")
            (root / name).rename(quarantine / name)
            journal["completed"].append(name)
            save()
    return quarantine


def skill_delta(delta):
    value = copy.deepcopy(delta)
    skills = value.setdefault("skills", {})
    if not isinstance(skills, dict):
        raise RuntimeError("skills delta must be a mapping")
    skills["external_dirs"] = []
    return value


def load_renderer(source, fleet):
    os.environ["HERMES_FLEET_HOME"] = str(fleet)
    spec = importlib.util.spec_from_file_location("fleet_config_renderer", source)
    if spec is None or spec.loader is None:
        raise RuntimeError("cannot load the canonical config renderer")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    for name in ("expected_config", "is_render_of", "without_render_pins"):
        if not callable(getattr(module, name, None)):
            raise RuntimeError(
                f"canonical config renderer predates {name}; update hermes-agent-template"
            )
    return module


def configure(profile, renderer, apply=False):
    with renderer.PROFILE_LOCK.ProfileConfigLock(profile):
        cfg = profile / "config.yaml"
        delta_path = profile / "config.delta.yaml"
        for p in (cfg, delta_path):
            if p.is_symlink() or not p.is_file():
                raise RuntimeError(f"regular generated config/delta required: {p}")
        if "GENERATED FILE" not in cfg.read_text()[:1000]:
            # A hand-maintained config cannot be re-rendered without changing the desk's effective
            # config (a render of the team-inbox desk flipped memory.provider and dropped a
            # 1Password binary path). The cutover owns skills.external_dirs and nothing else, so
            # when that is already empty in both files there is nothing to change: leave them be.
            if all(
                not ((renderer.load_yaml(path) or {}).get("skills") or {}).get("external_dirs")
                for path in (cfg, delta_path)
            ):
                return False
            raise RuntimeError(
                f"non-generated config needs explicit config migration: {profile.name}"
            )
        base = renderer.load_yaml(renderer.BASE)
        current = renderer.load_yaml(cfg)
        old_delta = renderer.load_yaml(delta_path)
        # THE expected config is the renderer's (base + delta + every renderer pin). A bare
        # deep_merge here called every terminal.cwd-pinned desk drift and stripped the pin on write.
        if not renderer.is_render_of(current, base, old_delta, profile.name):
            raise RuntimeError(f"out-of-band config drift; absorb/inspect first: {profile.name}")
        delta = skill_delta(old_delta)
        expected = renderer.expected_config(base, delta, profile.name)
        # Renderer-owned pins may be refreshed; anything else outside external_dirs may not move.
        before_other = renderer.without_render_pins(current)
        after_other = renderer.without_render_pins(expected)
        for value in (before_other, after_other):
            value.get("skills", {}).pop("external_dirs", None)
        if before_other != after_other:
            raise RuntimeError("renderer would change unrelated configuration")
        changed = current != expected or old_delta != delta
        if apply and changed:
            renderer.backup([cfg, delta_path], "skillex-only")
            temporary = profile / f".skills-delta-{uuid.uuid4().hex}"
            with temporary.open("x") as handle:
                os.chmod(temporary, 0o600)
                handle.write(renderer.dump_yaml(delta))
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temporary, delta_path)
            renderer.write_generated(cfg, expected)
        return changed


def cli(command, env=None):
    result = subprocess.run(command, text=True, capture_output=True, timeout=90, env=env, cwd="/")
    try:
        value = json.loads(result.stdout)
    except ValueError:
        raise RuntimeError(f"Skillex returned non-JSON: exit {result.returncode}") from None
    return value


def _resync_module():
    source = Path(__file__).resolve().with_name("hermes-skillex-resync.py")
    spec = importlib.util.spec_from_file_location("hermes_skillex_resync", source)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def skillex_command(registry_root, environ=os.environ):
    """The Skillex CLI argv prefix and child environment, resolved exactly as
    hermes-skillex-resync.py resolves it: $SKILLEX_BIN, a skillex on PATH, the
    mise shim, `mise which skillex`, each probed for a new enough version.

    It never falls back to <registry-root>/dist/cli.js. The registry root is a
    working tree; whatever branch it has checked out (SKRILL-42: a wip branch
    whose build predated link sources) must not decide which CLI cuts a desk
    over, or the cutover and the resync judge the same desk differently.
    """
    resync = _resync_module()
    try:
        argv0, env, _version = resync.resolve_skillex(dict(environ), registry_root)
    except resync.SkillexUnavailableError as error:
        raise RuntimeError(str(error)) from None
    return [argv0], env


def owned_names(profile, data):
    """Entry names Skillex owns in the desk's skills root, from one `profile show`.

    A desk that strict policy refuses reports `managed: null`, but still lists every local entry
    it does not own under `preserved` (receipt identities decide ownership). Reading `managed`
    alone there counted zero owned links and planned to quarantine every receipt-owned link.
    """
    managed = data.get("managed")
    if managed is not None:
        return {item["name"] for item in managed if item["state"] in ("unchanged", "update")}
    preserved = data.get("preserved")
    if preserved is None:
        raise RuntimeError("profile show reported neither managed nor preserved entries")
    root = profile / "skills"
    if root.is_symlink() or not root.is_dir():
        return set()
    foreign = {item["name"] for item in preserved}
    return {child.name for child in root.iterdir()} - foreign


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--project", type=Path, required=True)
    parser.add_argument("--fleet-home", type=Path, default=Path.home() / ".hermes")
    parser.add_argument("--registry-root", type=Path, required=True)
    parser.add_argument("--renderer", type=Path, required=True)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.profile == "default" or not all(
        c.islower() or c.isdigit() or c in "-_" for c in args.profile
    ):
        raise RuntimeError("only explicit valid named PM profiles may be cut over")
    profile = args.fleet_home / "profiles" / args.profile
    executable, env = skillex_command(args.registry_root)
    command = [*executable, "profile"]
    shared = ["--hermes-root", str(args.fleet_home), "--registry-root", str(args.registry_root)]
    show = cli(
        [*command, "show", args.profile, "--project", str(args.project), *shared, "--json"], env
    )
    if show["exit"] not in (0, 3, 6):
        raise RuntimeError(f"selection refused: {show['findings']}")
    data = show.get("data")
    if data is None or data.get("pending"):
        raise RuntimeError("unresolved profile or pending recovery requires inspection")
    owned = owned_names(profile, data)
    desired = frozenset(item["name"] for item in (data.get("managed") or []))
    plan = plan_root(profile, owned, desired)
    renderer = load_renderer(args.renderer, args.fleet_home)
    config_change = configure(profile, renderer)
    # Validate selection independently for an alias before changing its root.
    if plan["alias"]:
        validation = cli(
            [
                *executable,
                "status",
                "--scope",
                "project",
                "--project",
                str(args.project),
                "--registry-root",
                str(args.registry_root),
                "--json",
            ],
            env,
        )
        # 6 is activation drift in the project root, not a selection problem.
        if validation["exit"] not in (0, 6):
            raise RuntimeError(f"selection preflight refused: {validation['findings']}")
    summary = {
        "profile": args.profile,
        "project": str(args.project),
        "alias": plan["alias"],
        "preserve": sorted(plan["children"]),
        "owned": len(owned),
        "config_change": config_change,
        "applied": False,
    }
    if args.apply:
        stamp = datetime.datetime.now().strftime("%Y%m%dT%H%M%S") + "-" + uuid.uuid4().hex[:8]
        quarantine = args.fleet_home / ".skill-quarantine" / args.profile / stamp
        if plan["alias"] or plan["children"]:
            preserve_root(profile, plan, quarantine)
            summary["quarantine"] = str(quarantine)
        configure(profile, renderer, apply=True)
        result = cli(
            [
                *command,
                "sync",
                args.profile,
                "--project",
                str(args.project),
                *shared,
                "--skillex-only",
                "--json",
            ],
            env,
        )
        summary.update(
            applied=result["exit"] == 0, exit=result["exit"], findings=result["findings"]
        )
        if result["exit"] != 0:
            print(json.dumps(summary))
            return result["exit"]
        check = cli(
            [
                *command,
                "sync",
                args.profile,
                "--project",
                str(args.project),
                *shared,
                "--dry-run",
                "--json",
            ],
            env,
        )
        if check["exit"] != 0 or check["data"]["changes"]:
            raise RuntimeError("post-cutover sync is not converged")
        summary["idempotent"] = True
    print(json.dumps(summary))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(json.dumps({"error": str(error)}))
        raise SystemExit(3) from None
