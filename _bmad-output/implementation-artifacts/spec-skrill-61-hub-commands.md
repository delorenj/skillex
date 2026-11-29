---
title: 'SKRILL-61: Generate hub command blocks and detect usage drift'
type: 'feature'
created: '2026-11-28'
status: 'in-review'
review_loop_iteration: 0
baseline_commit: '5da62273171f3ad36e3aac8b9632a0d4e6793f70'
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">
## Intent

**Problem:** CLI hub command lists are handwritten and silently stale when the CLI's registered commands or flags change. Skillex needs one reproducible way to derive command sections from valid usage specs and to detect drift during ordinary hub lint.

**Approach:** For any registry-declared repo-owned CLI hub with a colocated usage spec, render a bounded Markdown command section between stable markers; compare that same rendered section during `skillex skill lint`. Dogfood the generator on the Skillex-owned registry hub without changing its catalog declaration or any foreign checkout.

## Boundaries & Constraints

**Always:** Preserve all bytes outside the marked region and report explicit skip/finding reasons for absent or invalid specs. A second regeneration is byte-identical. Stale content is a warning (exit 6) unless independent lint errors already require exit 3. Missing/duplicate/reversed markers refuse mutation. The generator and lint logic are reusable Skillex code; do not use a handwritten fallback. Cite `belsky-doctrine`: any declared CLI hub, not just Skillex.

**Ask First:** Changes to the source declaration or platform discovery semantics; choosing an external usage-spec convention that conflicts with an existing owner contract.

**Never:** Write foreign hubs or `all-skills/`, deploy, activate skills, publish artifacts, or alter board state. Do not auto-create markers in malformed hubs or overwrite content on a failed render.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Idempotence | Valid spec and one ordered marker pair | Deterministic command block; outside bytes unchanged after two runs | None |
| CLI change | Spec changes command or flag | Lint emits drift warning and exit 6; regeneration clears only that warning | Preserve independent findings |
| Spec unavailable | Missing or malformed spec | Hub unchanged; explicit skip or finding | Never synthesize commands |
| Markers invalid | Missing, repeated, or reversed marker | Hub unchanged | Refuse with diagnostic |

</frozen-after-approval>
## Code Map

- `src/usage.ts:6`, `src/cli.ts:45-53,226-260,473-476` — Commander registration already renders KDL via `--usage-spec`; hook a generator command into the existing CLI surface, not a second hand-maintained command tree.
- `src/core/hub-lint.ts:231-511,541-611` — structural lint and named repo-owned resolution; append command drift findings without suppressing other diagnostics. `hubLintExit` maps warnings to 6 and errors to 3.
- `src/core/owned-sources.ts`, `src/core/discovery.ts` — resolve declared link-source hub paths and machine-specific checkouts; avoid new discovery behavior.
- `tests/node/usage.test.mjs`, `tests/node/hub-lint.test.mjs` — Commander parity and hub lint regressions; add fixture-based command and safety tests.
- `skills/skillex-skill-registry/SKILL.md` — real owning hub dogfood; `all-skills/sources.toml` calls Skillex vendored, so self-hub proof uses explicit local path, while named support is for declared link sources. No catalog edits.
- `docs/implementation/link-sources.md:214-242` — existing lint contract; document spec/marker contract and list remaining owning-repo consumers, without editing those repos.

## Tasks & Acceptance

**Execution:**
- [x] `src/core/hub-commands.ts`, `src/cli.ts`, `src/index.ts` — implement read/render/preview/apply for declared hubs and explicit local hub path with safe markers and clear diagnostics.
- [x] `src/core/hub-lint.ts` — compare generated blocks to spec and add drift findings while retaining other lint checks.
- [x] `tests/node/hub-commands.test.mjs`, `tests/node/hub-lint.test.mjs` — test all matrix rows, registry resolution and real CLI command/flag changes.
- [x] `skills/skillex-skill-registry/SKILL.md`, a colocated spec, and `docs/implementation/link-sources.md` — dogfood a generated block; document CLI contract and adoption inventory.

**Acceptance Criteria:**
- Given a registry-declared CLI hub with a valid usage spec, when regeneration runs twice, then both runs produce identical bytes and preserve text outside the block.
- Given an unrelated hub lint error and stale generated commands, when lint runs, then both diagnostics remain and errors retain exit 3; warnings alone yield exit 6.
- Given Skillex's owning hub, when its command block is regenerated and read back, then the block derives from the actual Skillex usage spec and checks pass.

## Spec Change Log

## Verification

**Commands:**
- `npm run check` — expected: lint, typecheck, build, and full node suite pass.
- `node dist/cli.js skill lint --path skills/skillex-skill-registry --json` — expected: block is current; no command drift.
- Run the generator twice on the owning hub and compare full-file bytes — expected: no second-run change.
