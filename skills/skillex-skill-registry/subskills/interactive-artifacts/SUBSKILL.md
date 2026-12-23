---
name: interactive-artifacts
description: Assemble portable interactive HTML for existing agents.
---

# Interactive artifact authoring

Use this local recipe for reports, diagrams and small tools; it is not an agent runtime or publisher. Resolve the checkout via the installed registry: `skillex vendor show skillex --json` and inspect `data.checkout.root`. The current snapshot is vendor-mode; do not assume the skill directory itself contains the helper. If source resolution fails, repair the configured source checkout rather than guessing a host path.

From that checkout, run:

```sh
# Use a new empty directory; include only these two sanitized outputs in the bundle.
mkdir -p /path/to/output
node scripts/interactive-artifacts/assemble.mjs scripts/interactive-artifacts/example/manifest.json /path/to/output/index.html
node scripts/interactive-artifacts/assemble.mjs scripts/interactive-artifacts/example/guide-manifest.json /path/to/output/guide.html
node --test scripts/interactive-artifacts/assemble.test.mjs
python3 scripts/interactive-artifacts/browser_test.py
```

For a new artifact supply a JSON manifest with nonempty `title`, `description`, `"actions": "local-only"`, and `html` (a body fragment file); optional `css` and `js` name UTF-8 files relative to the manifest. The assembler renders escaped title and description visibly; do not repeat the title as a body heading. The declaration is an author promise: JavaScript is trusted and may only implement local controls. This is not a JavaScript safety scanner, sanitizer, or sandbox; review scripts and test network behavior before publishing. Parent bridges, prompt actions, provider keys and network APIs are unsupported. A direct `window.sendPrompt` call, including dynamic property access, displays an unsupported message, but this fallback cannot detect arbitrary or alternate JavaScript. Replace all such actions with local controls or explain their absence in the artifact.

The bounded HTML dialect accepts common markup and inline SVG shapes, but rejects image/media/resource elements, inline styles and inline event handlers; use separate CSS and JS. CSS resource URLs, imports and escapes are rejected. HTML ordinary `http(s)` links and fragments work without a parent bridge. Forward-only relative anchor paths such as `./guide.html?mode=quick&amp;view=full#details` and `docs/guide.html` are accepted: path components start with an ASCII letter, digit, `_` or `-` and may also contain `.`, and optional fragments use those characters. An optional query before the fragment accepts ASCII letters, digits, `._~+=-`, `%HH` escapes and `&` separators (write `&amp;` in HTML); encode other query characters as `%HH`. Parent or root paths, encoded paths and other query forms are unsupported. Assemble each companion separately into its intended bundle location and explicitly include it; the assembler does not check that a link target exists. Inline SVG must not refer to external resources. Missing source files fail with their path. Do not put secrets or private evidence in the bundle. The output is deterministic for the same inputs and includes upstream license and provenance.

For a local `npm run check`, create an isolated Python 3.12 virtual environment, install `scripts/interactive-artifacts/requirements-browser.txt`, then run that environment's `python -m playwright install chromium` (on a fresh Linux image, use `install --with-deps chromium`). Put its `bin` directory first on `PATH` so the owning test invokes that Python. Missing prerequisites fail rather than silently skip; the Node and publish workflows provision them explicitly.

The example uses invented numbers, no model or API, and memory-only inputs; reset and reload restore defaults. Check arithmetic, links, invalid values and layout at phone and desktop sizes directly and inside the actual consumer. Publication and review are separate: load the `artifacts` skill and use its existing publisher with an explicit sanitized output and canonical project. A pending receipt is not delivery; compare anonymous served bytes and MIME, then verify catalog discovery. Holocene owns actual viewer isolation, revisions, annotations and feedback verification; do not relax its sandbox.

## Upstream choice

At OpenIntelligentUI commit `6f93d01581ac97d46ef1ac8ebc078e36c50bd4cf`, `apps/mcp/src/renderer.ts` assembles an HTML shell with workspace design CSS and parent bridges, without metadata. `apps/app/src/components/generative-ui/export-utils.ts` supplies title and CDN imports but stubs `sendPrompt` to do nothing. This adapter retains selected design tokens/forms from `packages/design-system/src/index.ts`, includes the complete MIT notice, adds escaped title and description, and drops bridges and network imports rather than making follow-ups silently inert. It does not execute the upstream MCP or chat stack.
