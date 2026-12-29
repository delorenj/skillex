# Native framework adapter map

The investigation below was established on **2026-12-28**. It records known native contracts, not certification that a generalized canonical command has been installed. Reuse this map on normal authoring runs; inspect current installed help and the existing adapter, and research only a concrete mismatch. All six frameworks below are **intended targets**; generalized rendering/installation remains pending.

## Linkage from one record

```text
private agents repo: commands/definitions/<record>.json
    -> platform-owned native renderer (pending generalized engine)
    -> generated command / private wrapper in the client's own surface
    -> native load/expansion + user arguments
    -> typed handler:
       hub-owned procedure: hub -> explicit lineage -> primary leaf
       wild procedure: catalog skill itself (no invented hub)
       component view / delegation: documented CLI or handoff contract
```

Use per-file managed projections; whole-directory symlinks work only for genuinely identical dialects and an already-owned directory. The existing OpenCode alias does not authorize replacing Claude's unrelated commands-directory alias. Generated wrapper skill files are client adapters, never new shared catalog skills. Hooks do not turn an unsupported slash name into a registered command: some clients reject the name before prompt hooks run.

## Native contracts

| Framework | Native surface and intended command spelling | Argument handling | Activation / limitation |
|---|---|---|---|
| **OpenCode V2** | Global `~/.config/opencode/commands/<name>.md`; `/<name>` | Markdown body `$ARGUMENTS` | Docs say automatic reload. This host's directory already aliases `~/.agents/commands/`. Keep authored JSON definitions distinct from generated `.md` files. Display-only TUI plugin commands are a different route, not skill prompts. |
| **Claude Code 2.1.358** | Global `~/.claude/commands/<name>.md`; `/<name>` | `$ARGUMENTS` | This host's directory aliases a dotfiles commands tree, not the canonical agents command tree. Preserve it; use the supported managed install or existing `33god` plugin mechanism and verify actual spelling. Same-named skills can take precedence. Plugin commands can be namespaced; do not promise bare names for an untested plugin projection. |
| **Codex 0.180.0** | Explicit-only skill inside existing `33god` plugin; `/33god:<name>` or `$33god:<name>` | Trailing context conversationally; no `$ARGUMENTS` skill substitution | Set `agents/openai.yaml` policy `allow_implicit_invocation: false`. Native install copies plugin source to cache: use supported reinstall and a new session. Deprecated `~/.codex/prompts/` exists as `/prompts:<name>`, but is not the selected design. |
| **Kimi Code 2.1.1** | Plugin manifest `kimi.plugin.json` with `commands` pointing to Markdown; `/33god:<name>` when plugin ID is `33god` | `$ARGUMENTS`; absent placeholder appends `ARGUMENTS: ...` | Local install is copied into Kimi's managed plugin tree. Use native `/plugins install <path>` and reload/new session as supported; no arbitrary global `commands/` directory was verified. A new `33god` Kimi plugin must be installed if absent, not assumed to exist. All plugin paths must remain within its root. |
| **Gemini CLI 0.46.0** | `~/.gemini/commands/<name>.toml`; `/<name>` | TOML `prompt` string with raw `{{args}}` outside shell blocks | `/commands reload` or fresh session. This host reported unrelated invalid `general.preferredEditor=nvim` (accepted value `neovim`); startup and command invocation were not proved. Do not silently change the setting while authoring a command. |
| **Antigravity / Agy 1.6.4** | Private personal `~/.gemini/config/skills/<name>/SKILL.md` or supported plugin skill surface; `/<name>` | Treat trailing user input conversationally; no placeholder contract verified | Separate executable from Gemini. `/skills reload` or fresh session. Explicit-only advertisement policy was not established; names/descriptions may enter discovery. Disclose this difference, never claim Codex's implicit-invocation control works here. Do not install wrapper skills into shared `~/.agents/skills`. |

The ordinary Markdown and TOML paths are native discovery contracts, **not a claim that the future installer has permission to overwrite their current contents**. Each target needs collision checks and preserved ownership. Respect `XDG_CONFIG_HOME`, client-specific home overrides and resolved actual paths when supported; do not treat the displayed defaults as a portable fixed-path API.

## Evidence to retain

Keep distinct stages: **definition proposed → rendered → installed → discovered → invoked**. No source/format check proves the later stages. Test empty and supplied inputs in two unlike runtimes; record per-client gaps rather than declaring universal parity. When a required capability is absent, report it explicitly. A normal-chat fallback which reads the procedure can help the user but is not proof the slash command exists.

Quotes, newlines, dollars, backticks and delimiter-like input must remain prompt data. Use literal native placeholders only in the prompt portion. No template-time shell block, `eval`, network fetch or hidden permission change is part of this adapter design. Each procedure validates arguments before executing any subprocess or effect.

These targets do not authorize adding Hermes, other clients, a recurring sync clock, or a new plugin system. Extend the map when explicitly requested, reuse the same canonical record and native adapter ownership.

## Sources

- [OpenCode V2 commands](https://opencode.ai/docs/commands/) — Markdown discovery, `$ARGUMENTS`, precedence and reload.
- [Claude commands and skills](https://code.claude.com/docs/en/slash-commands) — legacy Markdown command support and skill precedence.
- [Codex custom prompts](https://developers.openai.com/codex/custom-prompts/) — deprecation and `/prompts:` distinction. Existing platform source `33god-platform/agent-cli/codex/` and hub `agent-cli-extensions` Codex reference define the chosen plugin wrapper.
- [Kimi plugin commands](https://kimi.com/code/docs/en/kimi-code-cli/customization/plugins.html#plugin-slash-commands) — namespacing, substitution, root containment and managed copies.
- [Gemini custom commands](https://geminicli.com/docs/cli/custom-commands/) — TOML, `{{args}}` and reload.
- [Antigravity skills](https://antigravity.google/docs/skills.md) — separate private root, slash invocation, progressive disclosure and reload.

Native adapter implementation and exact supported install commands belong to `33god-platform/agent-cli/`, resolved from `skillex vendor show 33god-platform --json` at `data.checkout.root`. For view/plugin internals load the platform hub's `subskills/agent-cli-extensions/SUBSKILL.md`. Do not paste its plugin code or broaden the existing `/identity` handler into a generic workflow engine.
