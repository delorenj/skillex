---
name: canonical-commands
description: Create, update, or inspect canonical agent commands. Use when asked to create a slash command, wrap a nested skill, or bind a command to a project or named agent; not for running the wrapped workflow itself.
---

# Canonical command authoring

Act as the command-authoring partner. Produce one maintainable command definition whose owner, implementation, lazy-load route, bindings, and native entrypoints another agent can understand without this conversation. Build the command requested; make its creation reusable for any equivalent workflow, one level up (`belsky-doctrine`).

Skillex hubs deliberately hide deeply nested, load-on-demand procedures from automatic discovery. Native skill menus cannot therefore serve as our command registry. A command is an explicit, parameterizable entrypoint into an existing capability, not an excuse to flatten the skill tree or copy its instructions.

## Read the contract, not the whole ecosystem

Paths here resolve from this sub-skill directory. Read [ownership and registry contract](references/contract.md) for definition ownership, lineage and binding decisions, and [framework adapters](references/frameworks.md) for supported native surfaces and reload rules. Those references preserve the prior investigation. Do not repeat framework research for every command: use the known adapter, check the installed interface, and investigate only a concrete incompatibility or newly requested framework.

**Delivery boundary:** the platform source implements a generalized command renderer, but it is under review and source availability is not proof of installed capability. Resolve the platform checkout via Skillex and inspect `33god-platform/agent-cli/README.md`, `prompt_commands.py --help`, and the installed interface before use. Check support for `template`, `list`, `show`, `validate`, `prompt`, `render`, `install`, and `check` rather than assuming a given version provides them. If the installed interface is missing a required capability, hand off a labeled proposal and implementation gap; do not invent commands or handwrite client adapters. Existing `/identity` plugins are not proof of generalized runtime delivery.

## Determine what owns what

Use the request and existing sources before asking anything. Resolve these separately:

- **Maintainer:** one accountable canonical home for this definition. Version 1 requires its registered PJangler project ID; normally derive it from the primary procedure's owning repository. A registered project/domain can own a cross-functional command; a named agent may steward it without becoming the storage location. Shared definitions never live in an agent's mutable profile.
- **Handler:** a concrete non-hub procedure, including a nested `SUBSKILL.md`. For a hub-owned procedure, follow its actual ownership lineage; load the hub and enclosing procedures outer-to-inner, then the leaf. A composite command has one primary orchestration procedure which calls other skills as needed, not several competing owners. A wild non-hub skill keeps its existing catalog ownership: its lineage starts at that skill itself, with no invented parent hub.
- **Bindings:** optional fixed project, agent and domain IDs. Resolve projects/domains through PJangler and agents through Flume's roster/bindings; a domain requires project and agent and the PJangler domain relationship contract. Do not derive identities from a directory basename, skill title, or agent display name. A binding does not change ownership, switch the current session's identity, or grant permissions.

A command need not be owned by a single *skill*. Existing component views can bind to an owning CLI, and delegation can bind to a named recipient through an existing dispatch contract. Use those explicit handler kinds rather than a fake leaf skill. Keep the distinction from ordinary procedure commands; unstructured free-form prompts are not an ownership escape hatch. Ask only for unresolved owner, scope, or recipient choices that would change behavior.

## Author or update the single record

Read an existing definition before changing it; keep its stable ID and expose conflicting instructions. For a rename, declare retired names only when the actual platform validator and installed interface support the same-ID lifecycle; inspect its preview and receipt-owned retirement behavior rather than manually deleting old projections. A renamed source record is not proof that native commands have been retired or installed. The record itself and its Git history are working state; no separate mutable registry or per-client prompt is authoritative.

The shared registry home is the private agents repository's `commands/definitions/`, exposed locally at `~/.agents/commands/definitions/`. One authored record per stable command ID; names and aliases are invocation labels. Store references to procedures and bindings, not copies of their bodies. For the concrete version 1 record, consult the platform README and executable validator as the single schema authority; this skill does not maintain a duplicate schema. Check the installed capability first.

Record the command's purpose, maintainer, typed handler, inputs and no-argument behavior, read/write effects, bindings, and intended frameworks. Procedure handlers include exact ordered lineage; component views and delegation reference their owner's contract and never auto-dispatch. Use logical skill/source identities plus relative paths; resolve local checkouts via Skillex rather than persisting a machine path. Check the current validator and README for typed contract and source-qualified route requirements. A source-qualified route may help when the catalog copy has drifted; it does not activate or reconcile that copy. Verify the actual ownership/route relationship and explicit links; a textual mention alone is not parentage. Missing, repeated or ambiguous lineage is an error, never a reason to guess.

For a procedure handler, load only its actual lineage before the primary leaf. Secondary skills are dependencies, loaded when the handler needs them. For component views or delegation, follow the declared CLI/handoff contract without inventing a skill lineage. Do not promote leaf procedures or client-specific wrapper skills into the global discovery root. Arguments remain prompt data: native templates contain no argument-interpolating shell blocks, `eval`, or permission bypass. Validate structured options before any subsequent subprocess call.

## Produce projections and establish the actual result

Use the platform-owned adapter implementation, not a new renderer in this skill. Use `list`/`show` to inspect, `validate` to resolve the record and bindings, and `prompt` to inspect the literal-input instruction. Preview `render` or `install` for selected outputs before an authorized `--apply`, then use `check`; read the platform README for options and partial-apply recovery. Preserve existing directory aliases and foreign files; the implementation refuses collisions or modified owned output and records per-file hashes. Plugin source outputs must be untracked and ignored. Native plugin install/reload remains separate. Generated files and copied plugin caches are projections, not alternate editing surfaces. Deleting or renaming a definition does not authorize deleting unknown files.

Once a supported implementation and installed projections exist, check default behavior and supplied arguments in two unlike available runtimes, including a quote/newline/dollar example where relevant. For a proposal-only handoff, list these invocation checks as pending instead. A parsed file proves format; discovery proves availability; a real invocation proves routing and argument behavior. Report unsupported frameworks, configuration errors, copied-cache staleness and unknown evidence separately; never weaken the requested semantics silently to claim parity. Refresh only the affected adapter's reference when evidence changes.

Finalize with the canonical record location/ID, maintainer, handler and lineage, resolved bindings, exact native names, and a per-framework status: proposed, rendered, installed, discovered, or invoked. For an inspection request, return findings without changing definitions or installation. Commit and push owned source changes; do not claim installed commands when only the authoring workflow or proposal was delivered.

For changes to this authoring procedure itself, its [build notes](.memlog.md) preserve requested directions versus recommended defaults; they are not the commands registry. The [verification record](references/verification.md) distinguishes source checks and authoring exercises from pending native runtime delivery.
