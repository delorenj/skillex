# Deferred Work

### DW-1: Restore missing generated repo-owned set members

origin: DeLoDocs knowledge workspace review, 2026-12-28
location: Skillex set resolution and project sync
severity: high
reason: In a fresh-checkout simulation with the set's .gitignore member declaration present, the generated delodocs link absent, and the explicit source checkout supplied, native skillex set show and project sync dry-run both succeeded but omitted the hub without planning its regeneration. DeLoDocs uses explicit project skills instead; repair and regression coverage belong to Skillex separately.
status: open
