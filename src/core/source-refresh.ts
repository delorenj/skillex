import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { fail, SkillexError } from "./error.js";
import { lintSkill } from "./hub-lint.js";
import { type LockOptions, withLock } from "./lock.js";
import { verifyIdentity } from "./owned-sources.js";
import { type Diagnostic, ExitCode, makeResult, type ResultEnvelope } from "./result.js";
import { readVendorSources, resolveVendorCheckout } from "./vendor-sources.js";
import type { VendorOptions, VendorSource } from "./vendor-types.js";

/**
 * Keep repo-owned hub checkouts current (ADR-0002).
 *
 * A link source's working tree IS the skill definition, and `~/.agents/skills/<hub>` links into it.
 * Agents land work from git worktrees and push, so the main checkout falls behind and every agent
 * reads a stale hub. This module fast-forwards each link checkout to its upstream default branch,
 * and only when that cannot disturb anyone: it never stashes, resets, checks out, cleans, rebases
 * or creates a merge commit, and it checks for overlap with other sessions' uncommitted files
 * itself instead of relying on git to refuse.
 */

const execute = promisify(execFile);

/** Why a checkout was left alone. Every skip names exactly one. */
export type RefreshReason =
  | "missing-checkout"
  | "stale-checkout"
  | "invalid-checkout"
  | "identity-mismatch"
  | "in-progress-op"
  | "detached"
  | "no-default-branch"
  | "wrong-branch"
  | "no-upstream"
  | "upstream-missing"
  | "diverged"
  | "dirty-overlap"
  | "locked"
  | "index-locked"
  | "fetch-failed"
  | "merge-failed";

export type RefreshState = "current" | "advanced" | "would-advance" | "skipped" | "failed";

export interface RefreshLint {
  readonly errors: number;
  readonly warnings: number;
  readonly codes: readonly string[];
}

export interface RefreshRecord {
  readonly source: string;
  readonly repo: string;
  readonly skills: readonly string[];
  readonly optional: boolean;
  readonly checkoutId: string;
  readonly checkout: string | null;
  readonly state: RefreshState;
  readonly reason?: RefreshReason;
  readonly message?: string;
  readonly detail?: readonly string[];
  readonly branch: string | null;
  readonly upstream: string | null;
  readonly before: string | null;
  readonly target: string | null;
  readonly after: string | null;
  readonly ahead: number | null;
  readonly behind: number | null;
  readonly fetch: "ok" | "failed" | "skipped";
  readonly fetchError?: string;
  readonly lint?: readonly { readonly skill: string; readonly lint: RefreshLint }[];
}

export interface SourceRefreshOptions extends VendorOptions, LockOptions {
  /** Plan only: report what would advance, move nothing. */
  readonly dryRun?: boolean;
  /** Run `git fetch origin` first (default true). Off = judge the remote-tracking refs as they are. */
  readonly fetch?: boolean;
  /** Bound on one `git fetch` (default 60 s). */
  readonly fetchTimeoutMs?: number;
  /** Lint each hub after it advances (default true). Report only; never changes the outcome. */
  readonly lint?: boolean;
  /** Checkouts refreshed at once (default 3). */
  readonly concurrency?: number;
  /** Where the hook's link-source index lives; defaults to $XDG_CACHE_HOME or ~/.cache. */
  readonly cacheHome?: string;
}

export interface SourceRefreshResult {
  readonly registry: string;
  readonly dryRun: boolean;
  readonly fetched: boolean;
  readonly counts: Readonly<Record<RefreshState, number>>;
  readonly sources: readonly RefreshRecord[];
}

interface GitRun {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
}

const MAX_BUFFER = 256 * 1024 * 1024;
const SAMPLE = 20;

function gitEnvironment(options: SourceRefreshOptions, extra: Record<string, string> = {}) {
  const merged: NodeJS.ProcessEnv = { ...process.env, ...options.env };
  for (const key of Object.keys(merged)) if (key.startsWith("GIT_")) delete merged[key];
  return {
    ...merged,
    LC_ALL: "C",
    GIT_TERMINAL_PROMPT: "0",
    // Read-only commands must not refresh the index under another session's feet.
    GIT_OPTIONAL_LOCKS: "0",
    // Tells the global reference-transaction hook that this ref update is ours: no re-kick.
    SKILLEX_REFRESH_ACTIVE: "1",
    ...extra,
  };
}

async function git(
  root: string,
  args: readonly string[],
  options: SourceRefreshOptions,
  { timeoutMs = 20_000, env = {} }: { timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<GitRun> {
  try {
    const { stdout, stderr } = await execute("git", ["-C", root, ...args], {
      env: gitEnvironment(options, env),
      encoding: "utf8",
      timeout: timeoutMs,
      maxBuffer: MAX_BUFFER,
      killSignal: "SIGKILL",
    });
    return { status: 0, stdout, stderr, timedOut: false };
  } catch (error) {
    const failure = error as NodeJS.ErrnoException & {
      stdout?: string;
      stderr?: string;
      killed?: boolean;
      signal?: string;
    };
    if (failure.code === "ENOENT")
      fail(
        "E_SOURCE_GIT_UNAVAILABLE",
        "Git is unavailable for refreshing repo-owned source checkouts.",
        { path: root, fix: "Install Git." },
        ExitCode.FAILURE,
      );
    return {
      status: typeof failure.code === "number" ? failure.code : 1,
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
      timedOut: failure.killed === true || failure.signal === "SIGKILL",
    };
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch {
    return false;
  }
}

const inProgressMarkers = [
  "MERGE_HEAD",
  "CHERRY_PICK_HEAD",
  "REVERT_HEAD",
  "BISECT_LOG",
  "rebase-merge",
  "rebase-apply",
  "sequencer",
];

/** Which in-progress git operation holds this working tree, by its per-worktree marker. */
async function inProgress(root: string, options: SourceRefreshOptions): Promise<string | null> {
  const dir = await git(root, ["rev-parse", "--absolute-git-dir"], options);
  if (dir.status !== 0) return null;
  const gitDir = dir.stdout.trim();
  for (const marker of inProgressMarkers) if (await exists(join(gitDir, marker))) return marker;
  return null;
}

/** Two repository paths collide when equal or when one contains the other (file/dir swaps). */
function collides(a: string, b: string): boolean {
  const left = a.replace(/\/+$/, "");
  const right = b.replace(/\/+$/, "");
  return left === right || left.startsWith(`${right}/`) || right.startsWith(`${left}/`);
}

interface Incoming {
  readonly paths: readonly string[];
  readonly added: readonly string[];
}

async function incoming(
  root: string,
  target: string,
  options: SourceRefreshOptions,
): Promise<Incoming | null> {
  const diff = await git(
    root,
    ["diff", "--name-status", "-z", "--no-renames", "--no-ext-diff", "HEAD", target],
    options,
    { timeoutMs: 60_000 },
  );
  if (diff.status !== 0) return null;
  const tokens = diff.stdout.split("\0");
  const paths: string[] = [];
  const added: string[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const status = tokens[i] ?? "";
    const path = tokens[i + 1] ?? "";
    if (!status || !path) continue;
    paths.push(path);
    if (status.startsWith("A")) added.push(path);
  }
  return { paths, added };
}

/** Every path another session has modified, staged, deleted or left untracked. */
async function dirtyPaths(root: string, options: SourceRefreshOptions): Promise<string[] | null> {
  const status = await git(
    root,
    ["status", "--porcelain=v1", "-z", "--untracked-files=all", "--no-renames"],
    options,
    { timeoutMs: 120_000 },
  );
  if (status.status !== 0) return null;
  const paths: string[] = [];
  for (const entry of status.stdout.split("\0")) {
    if (entry.length > 3) paths.push(entry.slice(3));
  }
  return paths;
}

/**
 * Incoming additions are the one case git status cannot see: an ignored file (or a file where a
 * directory is about to go) is invisible to a plain status but would be overwritten or blocked.
 */
async function blockedAdditions(root: string, added: readonly string[]): Promise<string[]> {
  const blocked: string[] = [];
  for (const path of added) {
    const parts = path.split("/");
    for (let depth = 1; depth <= parts.length; depth += 1) {
      const candidate = parts.slice(0, depth).join("/");
      let info: Awaited<ReturnType<typeof lstat>> | undefined;
      try {
        info = await lstat(join(root, candidate));
      } catch {
        break; // absent: nothing in the way from here down
      }
      if (depth === parts.length || !info.isDirectory()) {
        blocked.push(path);
        break;
      }
    }
  }
  return blocked;
}

async function defaultBranch(root: string, options: SourceRefreshOptions): Promise<string | null> {
  const head = await git(root, ["symbolic-ref", "-q", "refs/remotes/origin/HEAD"], options);
  if (head.status === 0) {
    const ref = head.stdout.trim();
    if (ref.startsWith("refs/remotes/origin/")) return ref.slice("refs/remotes/origin/".length);
  }
  for (const candidate of ["main", "master"]) {
    const probe = await git(
      root,
      ["rev-parse", "--verify", "-q", `refs/remotes/origin/${candidate}^{commit}`],
      options,
    );
    if (probe.status === 0) return candidate;
  }
  return null;
}

async function resolveSha(root: string, ref: string, options: SourceRefreshOptions) {
  const run = await git(root, ["rev-parse", "--verify", "-q", `${ref}^{commit}`], options);
  return run.status === 0 ? run.stdout.trim() : null;
}

function firstLine(text: string): string {
  return (
    text
      .split("\n")
      .map((line) => line.trim())
      .find(Boolean) ?? ""
  );
}

async function sshWrapper(
  root: string,
  options: SourceRefreshOptions,
): Promise<Record<string, string>> {
  // An unattended fetch must never wait on an ssh prompt. Respect any ssh command the machine
  // or the repository already chose.
  if (options.env?.GIT_SSH_COMMAND ?? process.env.GIT_SSH_COMMAND) return {};
  const configured = await git(root, ["config", "--get", "core.sshCommand"], options);
  if (configured.status === 0 && configured.stdout.trim()) return {};
  return { GIT_SSH_COMMAND: "ssh -o BatchMode=yes -o ConnectTimeout=15" };
}

function blank(
  source: VendorSource,
  checkoutRoot: string | null,
  extra: Partial<RefreshRecord> & Pick<RefreshRecord, "state">,
): RefreshRecord {
  return {
    source: source.name,
    repo: source.repo,
    skills: source.skills.map((skill) => skill.name),
    optional: source.optional,
    checkoutId: source.checkout,
    checkout: checkoutRoot,
    branch: null,
    upstream: null,
    before: null,
    target: null,
    after: null,
    ahead: null,
    behind: null,
    fetch: "skipped",
    ...extra,
  };
}

async function refreshCheckout(
  source: VendorSource,
  root: string,
  options: SourceRefreshOptions,
): Promise<RefreshRecord> {
  const skip = (
    reason: RefreshReason,
    message: string,
    extra: Partial<RefreshRecord> = {},
  ): RefreshRecord => blank(source, root, { state: "skipped", reason, message, ...extra });

  const marker = await inProgress(root, options);
  if (marker)
    return skip("in-progress-op", `A git operation is in progress here (${marker}).`, {
      detail: [marker],
    });

  const head = await git(root, ["symbolic-ref", "-q", "--short", "HEAD"], options);
  if (head.status !== 0) return skip("detached", "HEAD is detached.");
  const branch = head.stdout.trim();

  const main = await defaultBranch(root, options);
  if (!main)
    return skip(
      "no-default-branch",
      "origin has no default branch here (no origin/HEAD, origin/main or origin/master).",
      { branch },
    );
  if (branch !== main)
    return skip("wrong-branch", `On ${branch}, not the default branch ${main}.`, { branch });

  const remote = await git(root, ["config", "--get", `branch.${branch}.remote`], options);
  const merge = await git(root, ["config", "--get", `branch.${branch}.merge`], options);
  if (remote.stdout.trim() !== "origin" || merge.stdout.trim() !== `refs/heads/${branch}`)
    return skip("no-upstream", `${branch} does not track origin/${branch}.`, { branch });

  const upstream = `origin/${main}`;
  const before = await resolveSha(root, "HEAD", options);

  let fetched: RefreshRecord["fetch"] = "skipped";
  let fetchError: string | undefined;
  if (options.fetch !== false) {
    const run = await git(
      root,
      [
        "fetch",
        "--quiet",
        "--no-tags",
        "--no-write-fetch-head",
        "--no-recurse-submodules",
        "origin",
      ],
      options,
      {
        timeoutMs: options.fetchTimeoutMs ?? 60_000,
        env: await sshWrapper(root, options),
      },
    );
    fetched = run.status === 0 ? "ok" : "failed";
    if (run.status !== 0)
      fetchError = run.timedOut
        ? `git fetch timed out after ${options.fetchTimeoutMs ?? 60_000} ms`
        : firstLine(run.stderr) || `git fetch exited ${run.status}`;
  }
  const base = { branch, upstream, before, fetch: fetched, ...(fetchError ? { fetchError } : {}) };

  const target = await resolveSha(root, `refs/remotes/origin/${main}`, options);
  if (!target)
    return fetched === "failed"
      ? skip("fetch-failed", `Fetch failed and origin/${main} is unknown: ${fetchError}`, base)
      : skip("upstream-missing", `origin/${main} does not exist locally.`, base);

  const counts = await git(
    root,
    ["rev-list", "--left-right", "--count", `HEAD...${target}`],
    options,
  );
  const [aheadText, behindText] = counts.stdout.trim().split(/\s+/);
  const ahead = Number(aheadText);
  const behind = Number(behindText);
  if (counts.status !== 0 || !Number.isInteger(ahead) || !Number.isInteger(behind))
    return skip("merge-failed", "Could not compare HEAD with its upstream.", base);
  const measured = { ...base, target, ahead, behind };

  if (behind === 0)
    return fetched === "failed"
      ? skip(
          "fetch-failed",
          `Fetch failed; the last known origin/${main} is already merged: ${fetchError}`,
          { ...measured, after: before },
        )
      : blank(source, root, { state: "current", ...measured, after: before });

  // Strictly behind: HEAD must be an ancestor of the upstream. Ahead commits mean diverged.
  const ancestor = await git(root, ["merge-base", "--is-ancestor", "HEAD", target], options);
  if (ahead > 0 || ancestor.status !== 0)
    return skip(
      "diverged",
      `${branch} has ${ahead} local commit(s) not on origin/${main} and is ${behind} behind it.`,
      measured,
    );

  const range = await incoming(root, target, options);
  const dirty = await dirtyPaths(root, options);
  if (!range || !dirty)
    return skip("merge-failed", "Could not read the incoming change set or the working tree.", {
      ...measured,
    });
  const overlap = new Set<string>();
  for (const path of range.paths)
    for (const local of dirty) if (collides(path, local)) overlap.add(path);
  for (const path of await blockedAdditions(root, range.added)) overlap.add(path);
  if (overlap.size) {
    const list = [...overlap].sort();
    return skip(
      "dirty-overlap",
      `${overlap.size} incoming path(s) are modified, staged or untracked here.`,
      { ...measured, detail: list.slice(0, SAMPLE) },
    );
  }

  if (options.dryRun)
    return blank(source, root, {
      state: "would-advance",
      ...measured,
      message: `Would fast-forward ${behind} commit(s).`,
    });

  const merged = await git(
    root,
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "submodule.recurse=false",
      "merge",
      "--ff-only",
      "--no-edit",
      "--quiet",
      target,
    ],
    options,
    { timeoutMs: 120_000, env: { GIT_MERGE_AUTOEDIT: "no" } },
  );
  if (merged.status !== 0) {
    const text = `${merged.stderr}\n${merged.stdout}`;
    if (/index\.lock|Unable to create .*\.lock/.test(text))
      return skip("index-locked", "Another git process holds the index; try again shortly.", {
        ...measured,
      });
    return skip("merge-failed", firstLine(merged.stderr) || "git merge --ff-only refused.", {
      ...measured,
      detail: text.trim().split("\n").slice(0, 5),
    });
  }
  const after = await resolveSha(root, "HEAD", options);
  if (after !== target)
    return blank(source, root, {
      state: "failed",
      reason: "merge-failed",
      message: `After merging, HEAD is ${after ?? "unknown"}, not ${target}.`,
      ...measured,
      after,
    });
  return blank(source, root, {
    state: "advanced",
    ...measured,
    after,
    message: `Fast-forwarded ${behind} commit(s).`,
  });
}

async function lintHub(
  source: VendorSource,
  options: SourceRefreshOptions,
): Promise<NonNullable<RefreshRecord["lint"]>> {
  const results: { skill: string; lint: RefreshLint }[] = [];
  for (const skill of source.skills) {
    try {
      const result = await lintSkill(skill.name, options);
      const codes = [...new Set(result.findings.map((finding) => finding.code))];
      results.push({
        skill: skill.name,
        lint: {
          errors: result.findings.filter((f) => f.severity === "error").length,
          warnings: result.findings.filter((f) => f.severity === "warning").length,
          codes,
        },
      });
    } catch {
      results.push({
        skill: skill.name,
        lint: { errors: 1, warnings: 0, codes: ["E_LINT_FAILED"] },
      });
    }
  }
  return results;
}

async function refreshSource(
  source: VendorSource,
  options: SourceRefreshOptions,
): Promise<{ record: RefreshRecord; gitCommonDir: string | null; defaultBranch: string | null }> {
  const checkout = await resolveVendorCheckout(source, options);
  const root = checkout.root;
  const none = { gitCommonDir: null, defaultBranch: null };
  if (!root)
    return {
      ...none,
      record: blank(source, null, {
        state: "skipped",
        reason: "missing-checkout",
        message: `No local checkout of ${source.repo} (checkout ID ${source.checkout}).`,
        detail: checkout.searched,
      }),
    };
  try {
    await verifyIdentity(source, root, options.env ?? process.env);
  } catch (error) {
    if (!(error instanceof SkillexError)) throw error;
    const code = error.findings[0]?.code;
    const reason: RefreshReason =
      code === "E_SOURCE_CHECKOUT_STALE"
        ? "stale-checkout"
        : code === "E_SOURCE_IDENTITY_MISMATCH"
          ? "identity-mismatch"
          : "invalid-checkout";
    if (code === "E_SOURCE_GIT_UNAVAILABLE") throw error;
    return {
      ...none,
      record: blank(source, root, {
        state: "skipped",
        reason,
        message: error.findings[0]?.message ?? "Checkout identity could not be verified.",
      }),
    };
  }
  const common = await git(
    root,
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    options,
  );
  const gitCommonDir =
    common.status === 0 ? await realpath(common.stdout.trim()).catch(() => null) : null;
  const branch = await defaultBranch(root, options);

  let record: RefreshRecord;
  try {
    record = await withLock(
      `source-refresh:${root}`,
      () => refreshCheckout(source, root, options),
      { ...options, timeoutMs: options.timeoutMs ?? 5_000 },
    );
  } catch (error) {
    if (!(error instanceof SkillexError) || error.findings[0]?.code !== "E_LOCK_BUSY") throw error;
    record = blank(source, root, {
      state: "skipped",
      reason: "locked",
      message: "Another refresh of this checkout is running.",
    });
  }
  if (record.state === "advanced" && options.lint !== false)
    record = { ...record, lint: await lintHub(source, options) };
  return { record, gitCommonDir, defaultBranch: branch };
}

function cacheHome(options: SourceRefreshOptions): string {
  const env = { ...process.env, ...options.env };
  const home = resolve(options.home ?? homedir());
  return resolve(options.cacheHome ?? env.XDG_CACHE_HOME ?? join(home, ".cache"));
}

/** Where the reference-transaction hook looks up link-source checkouts without starting node. */
export function linkSourceIndexPath(options: SourceRefreshOptions = {}): string {
  return join(cacheHome(options), "skillex", "link-sources.tsv");
}

/** One line per link checkout: `<git common dir>\t<source name>\t<default branch or ->`. */
async function writeIndex(
  entries: readonly { dir: string; name: string; branch: string | null }[],
  options: SourceRefreshOptions,
): Promise<void> {
  const path = linkSourceIndexPath(options);
  const lines = [...new Set(entries.map((e) => `${e.dir}\t${e.name}\t${e.branch ?? "-"}`))].sort();
  const text = `# skillex link-source index: <git common dir> <source> <default branch>\n# Written by "skillex source refresh". The global reference-transaction hook reads it.\n${lines.join("\n")}${lines.length ? "\n" : ""}`;
  try {
    if ((await readFile(path, "utf8")) === text) return;
  } catch {
    // absent: write it
  }
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  await writeFile(temporary, text);
  await rename(temporary, path);
}

function select(
  sources: readonly VendorSource[],
  requested: readonly string[],
  manifestPath: string,
): readonly VendorSource[] {
  const links = sources.filter((source) => source.mode === "link");
  if (!requested.length) return links;
  const chosen: VendorSource[] = [];
  for (const name of new Set(requested)) {
    const byName = sources.find((source) => source.name === name);
    const bySkill = links.find((source) => source.skills.some((skill) => skill.name === name));
    const match = byName ?? bySkill;
    if (!match)
      fail("E_SOURCE_UNKNOWN", `No source or hub named ${name} is declared.`, {
        path: manifestPath,
        name,
        detail: links.map((source) => source.name),
        fix: "Name a link-mode source or one of its hubs (see: skillex vendor list).",
      });
    if (match.mode !== "link")
      fail("E_SOURCE_NOT_LINKED", `Source ${match.name} is vendored, not repo-owned.`, {
        path: manifestPath,
        name,
        fix: "Only link-mode sources have a working tree to refresh; vendored sources use skillex vendor sync.",
      });
    if (!chosen.includes(match)) chosen.push(match);
  }
  return chosen;
}

async function pool<T, R>(items: readonly T[], size: number, work: (item: T) => Promise<R>) {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(size, items.length)) }, async () => {
    for (;;) {
      const index = next++;
      if (index >= items.length) return;
      results[index] = await work(items[index] as T);
    }
  });
  await Promise.all(workers);
  return results;
}

function diagnostics(records: readonly RefreshRecord[]): Diagnostic[] {
  const findings: Diagnostic[] = [];
  for (const record of records) {
    if (record.state === "skipped" || record.state === "failed") {
      const quiet =
        record.reason === "locked" ||
        (record.reason === "missing-checkout" && record.optional) ||
        record.reason === "wrong-branch";
      const severity = record.state === "failed" ? "error" : quiet ? "info" : "warning";
      const code =
        `${severity === "error" ? "E" : severity === "warning" ? "W" : "I"}_SOURCE_REFRESH_${(record.reason ?? "failed").toUpperCase().replace(/-/g, "_")}` as Diagnostic["code"];
      findings.push({
        code,
        severity,
        message: `${record.source}: ${record.message ?? record.reason}`,
        name: record.source,
        ...(record.checkout ? { path: record.checkout } : {}),
        ...(record.detail?.length ? { detail: record.detail } : {}),
      });
    }
    for (const entry of record.lint ?? [])
      if (entry.lint.errors || entry.lint.warnings)
        findings.push({
          code: "W_SOURCE_REFRESH_LINT",
          severity: "warning",
          message: `${entry.skill} advanced to ${record.after?.slice(0, 12)} and lints with ${entry.lint.errors} error(s), ${entry.lint.warnings} warning(s).`,
          name: entry.skill,
          detail: entry.lint.codes,
          fix: `Run skillex skill lint ${entry.skill}.`,
        });
  }
  return findings;
}

/**
 * `skillex source refresh [name...]`: fetch each link checkout and fast-forward it when, and only
 * when, doing so is safe. Skips for safety are reported and exit 0; a failed fetch is the one
 * transient (75); anything unexpected is a failure (1).
 */
export async function refreshSources(
  names: readonly string[] = [],
  options: SourceRefreshOptions = {},
): Promise<ResultEnvelope<SourceRefreshResult | null>> {
  try {
    const manifest = await readVendorSources(options);
    const chosen = select(manifest.sources, names, manifest.path);
    const done = await pool(chosen, options.concurrency ?? 3, (source) =>
      refreshSource(source, options),
    );
    const records = done.map((entry) => entry.record);
    if (!options.dryRun && !names.length)
      await writeIndex(
        done.flatMap((entry) =>
          entry.gitCommonDir && entry.record.checkout
            ? [{ dir: entry.gitCommonDir, name: entry.record.source, branch: entry.defaultBranch }]
            : [],
        ),
        options,
      ).catch(() => undefined);
    const counts: Record<RefreshState, number> = {
      current: 0,
      advanced: 0,
      "would-advance": 0,
      skipped: 0,
      failed: 0,
    };
    for (const record of records) counts[record.state] += 1;
    const transient = records.some((record) => record.fetch === "failed");
    const exit = counts.failed
      ? ExitCode.FAILURE
      : transient
        ? ExitCode.TEMPFAIL
        : ExitCode.SUCCESS;
    const findings = diagnostics(records);
    if (exit !== ExitCode.SUCCESS && !findings.some((finding) => finding.severity === "error")) {
      for (const record of records.filter((r) => r.fetch === "failed"))
        findings.push({
          code: "W_SOURCE_REFRESH_FETCH_FAILED",
          severity: "warning",
          message: `${record.source}: git fetch origin failed: ${record.fetchError ?? "unknown"}`,
          name: record.source,
          fix: "Transient; the next scheduled refresh retries.",
        });
    }
    return makeResult(
      "source refresh",
      {
        registry: manifest.registry.root,
        dryRun: options.dryRun === true,
        fetched: options.fetch !== false,
        counts,
        sources: records,
      },
      { exit, findings },
    );
  } catch (error) {
    if (error instanceof SkillexError)
      return makeResult("source refresh", null, { exit: error.exit, findings: error.findings });
    return makeResult("source refresh", null, {
      exit: ExitCode.FAILURE,
      findings: [
        {
          code: "E_SOURCE_REFRESH",
          severity: "error",
          message: error instanceof Error ? error.message : String(error),
        },
      ],
    });
  }
}
