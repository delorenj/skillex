# SKRILL-85: retiring obsolete artifact skills

`web-artifacts-builder` and `html-artifact-delivery` were retired from the
catalog; use the existing `artifacts` skill for authorized publication. This is
source retirement only: it does not migrate any user's selection or installation.

## Bounded procedure

1. Check ownership in `all-skills/sources.toml`; inspect both repositories and
   use isolated checkouts so other owners' work is not adopted. Search tracked
   content, path names **and symlink targets**, distinguishing current selection
   or instructions from preserved historical evidence and tests.
2. Remove the obsolete definitions from their owning catalog. Remove each pack
   source label, membership and generated skill link, and every set member link.
   Here the affected references were `packs/holocene-extras/1.0.0` and the
   `global`, `holocene-pilot-capture` and `min-global-91a161` sets. Remove the
   old entry from the description index and its redirect assertions; preserve
   all unrelated members. No generic retire command exists.
3. Build the candidate CLI and verify using its explicit `--registry-root`:
   `pack verify holocene-extras@1.0.0`, `skill show` for each retired name and
   `artifacts`, and a dry-run project `enable skill` for all three. Neither
   retired name should resolve or be selectable; `artifacts` must succeed.
   Run `node --test --import ./tests/node/hermetic-tmp.mjs tests/node/skrill85-retirement.test.mjs`
   and `heavy npm run check`. Do not apply the project preview to a live root.
4. Review both commits and deliver catalog before its parent gitlink. Any live
   profile or manifest migration needs separate scope and authority.

## Evidence and classifications

The regression test checks explicit candidate discovery and selection, exact 13
remaining pack members, the four affected composition link directories, and the
positive `artifacts` route. The parent repository's preexisting
`_bmad-output/implementation-artifacts/issue-evidence/SKRILL-30-*` and
`bloodbank-events.jsonl` are historical records, not current instructions; they
remain unchanged. `all-skills/artifacts/SKILL.md` says it replaces the old HTML
skill: that is a supersession statement, not a selection or instruction to use
it, and the replacement skill itself is intentionally unchanged. The test and
this retirement record mention retired names for regression and history.

The historical SKRILL-6 description-index audit is pinned to an old baseline:
`python3 tests/description-index/verify.py` fails on unrelated
`33god-features` drift. The same failure was reproduced on a clean clone of the
unmodified catalog base. This does not prove that full historical audit passes.
Candidate `skill list` returns the intended data but exits 4 because the existing
`all-skills/tests` directory lacks `SKILL.md`; the focused regression checks that
this is the sole finding rather than treating exit 4 as success.
