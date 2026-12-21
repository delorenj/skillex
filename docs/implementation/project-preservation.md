# Preserve replaced project links while adding a skill

`skillex preserve` is a bounded Linux-only project operation for a composed,
receipt-owned real `.agents/skills` root. It adds exactly one already canonical
skill to the project manifest and preserves explicitly named replacements of
previously receipt-owned links as unowned local overrides. It does not adopt,
move, remove, or modify those objects; it retains other links and CLI aliases.
It refuses set-backed roots, unrelated pending activation work, unrelated drift,
foreign selected-name collisions, and a name that was not a replaced managed
link. Ordinary sync still refuses an ownership mismatch unless an explicit
preservation transaction recorded that exact replacement.

Preview is the default and does not write or recover:

```sh
skillex preserve NEW_SKILL --project /path/to/project --override OLD_ONE OLD_TWO --json
```

Review every reported `changes` entry and its path, then repeat the same command
with `--apply`. `--registry-root PATH` may select the canonical registry. The
command revalidates under the activation lock. On Linux, symlink publication
uses an atomic no-clobber hard link; non-Linux execution is refused.

After success repeat the preview: `changes` should be empty. Overrides record
object identity, not ownership of the object or its contents. Later replacement
of the recorded object refuses ordinary sync; editing files inside a preserved
local directory does not transfer ownership to Skillex. The original selection
remains in the manifest, shadowed at that project path by the explicit local
object. Root cutover and activation migration refuse while overrides exist.

A preservation intent is durable in the activation receipt before the manifest
changes. If interrupted at that boundary, ordinary sync refuses; inspect the
receipt and retry the **same** `preserve` command with the same names and
`--apply`. If interruption instead leaves a normal activation journal, first
inspect and recover it using ordinary project sync; the preservation command
will not silently recover an unrelated journal. A saved manifest is not rolled
back if later activation fails. Do not delete receipts or preserved content.

The source package remains version `0.6.0`; availability is tied to the source
revision that contains this command, not to an already published npm package.
