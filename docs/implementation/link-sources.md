# SKRILL-32/33: Repo-owned hub skills (link sources) and hub lint

Implemented 2026-11-05 per [ADR-0002: Repo-Owned Hub Skills](../architecture/ADR-0002-repo-owned-hub-skills.md).

A skill about a codebase lives in that codebase at `<repo>/skills/<hub>/` and is
selected through the catalog by name. `all-skills/` keeps wild and vendored
skills only. One name still resolves to exactly one directory; the ownership
location changed, the SSOT invariant did not.

## Declaring a link source

`all-skills/sources.toml` reuses the vendoring declaration with a new `mode`:

```toml
version = 1

[[source]]
name = "heyma"
repo = "git@github.com:delorenj/HeyMa.git"
checkout = "HeyMa"      # logical ID, resolved per machine like vendoring
mode = "link"           # default "vendor"; "link" = the working tree is the definition
skills = ["heyma"]      # required in link mode; link mode never discovers names
# subdir defaults to "skills"; version is optional and unused in link mode
```

Link-mode rules, enforced at declaration parse time (`E_SOURCES_MANIFEST_INVALID`):

- `skills` is required and non-empty, and each skill's directory must equal its
  name (`{ name = "heyma", dir = "wax" }` is refused; link mode never renames).
- `version` may be omitted; if present it must still be a safe Git pin.
- A name declared by a link source cannot be declared by any other source.
  Vendoring such a name is refused, never silently preferred.

Checkout selection is unchanged from vendoring: `--checkout ID=PATH`, then
`SKILLEX_SOURCE_<ID>`, then `$XDG_CONFIG_HOME/skillex/sources.local.toml
[checkouts]`, then `$SKILLEX_SOURCE_ROOT/ID` or `~/code/ID`.

## Identity verification

A link checkout is the definition, so its identity is verified, not assumed
(`src/core/owned-sources.ts`):

- `STALE-CHECKOUT.md` at the checkout root refuses with
  `E_SOURCE_CHECKOUT_STALE`.
- The checkout must be the top level of a Git working tree
  (`E_SOURCE_CHECKOUT_INVALID`); an enclosing repository is never borrowed.
- `remote.origin.url`, normalized across `git@` and `https` forms, must equal
  the declared `repo` (`E_SOURCE_IDENTITY_MISMATCH`).
- Any symlink inside the skill whose target leaves the checkout refuses with
  `E_OWNED_SKILL_ESCAPE`. The hub itself must be a real directory with a real
  `SKILL.md` (`E_NONCANONICAL_REFERENCE`).

Resolution failures are loud and shaped by the declaration: a required source
with no checkout is `E_SOURCE_CHECKOUT_MISSING` (refused); an optional one
makes the skill `E_SKILL_MISSING`. `skill list` omits an unavailable optional
source; everything else refuses.

## Resolution

`canonicalSkill` checks `all-skills/` first, then the owned index. A name in
both raises `E_DIVERGENT_CANONICAL_NAME` — no shadowing, no precedence. Catalog
entries report `owner: { kind: "catalog", ... }`; repo-owned skills report
`owner: { kind: "repo", source, repo, checkout, commit }` in `skill list`,
`skill show`, and `skill explain`.

Resolution reads `all-skills/sources.toml` tolerantly: a manifest that cannot
be read or parsed declares no owned names (so catalog-only selections still
sync), and `doctor`/`vendor` report it strictly. Declare a source
`optional = true` when only some machines have its checkout.

Activation is unchanged. Sync writes the same relative links, now pointing into
the owning repo (`~/HeyMa/.agents/skills/heyma -> ../../skills/heyma`), and
receipts record the owning repo's HEAD through the existing
`dirname(binding.path)` source evidence. Because the link follows the live
checkout, that HEAD moving on its own never makes a receipt pending (`status`,
`profile show` stay at exit 0); the fresh commit is written the next time the
receipt is rewritten for a link change. The owning repo's checkout root is a
forbidden receipt root like the catalog itself; a project that is the owning
repository still activates its own hub through an ordinary relative link.

Sets admit repo-owned hubs (ADR-0002 phase 2 for sets, 2026-11-10).
`skillex set add <set> <hub>` writes two things: a `/<hub>` line in the set's
own `.gitignore`, which is the committed membership record, and a relative link
into the resolved checkout, which is machine-local and therefore ignored by
that line. The declaration is written before the link, so git never sees the
link as committable content. Every set read verifies that an owned member's
link is declared (`E_OWNED_MEMBER_UNDECLARED` otherwise) and resolves to the
owner's exact hub. A declared member with no link on this machine (its checkout
is absent, or the link was never generated after a clone) keeps its
declaration through unrelated set edits; `set show`, `sync` (including
`--dry-run`, and for a missing member of a derived set's base) and
`doctor --sources-only` warn `W_SET_OWNED_MEMBER_UNLINKED`, and re-running `skillex set add <set> <hub>`
generates the link. `skillex set remove` drops both. Derived sets follow the
same rule.

Packs still refuse repo-owned members with `E_OWNED_SKILL_IN_COMPOSITION`:
`pack.toml` member names plus a per-machine link farm remain future work.

## Keeping checkouts current (`skillex source refresh`)

A link source is read straight from its owner's main checkout, so ADR-0002's consequence "the
skill is as current as the code" holds only while that checkout follows `origin`. Agents land
work from git worktrees and push, which moves `origin/<default>` but not the main checkout's
branch, so every agent would otherwise read a stale hub until someone fast-forwarded it by
hand. `skillex source refresh` is that fast-forward, for every link-mode source declared in
`all-skills/sources.toml`, resolved per machine exactly as above (`--checkout`,
`SKILLEX_SOURCE_<ID>`, `sources.local.toml`, `~/code/<ID>`).

```bash
skillex source refresh                  # every link source: fetch, then fast-forward when safe
skillex source refresh heyma vinyl      # sources or hubs by name
skillex source refresh --dry-run --json # what would advance, and what is skipped and why
skillex source refresh --no-fetch       # judge the remote-tracking refs as they are
```

Per checkout, in order (`src/core/source-refresh.ts`):

1. The identity checks above (`stale-checkout`, `invalid-checkout`, `identity-mismatch`);
   no checkout on this machine is `missing-checkout`.
2. Under a per-checkout lock (`withLock`, resource `source-refresh:<checkout>`; busy past
   `--lock-timeout` is `locked`): no merge, rebase, cherry-pick, revert, bisect or sequencer
   in progress (`in-progress-op`, detail names the marker; a lone stale `REBASE_HEAD` is not
   an operation); HEAD is on a branch (`detached`); that branch is the default branch,
   `origin/HEAD` falling back to `origin/main` then `origin/master` (`wrong-branch`,
   `no-default-branch`); and it tracks `origin/<default>` (`no-upstream`). HEAD's sha is
   recorded here, and every later step measures from that sha, not from the name `HEAD`.
3. `git fetch origin` (bounded by `--fetch-timeout`, default 60 s; no prompts, no recursing
   into submodules). A failed fetch is `fetch-failed` when nothing local can advance, and
   still advances to a remote-tracking ref that is already local; either way the run exits 75.
   A caller's `GIT_SSH_COMMAND`/`GIT_SSH` is honoured (every other `GIT_*` variable is
   scrubbed), as is `core.sshCommand`; otherwise ssh runs with `BatchMode=yes` and a 15 s
   connect bound. On any bound, git gets `SIGTERM` (it removes its own lock files) and
   `SIGKILL` only 5 s later, so a timed-out fetch never strands `refs/remotes/origin/<b>.lock`.
4. HEAD must be a strict ancestor of the upstream: local commits not on `origin` are
   `diverged`; local commits with nothing incoming are `current`.
5. **Overlap.** Skillex reads the incoming change set (`git diff --raw --no-renames`) and the
   working tree (`git status --porcelain=v2 --untracked-files=all`) and refuses with
   `dirty-overlap` (the paths are in `detail`) when any incoming path is modified, staged,
   deleted or untracked here, when an incoming addition would land on an ignored or untracked
   file, or where a file stands in for a directory the incoming range needs. It does not lean
   on git to refuse. Two refinements keep it from refusing what git would do cleanly:
   - What the same range deletes is not in the way of what it adds (a file replaced by a
     directory, or a directory by a file); local edits to the deleted paths, untracked files
     among them, and ignored files under a directory the range turns into a file still block.
   - **Submodules.** A gitlink whose submodule checkout is simply on another commit than the
     one recorded (` M components/vinyl`) is not dirty work: the fast-forward runs with
     `submodule.recurse=false`, so it only moves the pointer and never touches the submodule's
     tree. Only a *staged* gitlink change blocks. This matters because a submodule can itself
     be a link source (HeyMa's `components/vinyl` is the `vinyl` checkout on this machine):
     it is refreshed on its own and routinely sits ahead of HeyMa's pointer.
6. Right before the merge, the in-progress markers, `symbolic-ref HEAD` and HEAD's sha are
   read again: a `git switch`, `rebase`, `bisect start` or commit in the checkout during the
   fetch or the status is `wrong-branch`, `detached`, `in-progress-op` or `head-moved` (the
   next run re-checks), never a fast-forward of the wrong thing.
7. `git merge --ff-only --no-autostash --no-overwrite-ignore <upstream sha>` with repository
   hooks off and `submodule.recurse` off. `--no-autostash` holds even when `merge.autoStash`
   is set in some config; `--no-overwrite-ignore` refuses an ignored file that appeared since
   step 5. Never a stash, reset, checkout, clean, rebase or merge commit. HEAD is read back
   and must be the default branch at the upstream sha. Refusals that leave HEAD where it was
   are skips: a held `index.lock` is `index-locked`, a "would be overwritten" refusal is
   `dirty-overlap` (git saw an overlap that appeared after step 5), a HEAD that moved in the
   last instant is `head-moved`. Any other merge failure (an I/O error partway through the
   working-tree update, a merge past its 120 s bound) is `failed` with `merge-failed`.
8. After an advance, an initialized submodule whose checkout is not the commit the
   superproject now records is listed in `submodules` and reported as
   `I_SOURCE_REFRESH_SUBMODULE_DRIFT`. The refresh never moves it; a `git add -A` in that
   checkout would commit a revert of the pointer, so the finding says so.
9. After an advance, each hub is linted (`--no-lint` skips it); lint findings are reported as
   `W_SOURCE_REFRESH_LINT` and never undo or fail the advance.

Skips for safety are findings (`W_SOURCE_REFRESH_<REASON>`; `I_` for an optional missing
checkout, `locked`, `head-moved` and `wrong-branch`) with exit 0. Exit codes: `0` every checkout
current, advanced or skipped; `75` (`ExitCode.TEMPFAIL`) at least one fetch failed, retry later;
`1` a real error: `failed` with `merge-failed` (above) or `git-error` (git could not compare
HEAD with its upstream or read the change set or the working tree), or git missing. The run is
idempotent. The `--json` envelope's `data.sources[]` carries `state` (`advanced`, `current`,
`would-advance`, `skipped`, `failed`), `reason`, `before`/`target`/`after`, `ahead`/`behind`,
`fetch`, `lint` and `submodules`.

**Triggers.** Two, and no other clock:

- *Event (this machine).* `~/.agents/git/hooks/reference-transaction`, a global git hook, runs
  on every ref update in every repository. It acts only in the `committed` state, only for a
  `refs/remotes/origin/<default>` update, only in a repository listed in the link-source
  index, and then starts `skillex source refresh <name> --no-fetch --lock-timeout 120`
  detached. It never exits non-zero on its own (a non-zero in `prepared` would abort the
  transaction), never waits, and chains to the repository's own hook. Its fast path forks
  nothing and does not read the transaction at all: it resolves the repository's git common
  dir with shell builtins, and unless the state is `committed` and that dir is in the index,
  it `exec`s the repository's own hook (or exits 0) with stdin untouched, so a clone or fetch
  of a repository with 100k refs costs nothing. A push from
  any worktree of a link-source repository updates the shared remote-tracking ref, so it
  fires. The index is `$XDG_CACHE_HOME/skillex/link-sources.tsv` (`<git common dir>`, source,
  default branch), rewritten by every full, non-dry-run `skillex source refresh`. Skillex's own
  git calls set `SKILLEX_REFRESH_ACTIVE=1`, so a refresh's fetch never re-kicks itself;
  `SKILLEX_REFRESH_OFF=1` disables the hook. It is preferred over a `pre-push` follow-up
  because `pre-push` runs before the remote-tracking ref moves and does not see fetches or
  pulls.
- *Clock (pushes made elsewhere: another clone, CI, another machine).* The Candybar
  `skillex-source-refresh` (`.candybars/`), `skillex source refresh --json` every 10 minutes.

**Deploy order.** `source refresh` first ships in `@delorenj/skillex` 0.6.0. The Candybar runs
the installed launcher (`~/.local/bin/skillex`), so resume it only after 0.6.0 is published
(merge to main; `publish.yml` publishes) and the launcher is upgraded; an older install has no
`source` command and would exit 1 on every tick. The hook is safe in any order: it does nothing
until the index exists, and only `source refresh` writes the index.

## Vendor commands and link sources

`vendor sync`, `vendor status`, `vendor inspect`, and `vendor prune` skip link
sources. Sync reports them as `{ linked: true, skipped: true }` with an
`I_SOURCE_LINKED` info finding and never copies their bytes into `all-skills/`.
Status lists their skills with state `"linked"` and shows checkout detail only
under `--upstream`. `doctor --sources-only` does not flag link sources as
digest drift; it counts them under `repoOwnedSkills` and lints each available
hub instead.

## Skill graph (`skillex graph`)

`skillex graph` maps skills as nodes and edges and attaches hub lint to every
node, so a violation shows where it lives. It is read from disk on every call:
there is no index, cache or published copy to keep in sync. `--json` emits the
envelope; `--html <file>` writes a self-contained snapshot page (repository
table, hub cards, force graph; `#hub=<name>` deep-links a card). `--no-lint`
skips lint; `--lint-wild` also lints wild skills (off by default, because the
hub standard governs hubs).

### Context (`--context`)

The graph shows what one **context** can load, not just what the catalog holds.

| Context | Read by | Shows |
|---|---|---|
| `auto` (default) | first match below | |
| `profile:<name>` | Hermes' own resolver (`hermes-agent/venv/bin/python`, `tools/skills_tool._skill_catalog`), with `HERMES_HOME` set to the profile and `TERMINAL_CWD` set to the project | that profile's tiers: project, profile, external |
| `project:<dir>` | the project's bound PM if it has one, else `skillex status` for the project and global roots | |
| `global` | `skillex status --scope global` | `~/.agents/skills` |
| `catalog` | `skillex skill list` + `sources.toml` | every definition |

`auto` picks, in order: the profile a Hermes session runs in (`HERMES_HOME=<root>/profiles/<name>`);
the **bound PM** of the nearest `.project.json` (pjangler's rule: the agent with
`role: "pm"`, preferring `<project_id>-pm`; never `$HOME`), when that Hermes
profile exists; the project's `.agents/skills.json`; otherwise global. A bound
PM without a profile is `W_CONTEXT_PM_PROFILE_MISSING` and falls through.
`--hermes-root` and `--hermes-agent` (or `HERMES_AGENT_DIR`) select another
installation; a profile is never guessed when its resolver is absent
(`E_HERMES_AGENT`).

Each node a context sees carries `context.status`, and the envelope carries
`context` (`kind`, `label`, `detectedFrom`, `resolver`, `roots`, `counts`):

| Status | Meaning | Finding |
|---|---|---|
| `loaded` | the agent can load it by name: for a profile, Hermes' own `locate_skill` serves this very file for the name (precedence, same-tier refusal, identical-copy dedupe and the quarantine gate all apply) | |
| `shadowed` | a higher-precedence copy owns the name | info, only when no copy of this skill wins |
| `ambiguous` | two different same-tier skills share the name; Hermes refuses both | `E_CONTEXT_AMBIGUOUS` |
| `disabled` | present but switched off (`skills.disabled`, or a platform gate) | info |
| `quarantined` | Hermes' scanner refused a project copy; a quarantined project copy also blocks every lower-tier copy of the name (those are `shadowed`) | `E_CONTEXT_QUARANTINED`, or info when the name still loads |
| `broken` | a dangling link in a root | `E_CONTEXT_BROKEN` |
| `missing` | selected by a manifest but not on disk | `E_CONTEXT_MISSING` |
| `unavailable` | not in this context at all, but a visible skill points at it (drawn as a ghost) | |

A `loads` edge to any skill that is not `loaded` here (unavailable, disabled, quarantined, ambiguous, broken) is `W_CONTEXT_LOADS_UNAVAILABLE` on the skill that routes there.

A skill a context loads that no catalog definition matches (joined by real
path) is a `local` node; a local copy of a catalog name is `I_CONTEXT_COPY`.
Set and pack `member` edges appear only for compositions this context selects.
Node problems are health (`summary.health`), not a failed read: the exit code is
non-zero only when reading the context itself reported a problem.

### Focus (`--focus`, `--depth`)

`--focus a,b` (comma-separated or repeated; `*` globs) keeps only the named
skills, hubs, sets or packs and their neighbourhood. It matches node names,
ids and the names a context loads them by. `--depth` counts hops in either edge
direction (default 1; `0` or `all` is unbounded). Sets, packs, sources and
unavailable skills are leaves, so a focus does not flood through a large set;
a hub always brings its sub-skills. No match is `E_FOCUS_UNKNOWN` (exit 2).

### Live (`--serve`)

`skillex graph --serve [--listen host:port]` (default `127.0.0.1:18799`) serves
the page. Each request computes the graph again; only identical concurrent
requests share one read. `GET /?context=&focus=&depth=` is the page,
`/graph.json` the envelope for the same query, `/contexts.json` the pickable
contexts (global, catalog, every Hermes profile), `/healthz` a probe. The page
has a context picker and focus box, and clicking a node refocuses on it.

On this host it runs as `skillex-graph.service` on the docker0 gateway
(`172.17.0.1:18799`), published at <https://skills.delo.sh/> by the Traefik
route `dynamic/skills.yml` behind `google-auth-owner`. Install or check it with
`scripts/install-graph-service.sh install|status`. `skillex-graph-upgrade.path`
restarts it when `cli-launchers.py upgrade @delorenj/skillex` replaces the
package, so the server always runs the installed release.

### Nodes and edges

| Node | Meaning |
|---|---|
| `hub` | repo-owned skill (link source) |
| `vendored` | catalog copy whose `.source.yaml` names an upstream source |
| `wild` | catalog skill no repository owns |
| `local` | a skill a context loads that no catalog definition matches |
| `subskill` | `subskills/<name>/SUBSKILL.md` inside any skill |
| `set`, `pack` | compositions that reference skills |
| `source` | a `sources.toml` repository, with `hubs` (skill directories on disk under its skills root) |

| Edge | Meaning |
|---|---|
| `owns` / `vendors` | source to hub (link) or to vendored copy (provenance `origin.source`) |
| `routes` | skill to its sub-skill |
| `member` | set or pack to skill |
| `loads` | the explicit "load the \`x\` hub/skill" phrase |
| `mentions` | a backticked span that is exactly a known skill name (a `loads` edge supersedes it) |

Every skill and source node carries `root`: the repository directory that holds
the skills root (`<checkout>/<subdir>` minus a trailing `skills/` and
`.agents/`). Consumers join on it; the 33GOD Atlas matches it to each
component's `repo` to show that component's hub and health. A source whose
skills root holds more than one skill is `E_HUB_COUNT` (link) or
`W_SOURCE_HUB_COUNT` (vendor); an unmapped checkout is
`W_SOURCE_CHECKOUT_ABSENT` (map it in `~/.config/skillex/sources.local.toml`).

## Generated command blocks (SKRILL-61)

A CLI-owning hub opts in by keeping a valid `usage.kdl` alongside its `SKILL.md` and placing **exactly one** `<!-- skillex:commands:start -->` / `<!-- skillex:commands:end -->` pair in that file. The spec uses the [usage KDL format](https://usage.jdx.dev/). Skillex runs `usage lint -W` and `usage generate json -f` to parse it, then emits a deterministic root/recursive-command list with each command's registered flag usages. The output replaces only bytes between the markers; text before and after them is preserved. `usage` must be on PATH or accessible through `mise exec -- usage`; there is no handwritten fallback.

Run `skillex skill commands <name> --dry-run --json` to preview a registry-declared **link-mode** source; omit `--dry-run` to write its owning checkout. For a hub not declared as link-mode, use `--path <hub>` instead. In this checkout, Skillex's own hub is currently a vendored declaration, so dogfood via `node dist/cli.js skill commands --path skills/skillex-skill-registry`. Refresh `skills/skillex-skill-registry/usage.kdl` from `node dist/cli.js --usage-spec` after CLI registration changes, then regenerate the block. No source declaration or activation changes are needed.

Absent spec: `I_HUB_COMMANDS_SPEC_MISSING` skip on the generator (ordinary lint silently skips non-CLI hubs). Invalid or unreadable spec: `E_HUB_COMMANDS_SPEC_INVALID` refusal. Missing, duplicate or reversed markers: `E_HUB_COMMANDS_MARKERS` refusal. Lint compares the same parsed rendering; stale blocks yield `W_HUB_COMMANDS_DRIFT` and exit 6 when no error is present. Existing unrelated lint findings remain; an error still exits 3. Check mode is `skillex skill lint <name>` or `--path <hub>`. No markers are inserted automatically.

**Consumer adoption inventory (not an authorization to edit those repos):** `all-skills/sources.toml` currently declares link-mode hubs `heyma`, `vinyl`, `product-engineering`, `monetization` (storefront), and the `lost-things-forge` skills. Each owner must decide whether it exposes a CLI and, if so, supply its own `usage.kdl` from the actual CLI, marker pair, generator invocation and regression checks. Skillex's own hub is the proven local adopter; no claim is made that the other checkouts already have suitable specs or that the multi-skill `lost-things-forge` source complies with the one-hub topology. Return this inventory to 33god-pm for owner-directed adoption rather than modifying foreign hubs.

## Hub lint (`skillex skill lint`)

`skillex skill lint <name>` lints a declared repo-owned hub in its owning
checkout; `skillex skill lint --path <dir>` lints any hub directory (a wild hub
directly under the registry's `all-skills/` skips the repository rules
`E_HUB_COUNT` and `W_HUB_PROVENANCE`); passing
both or neither is `E_USAGE`. `--max-lines` overrides the 500-line budget.
Exit codes follow the envelope: errors refuse (3), warnings drift (6), info
and clean succeed (0). `skillex doctor` runs the same rules for every link
source with an available checkout.

| Code | Rule |
|---|---|
| `E_HUB_COUNT` | `<repo>/skills/` holds exactly one directory with a `SKILL.md` |
| `E_HUB_NAME` | directory name = declared name = frontmatter `name` |
| `E_HUB_FRONTMATTER` | `name` and `description` present; name a canonical skill name ≤ 64 chars; description ≤ 1024 chars |
| `W_HUB_SIZE` | `SKILL.md` over the line budget (default 500, target 200) |
| `E_HUB_REFERENCE_MISSING` | a relative Markdown link does not resolve inside the hub |
| `E_HUB_REFERENCE_ESCAPE` | an absolute (`/`, `~`) or leaving relative link |
| `W_HUB_ORPHAN` | a Markdown file under `references/` or `subskills/` that no link or code-span path names |
| `E_HUB_NESTED_SKILL` | a `SKILL.md` below the hub root (use `SUBSKILL.md`) |
| `E_HUB_SKILL_REF_UNKNOWN` | a "load the \`x\` hub/skill" phrase naming nothing resolvable |
| `E_HUB_SYMLINK` | a symlink anywhere in the hub tree |
| `W_HUB_PROVENANCE` | a `.source.yaml` in a repo-owned skill |

Only Markdown inline links and reference definitions outside fenced code blocks
and inline code spans are checked; URLs, `//` hosts and `#anchors` are not
filesystem references. Files under top-level `examples/`, `templates/` and
`assets/` are not scanned.
