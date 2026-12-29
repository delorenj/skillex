# Canonical command contract

This is the authoring model for skill-backed agent commands. The platform source implements a version 1 validator and renderer; independent review, delivery and installation are separate from source implementation. Check the resolved platform `33god-platform/agent-cli/README.md` and installed help for actual capability. Its executable validator is the single schema authority; the checklist here is not a second schema. Existing command files and `/identity` adapters retain their current owners. The workflow adds no second scheduler, execution service, or identity registry.

## Why a separate entrypoint

A hub is the non-overlapping ownership/routing surface of a repository, domain, or cross-functional capability. Its leaf procedures can be nested and deliberately invisible to native skill discovery. A command exposes a selected action without advertising every leaf or copying its instructions. Command names are human-facing affordances, not skill ownership or executable identities.

## Three independent relationships

| Relationship | Question it answers | Rule |
|---|---|---|
| Maintainer | Who changes this command when its intent is wrong? | One accountable home, normally the primary procedure's owner. Version 1 records its registered PJangler project ID, including for a domain owner. An agent may be a named steward, not the only durable owner. |
| Implementation | What actually performs the request? | One primary typed handler. A procedure may call several skills, each retaining its own owner. |
| Binding | Where does it run or who receives it? | Optional registered project/repo context and/or named agent recipient; not a transfer of ownership or authority. |

The authoring procedure belongs to the **Skillex hub**. Skillex supplies skill identity, lineage evidence and the authoring/validation contract. **Platform agent-CLI integration** supplies native dialect rendering, installation, reload and capability checks. **PJangler** resolves registered projects/repositories/domains. **Flume** resolves named agents and their domain/project bindings. Neither a native wrapper nor the commands registry may grow a competing resolver. Use each owner's current help and published interface; absent or conflicting identity stays unresolved.

A broad skill mention or import is a dependency, not ownership. Existing wild skills remain catalog-owned and unparented; no synthetic hub is assigned to make the graph tidy. A repository with no usable procedure does not acquire one merely by having a project ID. If new orchestration is needed, author it once inside that owner's hub before making a procedure command.

## One source of record

The tracked private `delorenj/agents` repository owns `commands/definitions/`; `~/.agents/commands/definitions/` is its local checkout location, not an unrelated machine-local database. On another machine resolve that same checkout. There is one authored record per stable command ID; visible names and aliases can change without changing identity. Avoid name collisions within every projected native namespace; a conflict is not a last-writer-wins rule.

Native Markdown, TOML, explicit wrapper skills, plugin copies, install receipts and derived indexes are projections. None becomes an editable second registry. Procedure bodies stay in their source repository. To change default intent edit the record; to change how the procedure works edit its owner; to change a client's syntax edit the adapter. Do not copy definitions into every project or agent profile. A project-specific command can live in the single registry with an explicit project binding; distributed repo-owned registry fragments are outside this design.

## Handler kinds

- **Procedure (default):** exact non-hub skill/procedure reference. A hub-owned procedure carries its explicit parent chain; a wild catalog-owned skill starts at itself without a hub requirement. A hub alone is a router, not an executable action. A leaf can be `SUBSKILL.md` or an established procedural reference; do not rename existing procedures just to satisfy the model.
- **Component view (bounded exception):** an owning component's established read-only CLI view, with its documented arguments/output. Existing `/identity` is the precedent. Native adapters must not recreate the view.
- **Delegation (bounded exception):** a registered recipient and an established handoff contract. Version 1 requires an agent binding; the renderer never auto-dispatches. Follow the established handoff and its authorization, not an invented dispatch command. Do not retarget the current agent's identity or expand recipient permissions.

For either kind, inspect the current platform validator and README for the required typed contract, rather than substituting arbitrary documentation or duplicating its schema here.

A command can span many skills but still has one primary orchestration procedure and one accountable maintainer. A request for two independent actions may warrant two commands rather than a new orchestration skill. A named agent or registered repo alone is insufficient executable behavior.

## Authoring record checklist

This is conceptual metadata, **not a published JSON Schema**. Use the platform README's version 1 record description and the actual executable validator; check that the needed interface is installed before relying on it:

- Stable command ID; display name, aliases and description.
- Maintainer's canonical home and, if applicable, registered project/domain and named steward.
- Handler kind and source identity; procedure reference or documented component/delegation contract.
- For hub-owned procedure handlers, explicit outer-to-inner lineage: hub identity, optional enclosing sub-procedures, primary leaf. A wild procedure starts at its catalog skill itself. Non-procedure handlers reference their own CLI/handoff contracts, not a fabricated lineage. Identify files with declared source plus relative path, not fixed home paths. Cross-hub dependencies are not extra parents.
- Inputs, no-argument behavior, intended effects and explicit authorization requirements.
- Optional fixed project, agent and domain bindings. Domain requires both project and agent and the PJangler domain relationship contract. A mismatch must not silently replace an explicit binding with cwd or a different agent. Revalidate logical IDs at invocation; install-time existence is not permanent runtime truth.
- Intended frameworks and required capabilities. A native name/path is adapter output, not the command's semantic identity.

Check the current validator and README for root resolution, contained paths, skill identity, explicit predecessor links and wild-skill classification. Independently confirm the actual ownership/route relationship: generic mentions and directory nesting are not proof of semantic parentage. A source-qualified first `SKILL.md` can route through the owning checkout when catalog content has drifted; this does not sync or activate the catalog. Missing or unresolved ownership remains a handoff, not an automated validation claim.

## Worked mappings

| Request | Maintainer | Handler | Binding |
|---|---|---|---|
| Research and add accomplishment artifact | Outcome workflow's platform owner | Agentic system-outcomes procedure under `33god-hub`; source workflow remains `33god-platform/outcomes/` | None required; project context is input, not command ownership |
| Create another canonical command | Skillex | Agentic `skillex-skill-registry` → `subskills/canonical-commands/SUBSKILL.md` | Optional project/agent proposed for the new command |
| Run a project-scoped procedure | Its owning hub/repo | Exact leaf, possibly reusing another hub through a declared dependency | Registered project; no guessed cwd substitution |
| Ask a domain specialist to do something | Owning project/domain's orchestration owner | Explicit handoff or existing dispatch contract | Named Flume agent; verify domain/project match |

Do not create live commands for these examples merely because they appear here. The corrected first command is `/add-accomplishment`: retain stable record ID `canonical-accomplishments`, rename the public name, and do not retain the old name as an alias. It is agentic research and authoring, not a deterministic listing shortcut. Elicit a missing subject or context; research original prompts, discussion, decisions and delivery evidence, then synthesize an audience-safe artifact linked to its durable recognition. Keep private full evidence separate and never publish raw private prompts. The platform's `outcomes/report.py` is a deterministic renderer used *within* that agent-led workflow; it does not research, publish or record on the agent's behalf. Completion requires both artifact output and a linked recognition record with verified publication receipt and record readback; distinguish draft, recorded and published stages and report missing evidence as incomplete. List/show/filter/deduplication/validation/persistence remain with the deterministic outcome CLI, separate from authoring. `/command-create` remains agentic. These are authoring directions, not proof that the private record, platform candidate or native projections have been delivered.

## Validation and lifecycle

The platform implementation previews outputs, records exact file ownership and hashes, preserves foreign siblings and refuses edited managed outputs. Same-ID rename support is being implemented in the platform: an optional `retired_names` declaration bounds old names, and selected-client retirement is limited to unchanged projections owned by that stable ID's receipt. Preview creates and retirements, check for stale known projections, and inspect receipts after a partial apply; conflicts or modified/foreign files must be preserved. Other clients, commands, shared manifests and directory aliases remain untouched. Verify the actual platform README, validator and installed help before relying on this lifecycle; a candidate or declaration alone does not prove support or retirement. Never manually unlink native files or blanket-delete a commands directory. Native plugin caches that copy files need supported reinstall followed by reload/fresh-session checks. Required semantics unavailable on a client yield an explicit unsupported-capability result, not a watered-down command with the same name.
