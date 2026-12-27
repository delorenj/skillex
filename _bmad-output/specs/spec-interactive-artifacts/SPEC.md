---
id: SPEC-interactive-artifacts
companions:
  - integration-contract.md
sources:
  - https://plane.delo.sh/33god/browse/SKRILL-75/
  - https://plane.delo.sh/33god/browse/33GOD-192/
---

# Interactive hosted artifacts

## Why

Give existing agents a reusable path to author useful hosted reports, dashboards, diagrams and small tools. Build for every existing agent authoring an artifact, not a new live-chat product. Reuse the proven publishing service and existing Holocene review surface.

## Capabilities

- **CAP-1**
  - **intent:** An existing agent can author a portable, complete interactive HTML artifact through one maintained recipe.
  - **success:** Identical inputs produce identical complete documents with meaningful title/description and resolved design/assets; focused tests cover metadata escaping, local assets and useful missing-dependency failures.
- **CAP-2**
  - **intent:** Readers can operate a useful report or small tool without a parent chat or model session.
  - **success:** A cost/run-budget calculator report has independently checked arithmetic, invalid/edge inputs, reset and ordinary links on phone and desktop; controls and reload work directly and in isolated embedded viewing without model/API calls.
- **CAP-3**
  - **intent:** An author can publish the explicit artifact bundle under its canonical project and provide verified delivery evidence.
  - **success:** Existing publish.py returns a terminal receipt, served entry/assets match the reviewed bytes and MIME types, and the artifact appears under project skillex in the existing catalog. Pending is never delivery evidence.
- **CAP-4**
  - **intent:** Readers can use the same artifact inside Holocene without losing isolation or existing review behavior.
  - **success:** HOLOC-129 supplies actual phone/desktop compatibility evidence for the published example, including preserved revisions, annotations and explicit feedback; local controls neither dispatch work nor change approval.

## Constraints

- Skillex owns maintained authoring code and the existing hub route; custody and upstream adaptation details are in the companion. No second top-level skill or helper copy in all-skills.
- Reuse only useful authoring/design fragments from pinned OpenIntelligentUI; retain MIT notice and adaptation provenance.
- Bloodbank artifact-service remains the sole storage writer. Reuse existing publish.py and receipt semantics unchanged; no service change is presumed.
- Preserve Holocene's opaque-origin sandbox and network policy. Controls cannot depend on parent bridges, browser provider keys or storage APIs unavailable in the sandbox.
- Describe local state truthfully: the first example uses in-memory values, reset/reload restores defaults, and these values are not durable review state.
- Krebs alone dispatches implementation. One delegated implementer after dispatch; independent specification and quality review, owning checks and source-main delivery proof precede accepted close. No competing implementation against the root read-only compatibility review.

## Non-goals

- A live-chat builder, chatbot/DeepAgent runtime, browser model keys, sendPrompt execution, new global MCP connection or fleet rollout.
- A second publisher, registry, renderer/review surface, permission relaxation, storage writer or speculative service work.
- Reimplementing existing publication, journal recovery, MIME or private-evidence tickets.

## Assumptions

- A clearly labeled illustrative cost/run-budget calculator report is a useful first small tool; it is not a claim about live spend.

## Success signal

An existing agent authors and publishes the useful calculator/report through the maintained path. Its verified URL survives reload and works on phone/desktop both directly and within Holocene, with correct arithmetic, links and local controls, while existing review behavior remains intact.
