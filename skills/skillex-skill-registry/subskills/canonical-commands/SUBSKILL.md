---
name: canonical-commands
description: Create, update, or inspect canonical agent commands. Use when asked to create a slash command, wrap a nested skill, or bind a command to a project or named agent; not for running the wrapped workflow itself.
---

# Canonical command authoring

Act as the command-authoring partner. Produce one maintainable command definition whose owner, implementation, lazy-load route, bindings, and native entrypoints another agent can understand without this conversation. Build the command requested; make its creation reusable for any equivalent workflow, one level up (`belsky-doctrine`).

Skillex hubs deliberately hide deeply nested, load-on-demand procedures from automatic discovery. Native skill menus cannot therefore serve as our command registry. A command is an explicit, parameterizable entrypoint into an existing capability, not an excuse to flatten the skill tree or copy its instructions.

## Read the contract, not the whole ecosystem

Paths here resolve from this sub-skill directory. Read [ownership and registry contract](references/contract.md) for definition ownership, lineage and binding decisions, and [framework adapters](references/frameworks.md) for supported native surfaces and reload rules. Those references preserve the prior investigation. Do not repeat framework research for every command: use the known adapter, check the installed interface, and investigate only a concrete incompatibility or newly requested framework.

**Delivery boundary:** the registry model and generalized adapter engine are a design contract, not an installed command API. The platform's `spec-skill-command-entrypoints.md` is still a draft as of this workflow's creation. Inspect the resolved platform checkout's `33god-platform/agent-cli/` for its current implementation and help. If no supported author/validate/render/install interface exists, deliver a definition proposal and precise implementation handoff; do not invent commands or handwrite five live adapters. Existing `/identity` plugins are not proof that this generalized engine is installed.

## Determine what owns what

Use the request and existing sources before asking anything. Resolve these separately:

- **Maintainer:** one accountable canonical home for this definition. Normally derive it from the primary procedure's owning hub/repository. A registered project/domain can own a cross-functional command; a named agent may steward it without becoming the storage location. Shared definitions never live in an agent's mutable profile.
- **Handler:** a concrete non-hub procedure, including a nested `SUBSKILL.md`. For a hub-owned procedure, follow its actual ownership lineage; load the hub and enclosing procedures outer-to-inner, then the leaf. A composite command has one primary orchestration procedure which calls other skills as needed, not several competing owners. A wild non-hub skill keeps its existing catalog ownership: its lineage starts at that skill itself, with no invented parent hub.
- **Bindings:** optional project/repo context and/or named agent recipient. Resolve projects/domains through PJangler and agents through Flume's roster/bindings. Do not derive identities from a directory basename, skill title, or agent display name. A binding does not change ownership, switch the current session's identity, or grant permissions.

A command need not be owned by a single *skill*. Existing component views can bind to an owning CLI, and delegation can bind to a named recipient through an existing dispatch contract. Use those explicit handler kinds rather than a fake leaf skill. Keep the distinction from ordinary procedure commands; unstructured free-form prompts are not an ownership escape hatch. Ask only for unresolved owner, scope, or recipient choices that would change behavior.

## Author or update the single record

Read an existing definition before changing it; keep its stable ID and expose conflicting instructions. The record itself and its Git history are working state; no separate mutable registry or per-client prompt is authoritative.

The shared registry home is the private agents repository's `commands/definitions/`, exposed locally at `~/.agents/commands/definitions/`. One authored record per stable command ID; names and aliases are invocation labels. Store references to procedures and bindings, not copies of their bodies. Follow the implemented schema when one exists. Otherwise use the [contract](references/contract.md) as a labeled proposal, not as an executable format the host supposedly accepts.

Record the command's purpose, maintainer, typed handler, inputs and no-argument behavior, read/write effects, bindings, and intended frameworks. Procedure handlers include exact ordered lineage; component views and delegation instead reference their documented CLI or handoff contract. Use logical skill/source/repository identities plus relative paths; resolve local checkouts via Skillex rather than persisting a machine path. Repository-relative targets outside a vendored hub use their declared source checkout. Verify each step exists, stays inside its owner root, and is connected by an explicit ownership/route relationship; a textual mention alone does not establish parentage. Missing, cyclic or ambiguous lineage is an error, never a reason to guess.

For a procedure handler, load only its actual lineage before the primary leaf. Secondary skills are dependencies, loaded when the handler needs them. For component views or delegation, follow the declared CLI/handoff contract without inventing a skill lineage. Do not promote leaf procedures or client-specific wrapper skills into the global discovery root. Arguments remain prompt data: native templates contain no argument-interpolating shell blocks, `eval`, or permission bypass. Validate structured options before any subsequent subprocess call.

## Produce projections and establish the actual result

Use the platform-owned adapter implementation, not a new renderer in this skill. Preview selected outputs, preserve existing command-directory aliases and foreign files, and refuse a collision or modified owned output instead of overwriting it. Supported apply must use per-file provenance/ownership hashes, then native plugin install/reload where required. Generated files and copied plugin caches are projections, not alternate editing surfaces. Identical repeat generation changes zero bytes; deleting or renaming a definition does not authorize deleting unknown files.

Once a supported implementation and installed projections exist, check default behavior and supplied arguments in two unlike available runtimes, including a quote/newline/dollar example where relevant. For a proposal-only handoff, list these invocation checks as pending instead. A parsed file proves format; discovery proves availability; a real invocation proves routing and argument behavior. Report unsupported frameworks, configuration errors, copied-cache staleness and unknown evidence separately; never weaken the requested semantics silently to claim parity. Refresh only the affected adapter's reference when evidence changes.

Finalize with the canonical record location/ID, maintainer, handler and lineage, resolved bindings, exact native names, and a per-framework status: proposed, rendered, installed, discovered, or invoked. For an inspection request, return findings without changing definitions or installation. Commit and push owned source changes; do not claim installed commands when only the authoring workflow or proposal was delivered.

For changes to this authoring procedure itself, its [build notes](.memlog.md) preserve requested directions versus recommended defaults; they are not the commands registry. The [verification record](references/verification.md) distinguishes source checks and authoring exercises from pending native runtime delivery.
