import type { Command } from "commander";
import {
  ExitCode,
  makeResult,
  type ResultEnvelope,
  refreshSources,
  SkillexError,
  type SourceRefreshOptions,
  type SourceRefreshResult,
} from "../index.js";

interface Output {
  emit(result: ResultEnvelope<unknown>, text?: string): void;
  help(command: Command): void;
}

interface Options {
  registryRoot?: string;
  dryRun?: boolean;
  fetch?: boolean;
  lint?: boolean;
  lockTimeout?: string;
  fetchTimeout?: string;
}

function seconds(value: string | undefined, flag: string): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0)
    throw new SkillexError(ExitCode.CONFIG, [
      {
        code: "E_USAGE",
        severity: "error",
        message: `${flag} must be a nonnegative number of seconds.`,
        fix: `Pass ${flag} 30.`,
      },
    ]);
  return parsed * 1000;
}

function refreshText(data: SourceRefreshResult): string {
  const lines = data.sources.map((record) => {
    const move =
      record.state === "advanced" || record.state === "would-advance"
        ? `${record.before?.slice(0, 9)}..${record.target?.slice(0, 9)}`
        : "";
    const why = record.state === "skipped" ? ` (${record.reason})` : "";
    return `${record.source}\t${record.state}${why}\t${move}`.trimEnd();
  });
  const { counts } = data;
  return [
    ...lines,
    `${data.dryRun ? "Planned" : "Refreshed"}: ${counts.advanced + counts["would-advance"]} advanced, ${counts.current} current, ${counts.skipped} skipped, ${counts.failed} failed${data.fetched ? "" : " (no fetch)"}`,
    "",
  ].join("\n");
}

export function registerSourceCommands(program: Command, output: Output): void {
  const source = program
    .command("source")
    .description(
      "Operate on declared skill sources: keep repo-owned (link-mode) checkouts current.",
    )
    .action(() => output.help(source));

  source
    .command("refresh [name...]")
    .description(
      "Fetch each repo-owned hub checkout and fast-forward it to its upstream default branch, only when that cannot disturb uncommitted work. Names are sources or hubs; none means every link source.",
    )
    .option("--dry-run", "Report what would advance without moving any branch.")
    .option("--no-fetch", "Judge the remote-tracking refs as they are; do not run git fetch.")
    .option("--no-lint", "Skip the hub lint after a checkout advances.")
    .option("--fetch-timeout <seconds>", "Bound one git fetch (default 60).")
    .option(
      "--lock-timeout <seconds>",
      "How long to wait for another refresh of the same checkout (default 5).",
    )
    .action(async (names: string[], _local, command: Command) => {
      const options = command.optsWithGlobals<Options>();
      try {
        const fetchTimeoutMs = seconds(options.fetchTimeout, "--fetch-timeout");
        const timeoutMs = seconds(options.lockTimeout, "--lock-timeout");
        const result = await refreshSources(names, {
          ...(options.registryRoot === undefined ? {} : { registryRoot: options.registryRoot }),
          ...(options.dryRun === undefined ? {} : { dryRun: options.dryRun }),
          fetch: options.fetch !== false,
          lint: options.lint !== false,
          ...(fetchTimeoutMs === undefined ? {} : { fetchTimeoutMs }),
          ...(timeoutMs === undefined ? {} : { timeoutMs }),
        } satisfies SourceRefreshOptions);
        output.emit(result, result.data ? refreshText(result.data) : "");
      } catch (error) {
        if (!(error instanceof SkillexError)) throw error;
        output.emit(
          makeResult("source refresh", null, { exit: error.exit, findings: error.findings }),
        );
      }
    });
}
