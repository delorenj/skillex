# Hermes Skillex-only desk auto-resync

Implemented 2026-10-02 at the operator's request ("Definitely need an auto resync").

## The problem

A strict Hermes desk (a real `~/.hermes/profiles/<name>/` with regular-file
`.skillex-only` and `.no-bundled-skills` markers) keeps a Skillex receipt that
records the `all-skills` commit it was last synced against. So **any commit to
the catalog** makes every strict desk "sync pending": `skillex profile show`
exits 6 with a single `write-receipt` change and no link changes, and flume's
`hermes.runtime-singleton` audit rule goes red until someone runs a strict sync
per desk. Nothing did it automatically.

## What runs

| Piece | Role |
| --- | --- |
| `skillex-hermes-resync.path` | Event trigger: fires when the catalog's HEAD moves (inotify on its reflog and `HEAD`). |
| Candybar `skillex-hermes-resync` | Fallback schedule (the single clock): at :07 :22 :37 :52 America/New_York, `systemd` runner starting the `.service`. Manifest: `~/code/33GOD/candybar/deploy/migration/manifests/skillex-hermes-resync/candybar.toml`. Check it with `cd ~/code/33GOD/candybar && uv run candybar show skillex-hermes-resync`. |
| `skillex-hermes-resync.service` | `Type=oneshot`, `Nice=10`, `TimeoutStartSec=15min`, `Restart=no`. Runs `scripts/hermes-skillex-resync.py --settle 4`. |

There is no `.timer`. Candybar took over the schedule in migration wave 7.8
(2026-10; ledger `33GOD/candybar/deploy/migration/ledger.yaml`) and the retired
unit file was deleted on 2026-11-16. `install` and `uninstall` remove a leftover
timer link from an older install; `status` reports one as unhealthy.

Install, inspect and remove (units are symlinked from `systemd/`):

```sh
scripts/install-hermes-resync.sh install     # link, daemon-reload, enable --now the .path, remove any leftover .timer link
scripts/install-hermes-resync.sh status      # units, last run, catalog freshness; exit 1 if unhealthy
scripts/install-hermes-resync.sh uninstall
skillex profile sync <name> --project <selection-project> --skillex-only --dry-run
```

After `install`, the next Candybar fire (within 15 minutes) or the next catalog
commit starts a run; `systemctl --user start skillex-hermes-resync.service` runs
one now. The units say `%h/code/skillex`. When the repo is elsewhere,
or `all-skills` is a submodule whose gitdir lives under `.git/modules` (a `.git`
*file*), `install` writes `<unit>.d/10-layout.conf` with the resolved paths and
removes it again when the layout is the default.

### Why the path unit watches what it watches

A receipt records exactly one fact about the catalog, its HEAD commit, and
HEAD's reflog is append-only. Measured on a scratch repo with real path units:

| Operation | `PathModified logs/HEAD` | `PathChanged HEAD` |
| --- | --- | --- |
| commit, amend, reset, `update-ref` of the checked-out branch | fires | |
| fast-forward / merge / rebase pull | fires | |
| checkout, switch, detached checkout | fires | fires |
| `git fetch`, a commit in another repo | no | no |
| `git gc` (expires reflog entries) | fires, harmless: HEAD unchanged | |

`PathChanged` on `HEAD` also covers `git symbolic-ref`, which moves HEAD with no
reflog entry. systemd's `$TRIGGER_UNIT` is no evidence of which unit started a
run (when a timer and the path unit shared the service it named the timer for a
path-started run), so the record carries `previous_catalog_commit`,
`catalog_commit` and `catalog_moved_at` instead: a run that started seconds after
`catalog_moved_at`, with a different `previous_catalog_commit`, was the path unit.

**Events that arrive while the service runs are not queued** (systemd stops
watching while the triggered unit is active). Three mitigations: `--settle 4`
debounces a burst (an eight-commit rebase starts one run), the script re-reads
the catalog HEAD after each pass and goes round again, up to `--max-passes 3`,
when it moved, and the Candybar fallback catches whatever is left. Selection edits
(`sets/`, `.agents/skills.json`) need no catalog commit and are caught by the
Candybar fallback alone.

`TriggerLimitBurst=20` per 5 min is a circuit breaker for a loop that keeps
writing the reflog: past it the path unit FAILS and stops watching until
restarted (`install` does that, and `status` reports it) while the Candybar
fallback keeps going. A run takes 10 to 20 seconds, so a legitimate burst of catalog commits
stays far below it.

## What it does per desk

Desks are `~/.hermes/profiles/*` that are real directories with a
regular-file `.skillex-only`. Anything else is skipped without a skillex call
(a legacy desk, one mid-cutover, a symlinked marker: listed under `skipped`).
The project is the one Skillex recorded for the desk (`skillex profile list`),
never a guess. Every call carries `--hermes-root`, `--registry-root` and
`PJ_SKILLS_REGISTRY_ROOT=~/code/skillex`.

| `skillex profile show NAME --project REPO --json` | Action | desk status |
| --- | --- | --- |
| exit 0 | nothing | `ok` |
| exit 6 (plain drift) | `profile sync NAME --project REPO --skillex-only`, then show again; require exit 0 | `synced` (or `error` if not converged) |
| exit 3 (foreign/unowned entries, broken strict policy) | **never touched** | `refused` |
| exit 3, 4, 5 first time | asked once more after `--retry-delay` (another writer mid-flight); not a sync | |
| anything else, timeout, non-JSON | **never touched** | `error` |
| sync exit 3 | | `refused` |
| sync or show exit 5 (lock held) | retried next run | `busy` |

It never deletes, adopts, quarantines or repairs anything: the only writer is
Skillex's own strict sync, which refuses foreign content by itself, and it never
restarts a gateway. A failing desk does not stop the next one.

`skillex` is found without a shell: `$SKILLEX_BIN`, a `skillex` on `PATH`, the
`~/.local/bin/skillex` launcher, the mise shim, then `mise which skillex` (the
launcher comes first because a mise shim renders the whole mise config, so one
secret it cannot read breaks every shim); a real binary that meets Node 20 gets a
Node 24 directory put in front, and anything older than 0.1.3 is refused. The
child gets an allowlisted environment (no credentials). Proven under
`env -i HOME=$HOME PATH=/usr/bin:/bin`.

**The registry root is a working tree, and its branch is production.** Sets,
packs and link-source declarations are read from whatever `~/code/skillex` has
checked out. On 2026-11-06 a wip checkpoint there had deleted Holocene's derived
set `min-global-91a161`, and holocene-pm was refused until the set was restored
(SKRILL-42). Each run records `registry_branch`; when it is not `main` the
summary line ends `REGISTRY ON <branch> (not main)` and a `WARNING` line follows.
It is a warning, not a failure: land or park the branch, but read a refusal in
that state as possibly the branch's doing before blaming the desk.

## Evidence

State directory: `$XDG_STATE_HOME/skillex` (default `~/.local/state/skillex`).

* `hermes-resync.jsonl`: append-only, one `run` line per real run plus one
  `desk` line for every desk that was `synced`, `refused`, `error` or `busy`
  (current desks are not logged). Rotated to `.1` past 4 MiB.
* `hermes-resync.last.json`: the last real run in full (`run` fields plus
  `results`, every desk), replaced atomically. A `busy` run does not replace it.
* `~/.hermes/.skillex-resync.lock`: whole-run non-blocking `flock`; held means a
  peer is running, so this run exits 0 as `busy`. `--dry-run` takes no lock and
  writes nothing.

`run` record (schema 1): `schema, event:"run", run_id, started_at, finished_at,
duration_ms, trigger` (`systemd` when a unit started it, else `manual`)`, dry_run,
status, exit, hermes_root, registry_root, catalog_commit` (all-skills HEAD when the
last pass ended)`, previous_catalog_commit` (the previous real run's)`,
catalog_moved_at` (ISO UTC, when HEAD last moved, from its reflog)`,
skillex:{bin,version}, passes,
settled, skipped:[{desk,reason}], counts:{total,ok,synced,would_sync,refused,error,busy},
attention:[desk], message`. `status` is `ok` (exit 0), `partial` (exit 0, some
desk was busy), `attention` (exit 1, a desk needs a human), `error` (exit 2, could
not start: no usable skillex, no catalog, lock unusable) or `busy` (exit 0).

`desk` record: `event:"desk", run_id, ts, desk, project, status, show_exit,
sync_exit?, verify_exit?, changes?:{action:count}, findings?:[{code,severity,message,path}],
reason?, duration_ms`. `status` is `ok|synced|would-sync|refused|error|busy`.

Reading it:

```sh
journalctl --user -u skillex-hermes-resync.service -n 20 --no-pager   # one summary line per run
jq -c 'select(.event=="desk")' ~/.local/state/skillex/hermes-resync.jsonl | tail
jq '{status,finished_at,trigger,catalog_commit,counts,attention}' ~/.local/state/skillex/hermes-resync.last.json
```

## Exit 3 (`refused`) and what to do

Exit 3 means the desk's strict policy is violated, not that the catalog moved:
an unowned entry in `skills/` (a symlink Skillex does not own, a stray file, a
Hermes `.archive` holding a link, a `.hub` with an install, or an agent-written
skill named like a selected skill), a non-empty
`skills.external_dirs`, or a policy marker that is not a regular file. The
`reason` and `findings[].path` name the entry. The resync leaves it alone.

**Never hand-edit a strict desk** and never delete the entry to make the red go
away. Preserve it with the cutover script, which moves unowned content into
`~/.hermes/.skill-quarantine/<profile>/<stamp>/` and re-pins the delta; preview
first, then apply:

```sh
python3 ~/code/skillex/scripts/hermes-skillex-cutover.py --profile NAME --project REPO \
  --registry-root ~/code/skillex \
  --renderer ~/code/33GOD/hermes-agent-template/scripts/hermes-profile-config.py
# add --apply once the preview lists what you expect
```

The cutover finds `skillex` exactly as the resync does (`$SKILLEX_BIN`, PATH,
`~/.local/bin/skillex`, the mise shim, `mise which`) and never runs `<registry-root>/dist/cli.js`: that
build belongs to whatever branch the checkout has out, and an old one (before
link sources) failed infra-pm's sync with `E_SKILL_MISSING all-skills/heyma`
(SKRILL-42). A config-drift refusal ("out-of-band config drift") is inspected
with the renderer's `status` and `expected`; when the drift is only list order,
`hermes-profile-config.py render --profile NAME` (it backs up first) clears it.

Then preview and apply `skillex profile sync <name> --project <selection-project> --skillex-only` for the affected desk. Skill-operation mise tasks are retired (2026-10-10). Other statuses: `error`
with "no recorded project" means the receipt is gone (sync that desk by hand
once with `--project`); "not converged after sync" means skillex accepted the sync
but the desk still reports drift (look at its findings); a timeout points at a
hung skillex or a stuck lock.

## macOS (launchd)

`scripts/install-hermes-resync.sh` picks its backend from `uname -s` (set
`SKILLEX_RESYNC_OS=Linux|Darwin` to force one, as the tests do). On Darwin it
installs **one LaunchAgent, `io.33god.skillex-hermes-resync`**, instead of the three
systemd units. The plist is generated, not symlinked, because it needs absolute
paths and a real interpreter:

| systemd | launchd (same job) |
| --- | --- |
| `.path` `PathModified=<gitdir>/logs/HEAD`, `PathChanged=<gitdir>/HEAD` | `WatchPaths` on those same two files (the resolved gitdir, so a submodule `.git` file works) |
| `.timer` every 15 min (retired on Linux: candybar schedules it) | `StartInterval 900`: a Mac has no candybar, launchd owns the fallback schedule |
| `.timer` `OnStartupSec=2min` | `RunAtLoad` |
| `.service` `Environment=PJ_SKILLS_REGISTRY_ROOT`, `Nice=10`, `WorkingDirectory=/` | `EnvironmentVariables`, `Nice 10`, `WorkingDirectory /`, `ProcessType Background`, `ThrottleInterval 30` |
| `journalctl --user -u ...` | `~/.local/state/skillex/hermes-resync.launchd.log` (plus the same `hermes-resync.jsonl` / `.last.json` evidence) |

```sh
scripts/install-hermes-resync.sh install     # write the plist, bootout + bootstrap into gui/$UID, enable
scripts/install-hermes-resync.sh status      # loaded?, plist current?, last run, catalog freshness; exit 1 if unhealthy
scripts/install-hermes-resync.sh uninstall   # bootout, remove the plist (the log and last-run file are kept)
```

`install` is idempotent: an unchanged plist that is already loaded changes nothing
and reloads nothing. `status` reports `STALE` when the plist differs from what
`install` would write now (the python, the repo or the catalog gitdir moved).

**Python.** The agent runs `<python> -B scripts/hermes-skillex-resync.py --settle 4`
and the script needs Python 3.11+ (`datetime.UTC`). `/usr/bin/python3` on macOS is
the Xcode stub (it opens an install dialog without the Command Line Tools and is
3.9 with them), so it is never used. Resolution order: `$RESYNC_PYTHON`,
`/opt/homebrew/bin/python3`, `/usr/local/bin/python3`, `mise which python3`,
`~/.local/bin/python3`, `command -v python3`; the first that is 3.11+ wins and its
own `sys.executable` is written into the plist, so a mise or pyenv shim is not
baked in. With none, `install` stops and says so (`brew install python`).

The script finds `skillex` itself (`$SKILLEX_BIN`, PATH, `~/.local/bin/skillex`, the mise shim, `mise which`);
the plist PATH starts with `~/.local/bin`, the mise shims and `/opt/homebrew/bin`.

**A host whose PATH `skillex` is a different program** (for example a Python
`skillex` uv tool that owns the Codex skill root and must stay first on the
interactive PATH) installs the npm CLI somewhere private and pins it into the agent:

```sh
mise x node@24 -- npm install -g --prefix ~/.local/share/skillex-npm @delorenj/skillex@0.3.1
SKILLEX_BIN=$HOME/.local/bin/skillex-npm scripts/install-hermes-resync.sh install   # a 2-line wrapper that runs it on Node 24
```

`SKILLEX_BIN` at install time is written into the plist's `EnvironmentVariables`.
A later `install` or `status` without it keeps the pinned value (so neither reports
`STALE`); `SKILLEX_BIN=` (set but empty) removes it. The value must be an absolute
path to an executable file. Never `mise use -g npm:@delorenj/skillex` on such a host:
`mise activate` puts tool bins ahead of `~/.local/bin` and would shadow the other
`skillex` in every interactive shell.
Nothing else in `hermes-skillex-resync.py` is Linux-specific: it uses `fcntl.flock`,
process groups and `git`, all POSIX, and records `trigger: launchd` when
`XPC_SERVICE_NAME` is the job label.

### What flume's `hermes.skillex-resync` rule must expect on a Mac

Flume owns the rule (`packages/flume-hr/src/parity/rules.ts`); it is documented here
so the owner can add the Darwin arm. Its Linux arm checks the `.path` unit in
systemd and the schedule through the `skillex-hermes-resync` Candybar (not the
retired `.timer`; verified in `rules.ts` 2026-11-03), so it can only pass on
Linux today. On Darwin the equivalent contract is:

1. The agent is **installed**: `~/Library/LaunchAgents/io.33god.skillex-hermes-resync.plist` exists
   and has `WatchPaths`, `StartInterval 900` and `RunAtLoad`.
2. The agent is **loaded and not failing**: `launchctl print gui/$UID/io.33god.skillex-hermes-resync`
   exits 0 (a job between runs shows `state = not running`; that is healthy). A `last exit code`
   of 0 or 1 is healthy (1 means a desk needs a human, which the last-run record names).
3. The last run is **fresh**: `~/.local/state/skillex/hermes-resync.last.json` (schema 1) finished
   within 2 h, the same limit as Linux. With `StartInterval 900` a healthy Mac is never older than 15 min.
4. That run left no desk `refused` or `error`, and the rule passes quietly when no strict desk exists.
5. The remedy it names is the same command: `~/code/skillex/scripts/install-hermes-resync.sh install`
   (`~/Code/skillex/...` on a Mac whose clones sit under `~/Code`; the install path is just
   the checkout, no `33GOD/` level). `install-hermes-resync.sh status` already evaluates 1 to 4 and exits 1
   when any fails, so the rule can shell out to it instead of re-deriving them.
6. There is no `.timer` and no `.path` unit on a Mac: a rule that demands them there is wrong,
   not the host.
