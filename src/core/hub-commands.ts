import { execFile } from "node:child_process";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { discoverRegistry } from "./discovery.js";
import { SkillexError } from "./error.js";
import { ownedSkill } from "./owned-sources.js";
import { type Diagnostic, ExitCode, makeResult, type ResultEnvelope } from "./result.js";
import type { RegistryOptions } from "./selection.js";

const execute = promisify(execFile);
export const COMMANDS_START = "<!-- skillex:commands:start -->";
export const COMMANDS_END = "<!-- skillex:commands:end -->";
export const COMMANDS_SPEC = "usage.kdl";
const MAX_SPEC_BYTES = 1024 * 1024;

interface UsageFlag {
  readonly usage: string;
}
interface UsageCommand {
  readonly name: string;
  readonly flags: readonly UsageFlag[];
  readonly subcommands: Readonly<Record<string, UsageCommand>>;
}
interface UsageDocument {
  readonly bin: string;
  readonly cmd: UsageCommand;
}

function diagnostic(
  code: Diagnostic["code"],
  message: string,
  path: string,
  fix: string,
): Diagnostic {
  return {
    code,
    severity: code.startsWith("E_") ? "error" : code.startsWith("W_") ? "warning" : "info",
    message,
    path,
    fix,
  };
}

async function usage(args: readonly string[], path: string): Promise<string> {
  // usage is a mise tool on development hosts and a direct binary in CI.
  for (const [binary, argv] of [
    ["usage", args],
    ["mise", ["exec", "--", "usage", ...args]],
  ] as const) {
    try {
      return (await execute(binary, argv, { maxBuffer: 8 * MAX_SPEC_BYTES })).stdout;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT" && binary === "usage") continue;
      throw new Error(
        `Cannot parse usage spec ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  throw new Error("Neither usage nor mise is available to parse the spec.");
}

function validCommand(value: unknown): value is UsageCommand {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.name === "string" &&
    item.name.length > 0 &&
    Array.isArray(item.flags) &&
    item.flags.every((flag) => flag && typeof flag.usage === "string") &&
    item.subcommands !== null &&
    typeof item.subcommands === "object" &&
    !Array.isArray(item.subcommands) &&
    Object.values(item.subcommands).every(validCommand)
  );
}

/** Render only from usage's parsed representation, never from handwritten CLI metadata. */
export async function renderHubCommands(
  hub: string,
): Promise<{ block: string | null; findings: Diagnostic[] }> {
  const path = join(hub, COMMANDS_SPEC);
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size > MAX_SPEC_BYTES)
      throw new Error("spec must be a regular file of at most 1 MiB");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return {
        block: null,
        findings: [
          diagnostic(
            "I_HUB_COMMANDS_SPEC_MISSING",
            `No ${COMMANDS_SPEC}; command generation skipped.`,
            path,
            `Add a valid ${COMMANDS_SPEC} to opt in.`,
          ),
        ],
      };
    return {
      block: null,
      findings: [
        diagnostic(
          "E_HUB_COMMANDS_SPEC_INVALID",
          `Invalid usage spec: ${error instanceof Error ? error.message : String(error)}`,
          path,
          "Use a regular, valid usage.kdl file inside the hub.",
        ),
      ],
    };
  }
  try {
    await usage(["lint", "-W", path], path);
    const document = JSON.parse(
      await usage(["generate", "json", "-f", path], path),
    ) as UsageDocument;
    if (
      !document ||
      typeof document.bin !== "string" ||
      !document.bin.trim() ||
      !validCommand(document.cmd)
    )
      throw new Error("usage produced an incomplete command tree");
    const rows: string[] = [];
    const walk = (command: UsageCommand, parents: readonly string[]) => {
      const parts = [...parents, command.name];
      rows.push(
        `- \`${parts.join(" ")}\`${command.flags.length ? ` — ${command.flags.map((flag) => `\`${flag.usage.replaceAll("`", "\\`")}\``).join(", ")}` : ""}`,
      );
      for (const child of Object.values(command.subcommands)) walk(child, parts);
    };
    walk(document.cmd, []);
    return { block: `${rows.join("\n")}\n`, findings: [] };
  } catch (error) {
    return {
      block: null,
      findings: [
        diagnostic(
          "E_HUB_COMMANDS_SPEC_INVALID",
          `Cannot render ${COMMANDS_SPEC}: ${error instanceof Error ? error.message : String(error)}`,
          path,
          "Correct the usage spec with `usage lint -W` before regenerating.",
        ),
      ],
    };
  }
}

export function commandSection(
  text: string,
  block: string,
  path: string,
): { next: string | null; findings: Diagnostic[] } {
  const starts = [...text.matchAll(/<!-- skillex:commands:start -->/g)];
  const ends = [...text.matchAll(/<!-- skillex:commands:end -->/g)];
  if (
    starts.length !== 1 ||
    ends.length !== 1 ||
    (starts[0]?.index ?? -1) >= (ends[0]?.index ?? -1)
  )
    return {
      next: null,
      findings: [
        diagnostic(
          "E_HUB_COMMANDS_MARKERS",
          "Expected exactly one ordered command marker pair; hub unchanged.",
          path,
          `Put ${COMMANDS_START} and ${COMMANDS_END} once in SKILL.md, in that order.`,
        ),
      ],
    };
  const from = (starts[0]?.index ?? 0) + COMMANDS_START.length;
  const to = ends[0]?.index ?? from;
  return { next: `${text.slice(0, from)}\n${block}${text.slice(to)}`, findings: [] };
}

export async function inspectHubCommands(
  hub: string,
): Promise<{ next: string | null; original: string | null; findings: Diagnostic[] }> {
  const generated = await renderHubCommands(hub);
  if (generated.block === null) return { next: null, original: null, findings: generated.findings };
  const path = join(hub, "SKILL.md");
  try {
    const info = await lstat(path);
    if (!info.isFile()) throw new Error("SKILL.md must be a regular file");
    const original = await readFile(path, "utf8");
    const section = commandSection(original, generated.block, path);
    return { next: section.next, original, findings: section.findings };
  } catch (error) {
    return {
      next: null,
      original: null,
      findings: [
        diagnostic(
          "E_HUB_COMMANDS_MARKERS",
          `Cannot read hub: ${error instanceof Error ? error.message : String(error)}`,
          path,
          "Restore a regular SKILL.md with one marker pair.",
        ),
      ],
    };
  }
}

export interface GenerateHubCommandsOptions extends RegistryOptions {
  readonly path?: string;
  readonly dryRun?: boolean;
}

export async function generateHubCommands(
  name: string | undefined,
  options: GenerateHubCommandsOptions = {},
): Promise<ResultEnvelope<{ path: string; changed: boolean; skipped: boolean } | null>> {
  try {
    if ((name === undefined) === (options.path === undefined))
      return makeResult("skill commands", null, {
        exit: ExitCode.CONFIG,
        findings: [
          diagnostic(
            "E_USAGE",
            "Choose a declared hub name or --path, not both or neither.",
            "",
            "Use skill commands <name> or skill commands --path <hub>.",
          ),
        ],
      });
    let hub: string;
    if (name !== undefined) {
      const registry = await discoverRegistry(options);
      const owned = await ownedSkill(registry, name);
      if (!owned)
        return makeResult("skill commands", null, {
          exit: ExitCode.CONFIG,
          findings: [
            diagnostic(
              "E_SKILL_NOT_REPO_OWNED",
              `${name} is not a declared link-mode hub.`,
              name,
              "Use --path for a local owning hub, or declare a link-mode source.",
            ),
          ],
        });
      hub = owned.path;
    } else {
      hub = resolve(options.cwd ?? process.cwd(), options.path ?? ".");
    }
    const result = await inspectHubCommands(hub);
    const path = join(hub, "SKILL.md");
    if (result.next === null || result.original === null) {
      const skipped = result.findings.every((item) => item.severity === "info");
      return makeResult(
        "skill commands",
        { path, changed: false, skipped },
        { exit: skipped ? ExitCode.SUCCESS : ExitCode.REFUSED, findings: result.findings },
      );
    }
    const changed = result.next !== result.original;
    if (changed && !options.dryRun) {
      // Reject a replaced file between inspection and write rather than following a new symlink.
      const before = await lstat(path);
      if (!before.isFile() || (await readFile(path, "utf8")) !== result.original)
        throw new Error("SKILL.md changed during generation; retry.");
      await writeFile(path, result.next, { flag: "w" });
    }
    return makeResult("skill commands", { path, changed, skipped: false });
  } catch (error) {
    if (error instanceof SkillexError)
      return makeResult("skill commands", null, { exit: error.exit, findings: error.findings });
    return makeResult("skill commands", null, {
      exit: ExitCode.REFUSED,
      findings: [
        diagnostic(
          "E_HUB_COMMANDS_IO",
          error instanceof Error ? error.message : String(error),
          options.path ?? name ?? "",
          "Check the hub and retry.",
        ),
      ],
    });
  }
}
