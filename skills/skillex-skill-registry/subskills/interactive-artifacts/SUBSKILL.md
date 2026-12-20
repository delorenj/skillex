---
name: interactive-artifacts
description: Assemble portable interactive HTML for existing agents.
---

# Interactive artifact authoring

Use this local recipe for reports, diagrams and small tools; it is not an agent runtime or publisher. Resolve the checkout via the installed registry: `skillex vendor show skillex --json` and inspect `data.checkout.root`. The current snapshot is vendor-mode; do not assume the skill directory itself contains the helper. If source resolution fails, repair the configured source checkout rather than guessing a host path.

From that checkout, run:

```sh
node scripts/interactive-artifacts/assemble.mjs scripts/interactive-artifacts/example/manifest.json /path/to/output/index.html
node --test scripts/interactive-artifacts/assemble.test.mjs
```

For a new artifact supply a JSON manifest with nonempty `title`, `description`, and `html` (a body fragment file); optional `css` and `js` name UTF-8 files relative to the manifest. Inputs are trusted authored source, not untrusted HTML. Design and license are bundled locally. Inline resources; missing files fail with their path. Replace parent bridges and prompt actions with local controls or explicitly explain why unsupported; ordinary links and fragments need no bridge. Do not put secrets or private evidence in the bundle. The output is deterministic for the same inputs and includes upstream license and provenance.

The example uses invented numbers, no model or API, and memory-only inputs; reset and reload restore defaults. Check arithmetic, links, invalid values and layout at phone and desktop sizes directly and inside the actual consumer. Publication and review are separate: load the `artifacts` skill and use its existing publisher with an explicit sanitized output and canonical project. A pending receipt is not delivery; compare anonymous served bytes and MIME, then verify catalog discovery. Holocene owns actual viewer isolation, revisions, annotations and feedback verification; do not relax its sandbox.

## Upstream choice

At OpenIntelligentUI commit `6f93d01581ac97d46ef1ac8ebc078e36c50bd4cf`, `apps/mcp/src/renderer.ts` assembles an HTML shell with workspace design CSS and parent bridges, without metadata. `apps/app/src/components/generative-ui/export-utils.ts` supplies title and CDN imports but stubs `sendPrompt` to do nothing. This adapter retains selected design tokens/forms from `packages/design-system/src/index.ts`, includes the complete MIT notice, adds escaped title and description, and drops bridges and network imports rather than making follow-ups silently inert. It does not execute the upstream MCP or chat stack.
