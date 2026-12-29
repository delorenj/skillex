---
name: skillex-skill-registry
description: Operate the Skillex catalog, sets, packs, activation roots, and canonical command authoring. Use for importing, selecting, syncing, diagnosing skills, or creating a slash command for a nested procedure with optional project or agent bindings. Content review belongs to skill-maintenance; native command adapters to the platform; hook dialect generation to agent-config-fanout.
---

# Skillex registry

For portable interactive reports and small tools, read [interactive artifact authoring](subskills/interactive-artifacts/SUBSKILL.md).
For creating, updating, or inspecting a canonical slash command around a lazy-loaded procedure, including project or named-agent bindings, read [canonical command authoring](subskills/canonical-commands/SUBSKILL.md). The authoring contract lives here; native adapter plumbing stays with the platform.

- Repo-owned hub skills live in their owning repositories; `all-skills` is the
  catalog for wild and vendored third-party definitions. Resolve ownership before editing.

## Generated CLI commands

The list below is derived from this hub's `usage.kdl` by `skillex skill commands --path skills/skillex-skill-registry`. Regenerate the KDL from the built CLI's `--usage-spec` when its registrations change; `skillex skill lint --path skills/skillex-skill-registry` reports drift.

<!-- skillex:commands:start -->
- `skillex` — `--usage-spec`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill list` — `--query <QUERY>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill show` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill create` — `--description <DESCRIPTION>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill import` — `--name <NAME>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill commands` — `--path <PATH>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex skill lint` — `--path <PATH>`, `--max-lines <MAX_LINES>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex graph` — `--context <CONTEXT>`, `--focus <FOCUS>`, `--depth <DEPTH>`, `--no-lint`, `--lint-wild`, `--html <HTML>`, `--serve`, `--listen <LISTEN>`, `--hermes-root <HERMES_ROOT>`, `--hermes-agent <HERMES_AGENT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set list` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set show` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set create` — `--dry-run`, `--from-root <FROM_ROOT>`, `--from <FROM>`, `--import`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set add` — `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex set remove` — `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack list` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack show` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack create` — `--description <DESCRIPTION>`, `--dry-run`, `--from-root <FROM_ROOT>`, `--from <FROM>`, `--import`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V`, `--version <VERSION>`
- `skillex pack add` — `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack remove` — `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex pack verify` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad freeze` — `--dry-run`, `--replace`, `--no-commands`, `--state-home <STATE_HOME>`, `--timeout-ms <TIMEOUT_MS>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V`, `--version <VERSION>`
- `skillex bmad status` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad explain` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad spec` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad spec build` — `--client <CLIENT>`, `--project-name <PROJECT_NAME>`, `--core <CORE>`, `--spec-path <SPEC_PATH>`, `--include-observed-runtime`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad plan` — `--adopt-committed-runtime`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex bmad apply` — `--adopt-committed-runtime`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex preserve` — `--project <PROJECT>`, `--override <OVERRIDE>`, `--apply`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex init` — `--scope <SCOPE>`, `-g --global`, `--project <PROJECT>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex enable` — `--scope <SCOPE>`, `-g --global`, `--project <PROJECT>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex disable` — `--scope <SCOPE>`, `-g --global`, `--project <PROJECT>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex inherit` — `--project <PROJECT>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex normalize` — `--base-set <BASE_SET>`, `--apply`, `--scope <SCOPE>`, `-g --global`, `--project <PROJECT>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex import` — `--name <NAME>`, `--ref <REF>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex add` — `-p --project <PROJECT>`, `-g --global`, `--name <NAME>`, `--ref <REF>`, `--dry-run`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex sync` — `--scope <SCOPE>`, `--project <PROJECT>`, `--dry-run`, `--exit-code`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex status` — `--scope <SCOPE>`, `--project <PROJECT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex explain` — `--scope <SCOPE>`, `--project <PROJECT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex doctor` — `--scope <SCOPE>`, `--project <PROJECT>`, `--sources-only`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex vendor` — `--source <SOURCE>`, `--checkout <CHECKOUT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex vendor list` — `--source <SOURCE>`, `--checkout <CHECKOUT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex vendor show` — `--source <SOURCE>`, `--checkout <CHECKOUT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex vendor status` — `--source <SOURCE>`, `--checkout <CHECKOUT>`, `--upstream`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex vendor sync` — `--source <SOURCE>`, `--checkout <CHECKOUT>`, `--dry-run`, `--adopt`, `--discard-local-edits`, `--prune`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex source` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex source refresh` — `--dry-run`, `--no-fetch`, `--no-lint`, `--fetch-timeout <FETCH_TIMEOUT>`, `--lock-timeout <LOCK_TIMEOUT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex profile` — `--hermes-root <HERMES_ROOT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex profile list` — `--hermes-root <HERMES_ROOT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex profile show` — `--hermes-root <HERMES_ROOT>`, `--project <PROJECT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex profile sync` — `--hermes-root <HERMES_ROOT>`, `--project <PROJECT>`, `--dry-run`, `--skillex-only`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex migrate` — `--apply`, `--scope <SCOPE>`, `--project <PROJECT>`, `--profile <PROFILE>`, `--hermes-root <HERMES_ROOT>`, `--mapping <MAPPING>`, `--sources-file <SOURCES_FILE>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex integrations` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex integrations retire-mise` — `--project <PROJECT>`, `-g --global`, `--file <FILE>`, `--dry-run`, `--apply`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex clients` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex clients parity` — `--project <PROJECT>`, `--profile <PROFILE>`, `--hermes-root <HERMES_ROOT>`, `--kimi-dialect <KIMI_DIALECT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex clients isolate` — `--client <CLIENT>`, `--project <PROJECT>`, `--override-permissions`, `--dry-run`, `--apply`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex clients unisolate` — `--client <CLIENT>`, `--project <PROJECT>`, `--override-permissions`, `--dry-run`, `--apply`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex clients verify` — `--client <CLIENT>`, `--project <PROJECT>`, `--session <SESSION>`, `--agent <AGENT>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex root` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex root adopt` — `--project <PROJECT>`, `--map <MAP>`, `--replace-pack <REPLACE_PACK>`, `--replace-prefix <REPLACE_PREFIX>`, `--dry-run`, `--apply`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex receipt` — `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex receipt list` — `--state <STATE>`, `--namespace <NAMESPACE>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
- `skillex receipt retire` — `--all-stale`, `--dry-run`, `--apply`, `--force`, `--backup-dir <BACKUP_DIR>`, `--json`, `--registry-root <REGISTRY_ROOT>`, `-V --version`
<!-- skillex:commands:end -->

## Global availability — user-confirmed 2026-10-27

Global skills are available to EVERY employee, regardless of role, profile,
project or specialist set. Effective skills are the deduplicated union of the
shared global selection and the employee/project-specific selection. A set may
replace its scope-owned root or loadout; it must not suppress global skills.
Do not interpret `inherit_global: false` in an internal role-selection manifest
as authority to remove the global layer, or call a larger union a leak. Verify
both layers through the owning adapter. Strict ownership excludes foreign skill
payloads and unrelated discovery roots, not the approved global selection.

## Scope-owned root model — user-confirmed 2026-10-10

- **Skill root:** a directory where an agent looks for skills, almost always
  named `skills/`.
- **Global skill root:** a directory an agent automatically loads skills from
  regardless of project scope.
- **Canonical skill root:** Skillex's SSOT discovery root: `~/.agents/skills/`
  globally and `<project>/.agents/skills/` per project. Client roots alias it.
- **Skill set replaces a root.** The manifest declares optional **`"set": "name"`
  as a string**, never `sets`, an array, or an object (user correction 2026-10-11).
  Omit the field for no set. Selecting it replaces the canonical root with a
  symlink to that set's skill root. There can only be one set per manifest.
- **Skill pack populates a root.** Selecting a pack adds its members as individual
  skill symlinks to the existing root. Ten distinct additional members mean ten
  additional links, not a whole-root alias. Packs are composable.

**Sets select the root; packs add skills to it.** These operations are not synonyms
and are not determined by global versus project scope.

The writable catalog for wild and vendored definitions is `~/code/skillex/all-skills/<name>/`;
repo-owned hubs are maintained in their owning repositories. Do not confuse definition
ownership with the canonical skill root. Sets and packs reference definitions, never copied
payloads. Host-owned `.system` skills remain installer-owned.

Older installed CLI behavior and recalled claims that packs are exclusive or
replace roots are drift, not product authority. Preview before sync; stop if a
plan contradicts this model. The user chose **scope-owned derivation** for pack
additions to a shared set: derive a local selection and switch only that scope,
never write through the shared root alias. A project set replaces its own
scoped selection only; global discovery remains available to every employee.
Use supported adapters and runtime verification to prove global + scoped union.

The Node correction provides `normalize`, `root adopt`, source-backed
`set create` / `pack create`, and OpenCode `clients isolate|verify|unisolate`.
Confirm installed help/version before use. Legacy multi-set normalization needs
an explicit `--base-set`; old exclusive-pack roots need an explicit membership
decision. Root family replacement requires paired `--replace-pack NAME@VERSION`
and `--replace-prefix NAME-` plus user authority for the version change. The
whole original root is durable recovery content, not disposable cache. Only
Holocene is authorized for the current live pilot; fixture success is not a
fleet rollout.

Hermes PMs are **Skillex-only**, with a real per-profile `skills/` projection,
not a whole-root alias to the default Hermes catalog. `skillex profile sync
<name> --project <repo> --skillex-only` establishes persistent strict ownership
and bundled opt-out. Preview first with `--dry-run --json`; a foreign child is
an explicit preservation/migration decision, never implicit adoption or deletion.
Clear PM `skills.external_dirs` through the owning locked delta/config renderer:
external archives or bundled roots defeat exclusive selection. Keep local
archives outside every discovery root. Normal sync must honor the strict policy
on later runs; dropping the flag does not permit overlays.

Strict desks resync themselves. A desk's receipt records the `all-skills` HEAD, so
every catalog commit leaves each one `sync pending` (`skillex profile show` exit 6);
the user unit `skillex-hermes-resync.path` (HEAD moved) and the
`skillex-hermes-resync` Candybar (every 15 minutes; there is no `.timer`, Candybar
is the single clock) run `scripts/hermes-skillex-resync.py` in the Skillex repo,
which strict-syncs the pending ones and re-checks them. Give it about 20 seconds after a
commit and look with `scripts/install-hermes-resync.sh status`; the log is
`~/.local/state/skillex/hermes-resync.jsonl` plus `hermes-resync.last.json`. A desk
it reports `refused` (exit 3) holds foreign or unowned content and is left
untouched: never hand-edit it, quarantine through `scripts/hermes-skillex-cutover.py`
(preview, then `--apply`). Contract: `docs/implementation/hermes-skillex-resync.md`.

## Direct import and add

- `skillex import URL` copies the selected skill subtree into `all-skills/` with
  provenance: no fork, no gitlink, no activation. GitHub `tree/<ref>/<path>` URLs
  identify one skill, not the entire repository. For a reproducible GitHub tree
  import, preview a named branch or tag with `skillex import
  https://github.com/<owner>/<repo>/tree/<ref>/<path> --ref <ref> --dry-run --json`,
  check the resolved `data.source.commit` against the reviewed revision, then import
  and verify the actual receipt and `.source.yaml` still name that commit. Stop if
  they differ: a branch may move between preview and import. Retain the source
  license and provenance; successful import alone does not prove activation.
- `skillex add URL` imports only if absent, then activates in the current project
  (or `-p PATH`); outside a project it selects global (or explicit `-g`). A repo
  without a manifest is still a project, not permission to change global skills.
- Existing definitions are never silently overwritten or refreshed. Preview with
  `--dry-run`; verify the installed version exposes these commands first.
- Repeated adds must converge without duplicate links. Partial import/activation
  failures report what succeeded; never claim rollback of an imported definition.

## Deliver a generated skill when the shared checkout is dirty

1. Inspect the candidate's base, owned paths and the shared catalog's Git status;
   record hashes of overlapping dirty files. Preserve foreign edits and resolve
   their ownership before reconciling: a historical patch receipt identifies a
   contributor, not necessarily the current file owner or even its resolved path.
2. Verify in an isolated worktree: compare the source CLI's `--usage-spec`
   byte-for-byte with the candidate `usage.kdl`, preview `skillex skill commands
   --path <candidate-skill> --dry-run --json`, and run focused source tests against
   that explicit candidate. Require the preview to report both `changed:false` and
   `skipped:false`: a skipped generator proves no parity. Neither candidate check
   proves the installed canonical skill matches.
3. Before landing a source-only change, resolve actual global and profile discovery
   links and the executable's launcher to their source checkouts: a shared-checkout
   edit may immediately expose skill or CLI bytes without any sync. Inspect current
   source-refresh declarations and hook index, HEAD watchers, registered schedules,
   and applicable CI publication paths; use `skillex source refresh --dry-run
   --no-fetch --json` as a read-only preview. A failed or skipped refresh, dirty
   checkout, or prior registry snapshot is not an activation guard. If propagation
   conflicts with the authorized boundary, preserve the candidates and coordinate
   a supported containment and landing sequence with the owners; do not change a
   guard, service, or schedule without separate authority.
4. After ownership and the activation boundary are resolved, independently review
   any reconciled delta and land from a fresh remote baseline, then pin the parent
   to the verified remote catalog commit—not a diverged shared checkout HEAD that
   may contain unrelated work. Read back canonical content and run the owning
   source's final gates before reporting delivery; remote landing, discovery, and
   runtime activation are distinct proofs. Until then, retain the candidate and
   hand back the blocker.

## PM authoring and activation

- Edit the owning repository's hub for repo-owned skills, or canonical `all-skills/<name>/`
  for wild/vendored skills, not `$HERMES_HOME/skills`. Confirm ownership before editing.
- Use `skillex vendor sync` for declared upstream sources or `skillex skill import`
  for an accepted import; inspect the installed command's help for arguments.
- Change a `.agents/skills.json` selection or `skillex set add <set> <names...>` /
  `skillex pack add <ref> <names...>`, then preview and sync the affected scope.
- For a PM, use `skillex profile show <name> --project <repo> --json` and the
  strict profile sync command above. Whole-root aliases need `skillex migrate
  --profile <name> --project <repo>` preview/apply first; migration preserves
  foreign children, so it is not by itself a Skillex-only cutover.
- Never use Hermes hub install, local `skill_manage create`, fallback copies,
  or shell symlinks as PM activation writers. Read tools remain useful; maintain
  skill bodies at their canonical owner and select them explicitly.

## No skill-operation mise tasks — user policy 2026-10-10

Assume every existing mise task that manages skills is wrong. Remove it; do not
repin it, repair the wrapper, or create a replacement mise task. Invoke `skillex`
directly. This includes sync/provision/activation/migration wrappers and their
skill-task dependencies, watchers, and enter-hook invocations. Preserve unrelated
build/test/env tasks and runtime/tool installation. Fix the generating template
at its owner when encountered so retired tasks cannot return.

Use `skillex integrations retire-mise --project <repo>` to preview and repeat with
`--apply` to remove supported task forms; `--file <config>` targets one explicit
source, `-g` targets global mise configs. If the installed version lacks the
command, upgrade the CLI rather than hand-editing a consumer as a one-off remedy.
A refused mixed/unsupported config is not clean; extend the command and retest.
Follow the currently authorized pilot/rollout boundary, not an unbounded sweep.

## Explicit project preservation

For a receipt-managed project link replaced by authored local content, use the
bounded `skillex preserve` preview/apply flow documented in the repository's
`docs/implementation/project-preservation.md`.
It preserves named replacements as unowned overrides; ordinary sync does not
silently adopt them. Linux only; no global or profile scope.

## Operate

1. Identify the canonical source, selection manifest, activation root, and writer.
   Read the repository's accepted topology ADR and current manifest schema.
2. Inspect `command -v skillex` and the installed command's `--help`. Python and
   Node implementations coexist on this host; a repository build is not proof
   of what PATH runs. Never infer support from a version string or old incident.
3. Edit canonical content or reference-only membership. For accepted upstream
   imports, use the declared vendor source and resolved commit; preserve its
   provenance and local patches. `vendor status` is an offline pin check.
4. Preview the affected scope with `skillex sync --scope global --dry-run --json`
   (or the installed equivalent for a project). Inspect adds, removals, foreign
   entries, and errors before applying. Foreign entries need an ownership decision.
   On an ownership refusal, compare recorded and actual object identities before
   choosing a remedy; root or profile health alone does not establish child ownership.
   Follow the bounded diagnostic in [Troubleshooting](references/gotchas.md).
   If formerly managed project links were replaced by local entries and explicit
   preservation is authorized, verify the installed CLI supports `preserve`,
   then preview `skillex preserve <skill> --project <path> --override <names...>
   --json`. Name only replacements established by a fresh ownership comparison;
   inspect the plan for the requested addition and intact sibling claims. Repeat
   with `--apply` only within the authorized project scope. This path preserves
   named entries as unowned overrides; it does not authorize installation, global
   changes or rollout. A matching version string alone does not establish support.
   Treat a reported partial result as requiring recovery and a fresh preview, not
   as an atomic rollback against concurrent external writers.
5. Apply the same scope, inspect resolved paths and actual client discovery, then
   repeat the preview: the second run should plan no managed changes.
6. Validate source topology separately from consumer topology. Commit and push
   the catalog first, then compositions and the parent catalog revision.
7. To see skills as a graph (which repo owns each hub, its sub-skills, what it
   loads, who loads it, its lint, and whether this context can load it), open
   <https://skills.delo.sh/> or run `skillex graph`. It reads the roots live:
   in a project it shows the bound PM's view through Hermes' resolver, elsewhere
   the global roots. `--context catalog|global|project:<dir>|profile:<name>`
   picks another view; `--focus <skill,...> [--depth n]` narrows to a
   neighbourhood; `--json` for tools. A red repository is a one-hub violation
   (`E_HUB_COUNT`); `ambiguous`, `quarantined`, `broken` and `missing` nodes
   are skills this context cannot load. Never publish a dated copy of the graph:
   link to the live page.

## Repo-owned hubs stay current (`skillex source refresh`)

A repo-owned hub (ADR-0002, link-mode source) is read from its owner's **main checkout**,
and agents land work from worktrees, so that checkout falls behind `origin/main` unless
something advances it. `skillex source refresh [name...] [--dry-run] [--no-fetch] [--json]`
(skillex 0.6.0+) does: it fetches each link checkout and runs `git merge --ff-only
--no-autostash`, but only when the checkout is on its default branch with that upstream,
strictly behind (never diverged), has no merge/rebase/cherry-pick/bisect in progress, and
**no path the incoming commits change is modified, staged, untracked or ignored-in-the-way**.
Branch, markers and HEAD are read again right before the merge. It never stashes (whatever
`merge.autoStash` says), resets, checks out, cleans, rebases or merges, and it never touches
other sessions' uncommitted files or a submodule's tree: a submodule merely checked out on
another commit than the recorded one does not block a pointer bump, and after an advance any
such submodule is reported (`I_SOURCE_REFRESH_SUBMODULE_DRIFT`; do not `git add -A` that
gitlink by accident). Every skip names its reason (`diverged`, `dirty-overlap`,
`wrong-branch`, `detached`, `in-progress-op`, `head-moved`, `no-upstream`, `locked`,
`index-locked`, `missing-checkout`, `fetch-failed`, ...) in the result and exits 0; exit 75
is a transient fetch failure, 1 a real error (`merge-failed` partway, `git-error`).

- **Do not hand-run `git merge --ff-only` in a hub's checkout.** Run
  `skillex source refresh <hub>` (it checks the overlap you would have eyeballed).
  A skip reason is the answer: `dirty-overlap` means another session has uncommitted
  edits on a path that just landed; wait or tell that session.
- **Triggers.** A global `reference-transaction` git hook kicks
  `skillex source refresh <name> --no-fetch` the moment a push or fetch moves
  `refs/remotes/origin/<default>` in a link-source checkout's repository (including a push
  from one of its worktrees). A Candybar, `skillex-source-refresh` (every 10 minutes),
  covers pushes made elsewhere. Neither is a second clock to extend: change the cadence
  in that manifest.
- Do not add the command to a PM loop or a mise task. Check `skillex source refresh
  --dry-run --no-fetch --json` to see a hub's state.

Do not republish host-provided system skills as top-level catalog selections.
Disable or migrate a competing import through its owning configuration; deleting
one generated copy alone does not stop regeneration. Preserve unrelated skills.

## References

- [Ownership and topology](references/topology.md)
- [Manifests and selection](references/manifest.md)
- [Reference-only packs](references/pack-authoring.md)
- [Activation and discovery](references/fanout.md)
- [PJangler integration](references/pjangler-integration.md)
- [Troubleshooting](references/gotchas.md)
