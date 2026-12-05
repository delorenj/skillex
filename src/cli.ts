#!/usr/bin/env node
import { writeFile } from "node:fs/promises";
import { Command, CommanderError } from "commander";
import { registerAcquisitionCommands } from "./commands/acquisition.js";
import { registerBmadCommands } from "./commands/bmad.js";
import { registerClientCommands } from "./commands/clients.js";
import { registerCompositionCommands } from "./commands/compositions.js";
import { registerDiagnosticCommands } from "./commands/diagnostics.js";
import { registerIntegrationCommands } from "./commands/integrations.js";
import { registerMigrationCommand } from "./commands/migrate.js";
import { registerProfileCommands } from "./commands/profiles.js";
import { registerReceiptCommands } from "./commands/receipts.js";
import { registerRootCommands } from "./commands/roots.js";
import { registerSelectionCommands } from "./commands/selections.js";
import { registerSourceCommands } from "./commands/source.js";
import { registerSyncCommand } from "./commands/sync.js";
import { registerVendorCommands } from "./commands/vendor.js";
import { contextSkillGraph } from "./core/skill-graph-context.js";
import { renderSkillGraphHtml } from "./core/skill-graph-html.js";
import { parseDepth, parseFocus, startSkillGraphServer } from "./core/skill-graph-serve.js";
import {
  createSkill,
  ExitCode,
  generateHubCommands,
  importSkill,
  lintSkill,
  listSkills,
  makeResult,
  type RegistryOptions,
  type ResultEnvelope,
  type SkillDetails,
  SkillexError,
  showSkill,
  VERSION,
} from "./index.js";
import { usageSpec } from "./usage.js";

const args = process.argv.slice(2);
const terminator = args.indexOf("--");
const flags = terminator === -1 ? args : args.slice(0, terminator);
// Commander may stop parsing at help/version or an error before seeing --json.
// Recognize this output flag first so either flag order has the same contract.
const jsonOutput = flags.includes("--json");
let output = "";
let handled = false;

export { usageSpec } from "./usage.js";
export const program = new Command()
  .name("skillex")
  .description("Manage the canonical skill catalog and agent activation roots.")
  .version(VERSION, "-V, --version", "Show the installed package version.")
  .option("--usage-spec", "Print the usage specification.")
  .option("--json", "Emit a structured result on stdout.")
  .option("--registry-root <path>", "Use this local registry checkout for catalog operations.")
  .enablePositionalOptions()
  .allowExcessArguments(false)
  .configureOutput({
    writeOut: (text) => {
      output += text;
    },
    writeErr: () => {},
  })
  .exitOverride()
  .action(() => help(program));

function emit(result: ResultEnvelope<unknown>, text = ""): void {
  handled = true;
  if (jsonOutput) {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } else {
    if (text) process.stdout.write(text);
    for (const finding of result.findings) {
      process.stderr.write(`${finding.code}: ${finding.message}\n`);
      if (finding.fix) process.stderr.write(`  ${finding.fix}\n`);
    }
  }
  process.exitCode = result.exit;
}

interface CliOptions {
  registryRoot?: string;
  query?: string;
  dryRun?: boolean;
  description?: string;
  name?: string;
  path?: string;
  maxLines?: string;
  lint?: boolean;
  lintWild?: boolean;
  html?: string;
  context?: string;
  focus?: string[];
  depth?: string;
  serve?: boolean;
  listen?: string;
  hermesRoot?: string;
  hermesAgent?: string;
}

function registryOptions(command: Command): RegistryOptions {
  const { registryRoot } = command.optsWithGlobals<CliOptions>();
  return registryRoot === undefined ? {} : { registryRoot };
}

function help(command: Command): void {
  const text = command.helpInformation();
  emit(makeResult("help", { help: text }), text);
}

function referenceText(skill: SkillDetails): string {
  return skill.references
    .map((ref) => `${ref.kind} ${ref.name}${ref.version ? `@${ref.version}` : ""}`)
    .join(", ");
}

function originText(skill: SkillDetails): string {
  if (skill.owner.kind === "repo") return `repo: ${skill.owner.source ?? "unknown"}`;
  const origin = skill.provenance?.origin;
  if (!origin || typeof origin !== "object" || Array.isArray(origin)) return "Unrecorded";
  const fields = origin as Record<string, unknown>;
  return (
    [
      fields.type,
      fields.source ??
        fields.upstream ??
        fields.imported_from ??
        fields.authored_in ??
        fields.rescued_from,
    ]
      .filter((value): value is string => typeof value === "string" && value.length > 0)
      .join(": ") || "Unrecorded"
  );
}

function skillText(skill: SkillDetails): string {
  return [
    skill.name,
    `Path: ${skill.path}`,
    skill.owner.kind === "repo"
      ? `Owner: repo ${skill.owner.source} (${skill.owner.repo}) at ${skill.owner.checkout}${skill.owner.commit ? ` @ ${skill.owner.commit.slice(0, 12)}` : ""}`
      : "Owner: catalog (all-skills/)",
    `Description: ${skill.description ?? "No description"}`,
    `References: ${referenceText(skill) || "None"}`,
    ...(skill.provenance ? [`Provenance:\n${JSON.stringify(skill.provenance, null, 2)}`] : []),
    "",
  ].join("\n");
}

const skill = program
  .command("skill")
  .description(
    "Browse, author and lint skills: wild and vendored skills in all-skills/, repo-owned hubs in their owning repositories (ADR-0002).",
  )
  .action(() => help(skill));

skill
  .command("list")
  .description(
    "List canonical names from all-skills/ and repo-owned link sources, with owner, provenance and composition references.",
  )
  .option("--query <text>", "Filter canonical names and descriptions.")
  .action(async (_local, command: Command) => {
    const { query } = command.optsWithGlobals<CliOptions>();
    const result = await listSkills({
      ...registryOptions(command),
      ...(query === undefined ? {} : { query }),
    });
    const text = result.data
      ? result.data.skills
          .map(
            (entry) =>
              `${[
                entry.name,
                entry.description ?? "",
                originText(entry),
                referenceText(entry) || "None",
              ]
                .map((field) => field.replace(/\s+/g, " "))
                .join("\t")}\n`,
          )
          .join("") || "No matching skills.\n"
      : "";
    emit(result, text);
  });

skill
  .command("show <name>")
  .description(
    "Inspect a canonical definition (catalog or repo-owned), its owner, provenance, and sets or packs that reference it.",
  )
  .action(async (name: string, _local, command: Command) => {
    const result = await showSkill(name, registryOptions(command));
    emit(result, result.data ? skillText(result.data.skill) : "");
  });

skill
  .command("create <name>")
  .description(
    "Create a new wild skill in all-skills/. A skill about a codebase belongs in that repository's hub instead.",
  )
  .option("--description <text>", "Describe when an agent should use this skill.")
  .option("--dry-run", "Validate and show the intended catalog changes.")
  .action(async (name: string, _local, command: Command) => {
    const { dryRun, description } = command.optsWithGlobals<CliOptions>();
    const result = await createSkill(name, {
      ...registryOptions(command),
      ...(dryRun === undefined ? {} : { dryRun }),
      ...(description === undefined ? {} : { description }),
    });
    emit(result, mutationText(result.data, result.ok));
  });

skill
  .command("import <path>")
  .description("Copy a local skill and its support files into a new canonical catalog name.")
  .requiredOption("--name <name>", "Name of the new canonical definition.")
  .option("--dry-run", "Validate and show the complete import plan.")
  .action(async (path: string, _local, command: Command) => {
    const { name, dryRun } = command.optsWithGlobals<CliOptions>();
    // Commander enforces --name before dispatching this action.
    const result = await importSkill(path, name ?? "", {
      ...registryOptions(command),
      ...(dryRun === undefined ? {} : { dryRun }),
    });
    emit(result, mutationText(result.data, result.ok));
  });

skill
  .command("commands [name]")
  .description("Regenerate a hub's marked command block from its usage.kdl spec.")
  .option("--path <dir>", "Use a local owning hub instead of a declared link-source name.")
  .option("--dry-run", "Preview whether the block would change without writing.")
  .action(async (name: string | undefined, _local, command: Command) => {
    const { path, dryRun } = command.optsWithGlobals<CliOptions>();
    const result = await generateHubCommands(name, {
      ...registryOptions(command),
      ...(path === undefined ? {} : { path }),
      ...(dryRun === undefined ? {} : { dryRun }),
    });
    emit(
      result,
      result.data
        ? `${result.data.skipped ? "Skipped" : result.data.changed ? "Changed" : "Unchanged"}: ${result.data.path}\n`
        : "",
    );
  });

skill
  .command("lint [name]")
  .description(
    "Lint a repo-owned hub (ADR-0002 §6) by its declared name, or any hub directory with --path.",
  )
  .option("--path <dir>", "Lint this hub directory instead of a declared name.")
  .option("--max-lines <n>", "SKILL.md line budget before W_HUB_SIZE (default 500).")
  .action(async (name: string | undefined, _local, command: Command) => {
    const { path, maxLines } = command.optsWithGlobals<CliOptions>();
    const limit = maxLines === undefined ? undefined : Number(maxLines);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      emit(
        makeResult("skill lint", null, {
          exit: ExitCode.CONFIG,
          findings: [
            {
              code: "E_USAGE",
              severity: "error",
              message: "--max-lines must be a positive integer.",
              fix: "Pass a line budget such as --max-lines 500.",
            },
          ],
        }),
      );
      return;
    }
    const result = await lintSkill(name, {
      ...registryOptions(command),
      ...(path === undefined ? {} : { path }),
      ...(limit === undefined ? {} : { maxLines: limit }),
    });
    const data = result.data;
    emit(
      result,
      data
        ? `${data.name}: ${data.path}\n  ${data.lines ?? 0} SKILL.md lines; ${data.files} Markdown files; ${data.links} relative links${data.source ? `; source ${data.source}` : ""}\n  ${result.findings.length ? `${result.findings.length} findings` : "clean"}\n`
        : "",
    );
  });

program
  .command("graph")
  .description(
    "Map the skills a context can load, read from disk now: in a project, its bound PM's view (Hermes' own resolver); elsewhere, the global roots. Shows hubs, vendored, wild and local skills, sub-skills, sets, packs and sources, what each routes to, and hub lint.",
  )
  .option(
    "--context <context>",
    "auto (default: a Hermes session's profile, else the project's bound PM, else the project manifest, else global), catalog, global, project:<dir> or profile:<name>.",
  )
  .option(
    "--focus <names...>",
    "Only these skills, hubs, sets or packs (comma-separated or repeated; * globs) and their neighbourhood.",
  )
  .option("--depth <n>", "Hops around --focus (default 1; 0 or all = unbounded).")
  .option("--no-lint", "Skip per-node hub lint (structure only).")
  .option("--lint-wild", "Also lint wild skills (default: hubs and vendored skills only).")
  .option(
    "--html <file>",
    "Also write a self-contained interactive snapshot of the graph to this file.",
  )
  .option(
    "--serve",
    "Serve the live graph: every page load reads the skill roots again (?context=&focus=&depth=).",
  )
  .option("--listen <host:port>", "Address for --serve (default 127.0.0.1:18799).")
  .option("--hermes-root <path>", "Hermes installation root for profile contexts.")
  .option("--hermes-agent <path>", "hermes-agent checkout whose resolver reads profile contexts.")
  .action(async (_local, command: Command) => {
    const { lint, lintWild, html, context, focus, depth, serve, listen, hermesRoot, hermesAgent } =
      command.optsWithGlobals<CliOptions>();
    const parsedDepth = parseDepth(depth);
    if (depth !== undefined && parsedDepth === null) {
      emit(graphUsage("--depth must be a whole number of hops (0 or all = unbounded)."));
      return;
    }
    const focusNames = parseFocus(focus);
    const options = {
      ...registryOptions(command),
      ...(lint === false ? { lint: false } : {}),
      ...(lintWild === true ? { lintWild: true } : {}),
      ...(context === undefined ? {} : { context }),
      ...(focusNames.length ? { focus: focusNames } : {}),
      ...(parsedDepth === null ? {} : { depth: parsedDepth }),
      ...(hermesRoot === undefined ? {} : { hermesRoot }),
      ...(hermesAgent === undefined ? {} : { hermesAgent }),
    };
    if (serve) {
      const address = parseListen(listen ?? "127.0.0.1:18799");
      if (!address) {
        emit(graphUsage("--listen must be host:port, e.g. 127.0.0.1:18799."));
        return;
      }
      handled = true;
      const server = await startSkillGraphServer({
        ...options,
        ...address,
        log: (line) => process.stderr.write(`${line}\n`),
      });
      process.stderr.write(`skillex graph: serving ${server.url}\n`);
      const stop = () => {
        void server.close().then(() => process.exit(0));
      };
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      await new Promise(() => {});
      return;
    }
    const result = await contextSkillGraph(options);
    const data = result.data;
    if (data && html !== undefined)
      await writeFile(
        html,
        renderSkillGraphHtml(data, new Date(), { findings: result.findings }),
        "utf8",
      );
    if (!data) {
      emit(result);
      return;
    }
    const n = data.summary.nodes;
    const h = data.summary.health;
    const ctx = data.context;
    const lines = [
      `${ctx ? `${ctx.label}${ctx.detectedFrom ? ` (from ${ctx.detectedFrom})` : ""}` : "catalog"}${data.focus ? `; focus ${data.focus.names.join(", ")} depth ${data.focus.depth || "all"}` : ""}`,
      `${n.hub} hubs, ${n.vendored} vendored, ${n.wild} wild, ${n.local} local, ${n.subskill} sub-skills; ${n.set} sets, ${n.pack} packs, ${n.source} sources`,
      `${data.edges.length} edges; health ${h.ok} ok, ${h.warning} warning, ${h.error} error`,
    ];
    if (ctx && ctx.kind !== "catalog") {
      const c = ctx.counts;
      lines.push(
        `context: ${c.loaded} loaded, ${c.shadowed} shadowed, ${c.disabled} disabled, ${c.quarantined} quarantined, ${c.broken} broken, ${c.missing} missing, ${c.ambiguous} ambiguous; ${c.unavailable} pointed at but unavailable`,
      );
    }
    for (const node of data.nodes)
      if (
        (node.kind === "hub" ||
          node.kind === "source" ||
          (node.context !== undefined && node.context.status !== "unavailable")) &&
        node.health !== "ok"
      )
        lines.push(
          `  ${node.health === "error" ? "ERROR" : "WARN "} ${node.kind} ${node.name}: ${[...new Set(node.findings.filter((f) => f.severity !== "info").map((f) => f.code))].join(", ")}`,
        );
    if (html !== undefined) lines.push(`Wrote ${html}`);
    emit(result, `${lines.join("\n")}\n`);
  });

function graphUsage(message: string): ResultEnvelope<null> {
  return makeResult("graph", null, {
    exit: ExitCode.CONFIG,
    findings: [{ code: "E_USAGE", severity: "error", message }],
  });
}

function parseListen(value: string): { host: string; port: number } | null {
  const match = /^(.*):(\d{1,5})$/.exec(value);
  if (!match) return null;
  const port = Number(match[2]);
  const host = (match[1] ?? "").replace(/^\[(.*)\]$/, "$1") || "127.0.0.1";
  return port > 0 && port < 65536 ? { host, port } : null;
}

function mutationText(
  data: {
    readonly name: string;
    readonly path: string;
    readonly dryRun: boolean;
    readonly changes: readonly { readonly action: string; readonly path: string }[];
  } | null,
  complete: boolean,
): string {
  if (!data) return "";
  const outcome = data.dryRun ? "Would create" : complete ? "Created" : "Incomplete creation of";
  const summary = `${outcome} ${data.name} at ${data.path}\n`;
  return data.dryRun
    ? summary + data.changes.map((change) => `  ${change.action}: ${change.path}\n`).join("")
    : summary;
}

registerCompositionCommands(program, { emit, help });
registerBmadCommands(program, { emit, help });
registerSelectionCommands(program, { emit });
registerAcquisitionCommands(program, { emit });
registerSyncCommand(program, { emit });
registerDiagnosticCommands(program, { emit });
registerVendorCommands(program, { emit, help });
registerSourceCommands(program, { emit, help });
registerProfileCommands(program, { emit, help });
registerMigrationCommand(program, { emit });
registerIntegrationCommands(program, { emit, help });
registerClientCommands(program, { emit, help });
registerRootCommands(program, { emit, help });
registerReceiptCommands(program, { emit, help });

// Stop each parser at its subcommand so a parent cannot consume a local flag
// such as pack create --version. Repeat shared flags at each level to retain
// their supported placement before or after the command and its arguments.
function registerSharedOptions(parent: Command): void {
  for (const command of parent.commands) {
    command
      .enablePositionalOptions()
      .option("--json", "Emit a structured result on stdout.")
      .option("--registry-root <path>", "Use this local registry checkout.")
      .version(
        VERSION,
        command.options.some((option) => option.long === "--version") ? "-V" : "-V, --version",
        "Show the installed package version.",
      );
    registerSharedOptions(command);
  }
}

registerSharedOptions(program);

function parseSharedOptions(): string[] {
  // Parse shared flags once across command levels. Besides preserving their
  // last-occurrence precedence, this prevents a missing local option value
  // (for example --query --json) from consuming an output or registry flag.
  const shared = new Command()
    .option("--json")
    .option("--registry-root <path>")
    .configureOutput({ writeOut: () => {}, writeErr: () => {} })
    .exitOverride();
  const parsed = shared.parseOptions(flags);
  const { registryRoot } = shared.opts<CliOptions>();
  if (registryRoot !== undefined) program.setOptionValue("registryRoot", registryRoot);
  return [
    ...parsed.operands,
    ...parsed.unknown,
    ...(terminator === -1 ? [] : args.slice(terminator)),
  ];
}

try {
  if (Number(process.versions.node.split(".")[0]) < 24) {
    emit(
      makeResult("cli", null, {
        exit: ExitCode.CONFIG,
        findings: [
          {
            code: "E_NODE_VERSION",
            severity: "error",
            message: `Node 24 or newer is required; running ${process.versions.node}.`,
            fix: "Run skillex with Node 24 or newer.",
          },
        ],
      }),
    );
  } else if (flags.includes("--usage-spec")) {
    process.stdout.write(usageSpec(program));
  } else {
    await program.parseAsync(parseSharedOptions(), { from: "user" });
    if (!handled) help(program);
  }
} catch (error) {
  if (error instanceof CommanderError && error.code === "commander.version") {
    emit(makeResult("version", { version: VERSION }), output);
  } else if (error instanceof CommanderError && error.code === "commander.helpDisplayed") {
    emit(makeResult("help", { help: output }), output);
  } else if (error instanceof SkillexError) {
    emit(makeResult("cli", null, { exit: error.exit, findings: error.findings }));
  } else {
    const usage = error instanceof CommanderError;
    emit(
      makeResult("cli", null, {
        exit: usage ? ExitCode.CONFIG : ExitCode.FAILURE,
        findings: [
          {
            code: usage ? "E_USAGE" : "E_RUNTIME",
            severity: "error",
            message: error instanceof Error ? error.message.replace(/^error: /, "") : String(error),
            fix: usage
              ? "Run skillex --help for available arguments."
              : "Report the failing command.",
          },
        ],
      }),
    );
  }
}
