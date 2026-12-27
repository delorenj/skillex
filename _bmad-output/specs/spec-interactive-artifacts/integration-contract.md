# Authoring and integration contract

## Custody

Skillex PM owns SKRILL-75 acceptance. After Krebs dispatch, one coding worker owns the local assembler, adapted design fragments, tests and example under `scripts/interactive-artifacts/`, with the authoring recipe at `skills/skillex-skill-registry/subskills/interactive-artifacts/SUBSKILL.md` and one route from the existing `skillex-skill-registry` hub. Use a local helper, not a new daemon or MCP server. Keeping executable source outside the vendored skill subtree prevents distribution snapshots from creating another helper copy.

ADR-0002 governs: maintained helper code stays in its owning repository; all-skills may contain a reviewed recipe/provenance reference from the existing artifacts skill, never a second independently maintained helper. Resolve the owning checkout through the existing source identity/resolution path, not a hardcoded machine path. Do not refresh the catalog's skillex-skill-registry snapshot in this first slice: SKRILL-67 owns that scope. A narrow reference from artifacts can point to the maintained recipe/helper without touching its snapshot files. No broad catalog migration, new top-level skill or global activation.

Bloodbank owns artifact storage/service behavior; existing `artifacts/scripts/publish.py` is the unchanged publication client. Holocene owns HOLOC-129 compatibility proof and any justified consumer correction. 33god-pm owns parent outcome 33GOD-192 and its already-running read-only compatibility review.

## Pinned upstream review

Source: `https://github.com/CopilotKit/OpenIntelligentUI`, commit `6f93d01581ac97d46ef1ac8ebc078e36c50bd4cf`.

Inspected `apps/mcp/src/renderer.ts`, `apps/mcp/src/server.ts`, `apps/mcp/package.json` and `LICENSE` at that commit:

- Renderer imports THEME_CSS, SVG_CLASSES_CSS and FORM_STYLES_CSS from `@repo/design-system`; package declares `workspace:*`. A copied renderer is not a standalone dependency. Bundle/select retained CSS at build time and test missing dependencies without network installs.
- Tool schema accepts title and description, but handler destructures only html and assembler takes only html. Adaptation must emit escaped meaningful document title, description and visible context rather than silently discard supplied metadata.
- Renderer prevents default for HTTP links and posts open-link to parent with wildcard target; sendPrompt also posts send-prompt. Do not inherit either bridge or prompt execution. Use ordinary links/fragment navigation compatible with direct and isolated embedded viewing; no parent handler is assumed.
- Upstream CSP permits evaluation/CDNs and connect-src self. Do not copy it as authority to relax Holocene. First useful example should inline its CSS/JS/SVG and need no network API or storage; resolve/validate any supporting relative assets in focused fixtures.
- Package's MCP/Hono/Zod dependencies support an upstream server, not a requirement for this local authoring slice. Do not import the chatbot, CopilotKit/LangGraph/DeepAgent stack or browser provider credentials.
- Compare the upstream standalone exporter identified by root's independent review with the MCP assembler before choosing fragments. The exporter reportedly preserves a title and supplies imports but ignores chat follow-ups; unsupported chat/prompt actions must be rejected or explicitly surfaced, never silently turned into inert controls. Root's source review is not browser proof.
- MIT copyright is `Copyright (c) Atai Barkai`. Retain full MIT permission/warranty notice with copied substantial portions, record source commit, selected paths and local adaptations; retain attribution in published source/bundle where required.

## Example and evidence

Use a useful cost/run-budget calculator report with clearly labeled illustrative inputs, formulas and provenance; do not invent live spend or operational measurements. Arithmetic, invalid inputs, zero/edge values, reset, ordinary outbound links and internal fragments need functional checks. Local control values live in memory; reload/reset returns defaults. No localStorage dependency or implied durable save.

Publish only an explicit sanitized output bundle under canonical project `skillex` with existing publish.py. Retain the complete terminal receipt and verify exact entry/asset bytes and MIME types anonymously. `published` and `duplicate` may establish delivery; `pending` cannot, and `superseded` receives credit only if current served bytes are the reviewed candidate. Do not publish scratch logs, credentials, private evidence or raw tool exports.

Hand HOLOC-129 the exact receipt, artifact URL, source identity and reproducible control/link cases as soon as available. Holocene proves canonical-project discovery, direct/embedded phone/desktop reload behavior, opaque-origin isolation, no parent-chat dependency, no control-triggered agent work/approval changes, preserved revisions, annotations and explicit feedback. This is a joint completion gate, not a circular dependency requiring HOLOC-129 to finish before authoring begins.

Run independent SPEC and QUALITY review against the exact candidate, required owning checks and normal source landing through the responsible worker. Ordinary reviewed source commit/push is already authorized; do not pause to ask whether code may be pushed. PM does not edit code or approve merges. Actual publication and consumer compatibility are separate evidence from source landing; do not close SKRILL-75 solely on fixtures or source delivery.

## Dedupe and sequencing

Current full Skillex board read returned 70 tickets. No other interactive authoring intake was identified among titles and plausible artifact neighbours inspected. SKRILL-30 supplies existing HTML delivery; SKRILL-53 covers historical producer fact emission now superseded in architecture by service-owned facts; SKRILL-54 is gzip MIME; SKRILL-60 is explicit private-evidence prevention; SKRILL-74 is journal recovery. They remain untouched and are not new publishing implementation dependencies. The useful public example uses sanitized authored inputs.

Accept SKRILL-75 as one M-sized, medium-priority cohesive outcome, ahead of the held unrelated Todo ticket. Its helper/recipe/example/tests share one ownership boundary. Krebs alone starts it; Holocene compatibility can coordinate in parallel. No implementation is dispatched during intake.

## Intake validation

Coherence: four stable capability IDs, each with intent and testable success; explicit constraints/non-goals and concrete end-to-end success signal.

Preservation: scope, pinned source defects, MIT provenance, maintained custody, sole-writer rule, existing client/receipt, direct/embedded reload/phone/desktop behavior, calculations/links/reset, canonical project, review preservation, local-state semantics, independent reviews and Krebs dispatch ownership are represented in the kernel or this companion. No unanswered owner choice is required for intake.
