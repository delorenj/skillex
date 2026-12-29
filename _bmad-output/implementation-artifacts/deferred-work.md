# Deferred Work

### DW-1: Restore missing generated repo-owned set members

origin: DeLoDocs knowledge workspace review, 2026-12-28
location: Skillex set resolution and project sync
severity: high
reason: In a fresh-checkout simulation with the set's .gitignore member declaration present, the generated delodocs link absent, and the explicit source checkout supplied, native skillex set show and project sync dry-run both succeeded but omitted the hub without planning its regeneration. DeLoDocs uses explicit project skills instead; repair and regression coverage belong to Skillex separately.
status: done 2026-12-29

### DW-2: Reconcile DeLoDocs project-local skill ownership

origin: DeLoDocs knowledge workspace activation, 2026-12-28
location: DeLoDocs project activation receipt and .agents/skills
severity: medium
reason: Global delodocs and obsidian-cli selection converges and both native clients resolve them, but project-only sync preview refuses E_ACTIVATION_CONFLICT at DeLoDocs/.agents/skills/bmad-advanced-elicitation. Preserve the foreign object; compare lstat identities with the activation receipt and use a supported scoped ownership migration before claiming project-root sync. No foreign content was removed or permission changed.
status: done 2026-12-29

### DW-3: Preserve gateway CLI exit status after successful terminal probes

origin: Hermes DeLoDocs native-client probe, 2026-12-28
location: Hermes gateway-backed CLI result status
severity: low
reason: The read-only delodocs-pm run local-6d00f6ff9bd211bd6a8033d2574d54ff4ee5e033504160b950a4a0ab4cc0e4ca loaded both native skills, verified runtime ownership, and executed companion CLI version and vault-path commands with terminal exit 0 and exact expected output, but emitted overall result exit_code 1. Reproduce the wrapper status fold through its owner; do not infer command failure or success solely from the outer status. No gateway or permission changes were made. Diagnosis 2026-12-29 (likely, not proven): the run's transcript shows it reached the maximum tool-call iterations and got a forced summary, which hermes_cli/turn_exit.py returns as 1 because the turn is marked incomplete. Reproduce with a larger iteration budget before changing exit semantics.
status: open

### DW-4: Correct platform validator's git-hooks repository locator

origin: DeLoDocs platform boundary validation, 2026-12-28
location: 33god-platform/components/git-hooks.yaml repo path
severity: low
reason: Existing shared-checkout platform.py validate fails because its git-hooks component resolves to /home/delorenj/code/.config/git/hooks, which does not exist. The knowledge workspace change does not alter that record; correct the component's owner locator separately. Changed hub lint and JSON syntax checks pass, but platform-wide validation is not claimed.
status: done 2026-12-29

### DW-5: Reconcile Skillex source and vendored hub before activating command authoring

origin: Canonical command authoring workflow, 2026-12-28
location: skills/skillex-skill-registry source versus all-skills/skillex-skill-registry vendor provenance and source-refresh lock state
severity: medium
reason: The new canonical-commands procedure is maintained in the Skillex source hub. Supported vendor sync preview refuses E_VENDOR_LOCAL_EDITS because the installed vendor bytes differ from the recorded digest, including committed ownership and preservation guidance absent from current upstream. No content was discarded or manually copied over that refusal. Reconcile those contributions at their owning source, refresh provenance using supported tooling, and verify canonical discovery. Source refresh preview also refused E_LOCK_STATE on a malformed ticket; preserve unrelated lock state and repair through its owner rather than deleting it. Native hub tool output also differs from source/vendored route content in the accomplishments authoring exercise; check actual discovery after reconciliation. Source landing is not global activation or native command installation.
status: done 2026-12-29
