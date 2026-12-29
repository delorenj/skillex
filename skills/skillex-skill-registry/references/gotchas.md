# Troubleshooting

- **Reversed set/pack semantics:** older code, docs, and memory claim packs are
  exclusive root replacements and sets are additive. The user explicitly
  corrected this on 2026-10-10: sets replace roots and are mutually exclusive;
  packs add member symlinks to existing roots and compose. A passing test for
  reversed behavior is evidence of implementation drift, not product intent.

- **Source checks pass; clients disagree:** inspect actual roots, nested imports,
  disabled entries, and frontmatter name collisions. Catalog health is separate.
- **Removed skill returns:** a selection or another installer still owns it.
  Change that owner; deleting generated output is temporary.
- **Command absent:** inspect PATH and installed help. Python and Node CLIs may
  differ. Report the command actually exercised, not a repository version alone.
- **Pack checksum passes but topology fails:** copied definitions violate the
  reference-only contract. Promote one definition and replace copies with refs.
- **System skill appears twice:** preserve `.system` ownership and remove the
  extra catalog selection; qualify genuinely distinct imported workflows.
- **Sync reports foreign content or changed ownership:** preserve it and diagnose
  before choosing a migration; never weaken validation or hand-edit a receipt to
  hide the conflict. First reproduce the exact requested project operation with
  `--dry-run --json` and record the exit code and finding. Inspect the installed
  command's help and resolve the relevant activation receipt without editing it.
  Compare each recorded root and child to `lstat` results: object kind, device,
  inode, and raw target for symlinks. Report missing and mismatched objects and
  matching siblings separately; a replaced link may now be a real directory,
  and a root-valid receipt or healthy profile does not prove child ownership.
  Do not infer who replaced an object from the mismatch alone.
- **Prove a bounded preview left content untouched:** inventory the authorized
  tree and receipt immediately before and after the exact dry-run, recording
  file-content hashes, modes, device/inode and raw link targets without following
  symlinked directories. Compare the inventories and state coverage and timing;
  this does not prove earlier operations were write-free, rule out concurrent
  writers, or cover access times. Inspect the installed help and preview the
  proposed recovery's full effects: forced receipt retirement can discard sibling
  ownership claims, and root adoption can relocate the whole root. Do not use
  either when those effects exceed authorization; report the blocker and route a
  scoped supported remedy, keeping usable source access distinct from activation.
- **Profile sync reports `E_PROFILE_SOURCE_CHANGED` but source is unchanged:** check
  registry resolution before assuming a real edit. Re-run the preview, then retry with an
  explicit `--registry-root` pointing at the registry checkout. Do not restore or delete the
  source skill or hand-edit projections.
