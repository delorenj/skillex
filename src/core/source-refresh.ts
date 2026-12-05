import { spawn } from "node:child_process";
import { lstat, mkdir, readFile, realpath, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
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

/** Why a checkout was left alone (or, for `git-error`/`merge-failed`, why it failed). */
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
  | "head-moved"
  | "locked"
  | "index-locked"
  | "fetch-failed"
  | "git-error"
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
  /**
   * After an advance: initialized submodules whose checkout is not the commit the superproject
   * now records. The refresh never moves a submodule (`submodule.recurse=false`).
   */
  readonly submodules?: readonly SubmoduleDrift[];
}

export interface SubmoduleDrift {
  readonly path: string;
  readonly recorded: string;
  readonly checkedOut: string | null;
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
/** SIGTERM first (git removes its lock files on it); SIGKILL only if git outlives this. */
const TERM_GRACE_MS = 5_000;
/** A grandchild (an ssh ControlPersist master, a hung ssh) can hold git's pipes past its exit. */
const DRAIN_AFTER_EXIT_MS = 1_000;
const GITLINK = "160000";

/** Transport choices a caller made on purpose survive the scrub of git's environment. */
const KEEP_GIT_ENV = new Set(["GIT_SSH_COMMAND", "GIT_SSH", "GIT_SSH_VARIANT"]);

function callerEnvironment(options: SourceRefreshOptions): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...process.env, ...options.env };
  // Everything else GIT_* goes: a hook or a caller's shell can carry GIT_DIR, GIT_INDEX_FILE or
  // injected -c config that would point these commands at another repository.
  for (const key of Object.keys(merged))
    if (key.startsWith("GIT_") && !KEEP_GIT_ENV.has(key)) delete merged[key];
  return merged;
}

function gitEnvironment(options: SourceRefreshOptions, extra: Record<string, string> = {}) {
  const merged = callerEnvironment(options);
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

/**
 * Run one git command in `root`. On its bound git gets SIGTERM, which it handles by removing its
 * lock files (a SIGKILLed fetch strands refs/remotes/origin/<b>.lock and a SIGKILLed merge strands
 * index.lock in a checkout every agent shares); SIGKILL follows only after a grace period.
 */
async function git(
  root: string,
  args: readonly string[],
  options: SourceRefreshOptions,
  { timeoutMs = 20_000, env = {} }: { timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<GitRun> {
  const run = await new Promise<GitRun & { missing?: boolean }>((settle) => {
    const child = spawn("git", ["-C", root, ...args], {
      env: gitEnvironment(options, env),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let size = 0;
    let timedOut = false;
    let done = false;
    const timers: NodeJS.Timeout[] = [];
    const finish = (result: GitRun & { missing?: boolean }) => {
      if (done) return;
      done = true;
      for (const timer of timers) clearTimeout(timer);
      settle(result);
    };
    const stop = () => {
      if (child.exitCode !== null || child.signalCode !== null) return;
      child.kill("SIGTERM");
      timers.push(setTimeout(() => child.kill("SIGKILL"), TERM_GRACE_MS));
    };
    const collect = (chunk: string, into: "out" | "err") => {
      size += chunk.length;
      if (size > MAX_BUFFER) return stop();
      if (into === "out") stdout += chunk;
      else stderr += chunk;
    };
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => collect(chunk, "out"));
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => collect(chunk, "err"));
    timers.push(
      setTimeout(() => {
        timedOut = true;
        stop();
      }, timeoutMs),
    );
    child.on("exit", () => {
      timers.push(
        setTimeout(() => {
          child.stdout.destroy();
          child.stderr.destroy();
        }, DRAIN_AFTER_EXIT_MS),
      );
    });
    child.on("error", (error: NodeJS.ErrnoException) =>
      finish({
        status: 1,
        stdout,
        stderr: stderr || error.message,
        timedOut,
        missing: error.code === "ENOENT",
      }),
    );
    child.on("close", (code) => finish({ status: code ?? 1, stdout, stderr, timedOut }));
  });
  if (run.missing)
    fail(
      "E_SOURCE_GIT_UNAVAILABLE",
      "Git is unavailable for refreshing repo-owned source checkouts.",
      { path: root, fix: "Install Git." },
      ExitCode.FAILURE,
    );
  return { status: run.status, stdout: run.stdout, stderr: run.stderr, timedOut: run.timedOut };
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

interface Change {
  readonly status: string;
  readonly path: string;
  readonly srcMode: string;
  readonly dstMode: string;
  readonly dstSha: string;
}

interface Incoming {
  readonly changes: readonly Change[];
  readonly paths: readonly string[];
  readonly added: readonly string[];
  /** Paths the range deletes or type-changes: git removes them before it writes additions. */
  readonly removed: readonly string[];
}

async function incoming(
  root: string,
  from: string,
  target: string,
  options: SourceRefreshOptions,
): Promise<Incoming | null> {
  // --raw carries the modes, so a gitlink (160000) is recognizable; --ignore-submodules=none so a
  // repository's diff.ignoreSubmodules cannot hide an incoming pointer change.
  const diff = await git(
    root,
    [
      "diff",
      "--raw",
      "-z",
      "--no-abbrev",
      "--no-renames",
      "--no-ext-diff",
      "--ignore-submodules=none",
      from,
      target,
    ],
    options,
    { timeoutMs: 60_000 },
  );
  if (diff.status !== 0) return null;
  const tokens = diff.stdout.split("\0");
  const changes: Change[] = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) {
    const header = tokens[i] ?? "";
    const path = tokens[i + 1] ?? "";
    if (!header.startsWith(":") || !path) continue;
    const [srcMode = "", dstMode = "", , dstSha = "", status = ""] = header.slice(1).split(" ");
    changes.push({ status: status.slice(0, 1), path, srcMode, dstMode, dstSha });
  }
  return {
    changes,
    paths: changes.map((change) => change.path),
    added: changes.filter((change) => change.status === "A").map((change) => change.path),
    removed: changes
      .filter((change) => change.status === "D" || change.status === "T")
      .map((change) => change.path),
  };
}

/**
 * Every path another session has modified, staged, deleted or left untracked.
 *
 * A submodule is the one exception: its checkout routinely sits on another commit than the one
 * the superproject records (it was refreshed itself, or an earlier advance moved the pointer),
 * and the fast-forward runs with `submodule.recurse=false`, so it never touches the submodule's
 * tree. Only a STAGED gitlink change (index column) is work the advance could collide with.
 */
async function dirtyPaths(root: string, options: SourceRefreshOptions): Promise<string[] | null> {
  const status = await git(
    root,
    [
      "status",
      "--porcelain=v2",
      "-z",
      "--untracked-files=all",
      "--no-renames",
      "--ignore-submodules=dirty",
    ],
    options,
    { timeoutMs: 120_000 },
  );
  if (status.status !== 0) return null;
  const paths: string[] = [];
  const tokens = status.stdout.split("\0");
  for (let i = 0; i < tokens.length; i += 1) {
    const entry = tokens[i] ?? "";
    const fields = entry.split(" ");
    switch (fields[0]) {
      case "1": {
        // 1 XY sub mH mI mW hH hI path
        const [, xy = "..", sub = "N..."] = fields;
        if (sub.startsWith("S") && xy[0] === ".") break;
        paths.push(fields.slice(8).join(" "));
        break;
      }
      case "2": {
        // 2 XY sub mH mI mW hH hI Xscore path, then the original path as its own token
        paths.push(fields.slice(9).join(" "));
        const original = tokens[i + 1];
        if (original) paths.push(original);
        i += 1;
        break;
      }
      case "u":
        // u XY sub m1 m2 m3 mW h1 h2 h3 path
        paths.push(fields.slice(10).join(" "));
        break;
      case "?":
        paths.push(entry.slice(2));
        break;
      default:
        break;
    }
  }
  return paths;
}

/** Ignored files under a directory: git would have to delete them to put a file there. */
async function holdsIgnored(
  root: string,
  dir: string,
  options: SourceRefreshOptions,
): Promise<boolean> {
  const run = await git(
    root,
    [
      "--literal-pathspecs",
      "ls-files",
      "-z",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "--",
      dir,
    ],
    options,
    { timeoutMs: 60_000 },
  );
  return run.status !== 0 || run.stdout.length > 0;
}

/**
 * Incoming additions are the one case git status cannot see: an ignored file (or a file where a
 * directory is about to go) is invisible to a plain status but would be overwritten or blocked.
 * What the same range removes is not in the way: git deletes it before writing the addition
 * (a file replaced by a directory, a directory replaced by a file). Local edits to the removed
 * paths, and untracked files left among them, are caught by the dirty-path overlap.
 */
async function blockedAdditions(
  root: string,
  range: Incoming,
  options: SourceRefreshOptions,
): Promise<string[]> {
  const removed = new Set(range.removed);
  const emptiedByRange = (dir: string) => range.removed.some((path) => path.startsWith(`${dir}/`));
  const blocked: string[] = [];
  for (const path of range.added) {
    const parts = path.split("/");
    for (let depth = 1; depth <= parts.length; depth += 1) {
      const candidate = parts.slice(0, depth).join("/");
      let info: Awaited<ReturnType<typeof lstat>> | undefined;
      try {
        info = await lstat(join(root, candidate));
      } catch {
        break; // absent: nothing in the way from here down
      }
      if (depth < parts.length && info.isDirectory()) continue;
      if (removed.has(candidate)) break;
      if (
        depth === parts.length &&
        info.isDirectory() &&
        emptiedByRange(candidate) &&
        !(await holdsIgnored(root, candidate, options))
      )
        break;
      blocked.push(path);
      break;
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
  // An unattended fetch must never wait on an ssh prompt. Respect any ssh command the caller
  // (GIT_SSH_COMMAND/GIT_SSH survive the environment scrub), the machine or the repository
  // already chose; otherwise run ssh in batch mode with a connect bound.
  const caller = callerEnvironment(options);
  if (caller.GIT_SSH_COMMAND || caller.GIT_SSH) return {};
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

interface Hold {
  readonly reason: RefreshReason;
  readonly message: string;
  readonly detail?: readonly string[];
}

const short = (sha: string | null) => (sha ? sha.slice(0, 12) : "unknown");

/**
 * Read again right before the merge: everything a session can change while the fetch (up to
 * --fetch-timeout) and the status (up to 120 s) run. `git merge` acts on whatever HEAD is at that
 * moment, so a `git switch -c topic`, a `rebase` or a `bisect start` in that window would
 * otherwise be fast-forwarded.
 */
async function recheck(
  root: string,
  branch: string,
  before: string,
  options: SourceRefreshOptions,
): Promise<Hold | null> {
  const marker = await inProgress(root, options);
  if (marker)
    return {
      reason: "in-progress-op",
      message: `A git operation started here while refreshing (${marker}).`,
      detail: [marker],
    };
  const head = await git(root, ["symbolic-ref", "-q", "HEAD"], options);
  if (head.status !== 0)
    return { reason: "detached", message: "HEAD was detached while refreshing." };
  const ref = head.stdout.trim();
  if (ref !== `refs/heads/${branch}`)
    return {
      reason: "wrong-branch",
      message: `HEAD moved to ${ref.replace(/^refs\/heads\//, "")} while refreshing, not ${branch}.`,
    };
  const now = await resolveSha(root, "HEAD", options);
  if (now !== before)
    return {
      reason: "head-moved",
      message: `${branch} moved from ${short(before)} to ${short(now)} while refreshing; the next run re-checks.`,
    };
  return null;
}

/** After an advance: initialized submodules not checked out at the commit now recorded. */
async function submoduleDrift(
  root: string,
  range: Incoming,
  options: SourceRefreshOptions,
): Promise<SubmoduleDrift[]> {
  const drift: SubmoduleDrift[] = [];
  for (const change of range.changes) {
    if (change.dstMode !== GITLINK) continue;
    const dir = join(root, change.path);
    if (!(await exists(join(dir, ".git")))) continue; // not initialized here: nothing checked out
    const checkedOut = await resolveSha(dir, "HEAD", options);
    if (checkedOut !== change.dstSha)
      drift.push({ path: change.path, recorded: change.dstSha, checkedOut });
  }
  return drift;
}

/** Paths git names in a "would be overwritten" refusal (tab-indented), else its first lines. */
function refusalPaths(text: string): string[] {
  const lines = text.split("\n");
  const paths = lines.filter((line) => line.startsWith("\t")).map((line) => line.trim());
  return (paths.length ? paths : lines.map((line) => line.trim()).filter(Boolean)).slice(0, SAMPLE);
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
  const failed = (
    reason: RefreshReason,
    message: string,
    extra: Partial<RefreshRecord> = {},
  ): RefreshRecord => blank(source, root, { state: "failed", reason, message, ...extra });

  // A cheap first look, so a checkout that would be skipped anyway costs no network. Every one
  // of these is read again right before the merge (recheck).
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
  if (!before) return failed("git-error", `${branch} does not resolve to a commit.`, { branch });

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

  // Measured from the sha read above, not the name HEAD, so a HEAD that moves meanwhile cannot
  // mix two states into one verdict; recheck() refuses the merge if it did move.
  const counts = await git(
    root,
    ["rev-list", "--left-right", "--count", `${before}...${target}`],
    options,
  );
  const [aheadText, behindText] = counts.stdout.trim().split(/\s+/);
  const ahead = Number(aheadText);
  const behind = Number(behindText);
  if (counts.status !== 0 || !Number.isInteger(ahead) || !Number.isInteger(behind))
    return failed("git-error", "Could not compare HEAD with its upstream.", {
      ...base,
      detail: [firstLine(counts.stderr)].filter(Boolean),
    });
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
  const ancestor = await git(root, ["merge-base", "--is-ancestor", before, target], options);
  if (ahead > 0 || ancestor.status !== 0)
    return skip(
      "diverged",
      `${branch} has ${ahead} local commit(s) not on origin/${main} and is ${behind} behind it.`,
      measured,
    );

  const range = await incoming(root, before, target, options);
  const dirty = await dirtyPaths(root, options);
  if (!range || !dirty)
    return failed("git-error", "Could not read the incoming change set or the working tree.", {
      ...measured,
    });
  const overlap = new Set<string>();
  for (const path of range.paths)
    for (const local of dirty) if (collides(path, local)) overlap.add(path);
  for (const path of await blockedAdditions(root, range, options)) overlap.add(path);
  if (overlap.size) {
    const list = [...overlap].sort();
    return skip(
      "dirty-overlap",
      `${overlap.size} incoming path(s) are modified, staged or untracked here.`,
      { ...measured, detail: list.slice(0, SAMPLE) },
    );
  }

  const moved = await recheck(root, branch, before, options);
  if (moved)
    return skip(moved.reason, moved.message, {
      ...measured,
      ...(moved.detail ? { detail: moved.detail } : {}),
    });

  if (options.dryRun)
    return blank(source, root, {
      state: "would-advance",
      ...measured,
      message: `Would fast-forward ${behind} commit(s).`,
    });

  // --no-autostash: merge.autoStash=true in any config would otherwise stash every other
  // session's dirty file, reset it and re-apply it unstaged. --no-overwrite-ignore: an ignored
  // file that appeared since blockedAdditions looked is refused, not silently replaced.
  const merged = await git(
    root,
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "submodule.recurse=false",
      "merge",
      "--ff-only",
      "--no-autostash",
      "--no-overwrite-ignore",
      "--no-edit",
      "--quiet",
      target,
    ],
    options,
    { timeoutMs: 120_000, env: { GIT_MERGE_AUTOEDIT: "no" } },
  );
  if (merged.status !== 0) {
    const text = `${merged.stderr}\n${merged.stdout}`;
    const lines = text.trim().split("\n").slice(0, 5);
    const now = await resolveSha(root, "HEAD", options);
    if (!merged.timedOut && now === before) {
      // Refusals that left everything as it was: a lock, an overlap git saw after we looked, or
      // a HEAD that moved in the last instant. The next run re-checks.
      if (/index\.lock|Unable to create .*\.lock/.test(text))
        return skip("index-locked", "Another git process holds the index; try again shortly.", {
          ...measured,
          detail: lines,
        });
      if (/would be (overwritten|removed)|would lose untracked|not uptodate/i.test(text))
        return skip(
          "dirty-overlap",
          "git refused: incoming paths are modified, untracked or ignored here.",
          { ...measured, detail: refusalPaths(text) },
        );
      if (/Not possible to fast-forward/i.test(text))
        return skip("head-moved", "HEAD moved before the merge ran; the next run re-checks.", {
          ...measured,
          detail: lines,
        });
    }
    return failed(
      "merge-failed",
      merged.timedOut
        ? "git merge --ff-only outlived its 120 s bound; check the working tree."
        : `git merge --ff-only failed: ${firstLine(merged.stderr) || `exit ${merged.status}`}`,
      { ...measured, after: now, detail: lines },
    );
  }
  const after = await resolveSha(root, "HEAD", options);
  const still = await git(root, ["symbolic-ref", "-q", "HEAD"], options);
  if (after !== target || still.stdout.trim() !== `refs/heads/${branch}`)
    return failed(
      "merge-failed",
      `After merging, HEAD is ${still.stdout.trim() || "detached"} at ${short(after)}, not refs/heads/${branch} at ${short(target)}.`,
      { ...measured, after },
    );
  const submodules = await submoduleDrift(root, range, options);
  return blank(source, root, {
    state: "advanced",
    ...measured,
    after,
    message: `Fast-forwarded ${behind} commit(s).`,
    ...(submodules.length ? { submodules } : {}),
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
        record.reason === "head-moved" ||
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
    for (const drift of record.submodules ?? [])
      findings.push({
        code: "I_SOURCE_REFRESH_SUBMODULE_DRIFT",
        severity: "info",
        message: `${record.source}: ${drift.path} is checked out at ${short(drift.checkedOut)}, but ${short(record.after)} records ${short(drift.recorded)}. The refresh never moves a submodule; do not commit that gitlink (git add -A) unless you mean to.`,
        name: record.source,
        path: join(record.checkout ?? "", drift.path),
        detail: [drift.path],
        fix: `git -C ${record.checkout} submodule update -- ${drift.path} (only if nobody is working in it)`,
      });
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
