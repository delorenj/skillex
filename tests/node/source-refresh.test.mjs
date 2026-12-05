import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { refreshSources, withLock } from "@delorenj/skillex";

const REPO = "git@github.com:delorenj/HeyMa.git";
const cli = new URL("../../dist/cli.js", import.meta.url).pathname;

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_TERMINAL_PROMPT: "0",
  GIT_AUTHOR_NAME: "Refresh fixture",
  GIT_AUTHOR_EMAIL: "refresh@example.test",
  GIT_COMMITTER_NAME: "Refresh fixture",
  GIT_COMMITTER_EMAIL: "refresh@example.test",
};
for (const key of Object.keys(GIT_ENV)) {
  if (/^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(key)) delete GIT_ENV[key];
}

function git(cwd, ...args) {
  const result = spawnSync("git", ["-C", cwd, "-c", "core.hooksPath=/dev/null", ...args], {
    encoding: "utf8",
    env: GIT_ENV,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout.trim();
}

function write(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
}

const hubBody = (extra = "") =>
  `---\nname: heyma\ndescription: The HeyMa hub fixture\n---\n# heyma\n${extra}`;

/**
 * remote.git <- seed (the first commit) ; checkout (the link source's main checkout, origin url is
 * the declared SSH url rewritten onto remote.git) ; pusher (another clone that lands work).
 */
function fixture(t, { sourceOptional = true } = {}) {
  const root = realpathSync(mkdtempSync(join(process.env.TMPDIR, "skillex-refresh-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, "remote.git");
  git(root, "init", "-q", "--bare", "-b", "main", remote);
  const seed = join(root, "seed");
  git(root, "clone", "-q", remote, seed);
  write(join(seed, "skills", "heyma", "SKILL.md"), hubBody());
  write(join(seed, "skills", "heyma", "references", "a.md"), "# a\n");
  write(join(seed, "notes.txt"), "notes\n");
  write(join(seed, ".gitignore"), "generated/\n");
  git(seed, "add", "--all");
  git(seed, "commit", "-qm", "seed");
  git(seed, "push", "-q", "origin", "HEAD:main");

  const checkout = join(root, "checkouts", "HeyMa");
  git(root, "clone", "-q", remote, checkout);
  git(checkout, "remote", "set-url", "origin", REPO);
  git(checkout, "config", `url.${remote}.insteadOf`, REPO);

  const pusher = join(root, "pusher");
  git(root, "clone", "-q", remote, pusher);

  const registry = join(root, "registry");
  write(
    join(registry, "all-skills", "sources.toml"),
    `version = 1\n\n[[source]]\nname = "heyma"\nrepo = "${REPO}"\ncheckout = "HeyMa"\nmode = "link"\n${sourceOptional ? "optional = true\n" : ""}skills = ["heyma"]\n`,
  );
  mkdirSync(join(registry, "sets"), { recursive: true });
  mkdirSync(join(registry, "packs"), { recursive: true });
  const home = join(root, "home");
  mkdirSync(home, { recursive: true });

  const options = {
    home,
    cwd: root,
    registryRoot: registry,
    stateHome: join(root, "state"),
    cacheHome: join(root, "cache"),
    env: {},
    timeoutMs: 5_000,
    fetchTimeoutMs: 20_000,
    checkouts: { HeyMa: checkout },
    lint: false,
  };

  /** Land a commit on origin/main from the pusher clone. */
  function land(files, message = "land") {
    git(pusher, "pull", "-q", "--ff-only", "origin", "main");
    for (const [path, text] of Object.entries(files)) write(join(pusher, path), text);
    git(pusher, "add", "--all");
    git(pusher, "commit", "-qm", message);
    git(pusher, "push", "-q", "origin", "HEAD:main");
    return git(pusher, "rev-parse", "HEAD");
  }
  const head = () => git(checkout, "rev-parse", "HEAD");
  const refresh = (names = [], extra = {}) => refreshSources(names, { ...options, ...extra });
  return { root, remote, checkout, pusher, registry, options, land, head, refresh, home };
}

function record(result, name = "heyma") {
  assert.ok(result.data, JSON.stringify(result.findings, null, 2));
  const found = result.data.sources.find((entry) => entry.source === name);
  assert.ok(found, `no record for ${name}`);
  return found;
}

function assertSkipped(result, reason) {
  const entry = record(result);
  assert.equal(entry.state, "skipped", JSON.stringify(entry, null, 2));
  assert.equal(entry.reason, reason, JSON.stringify(entry, null, 2));
  assert.equal(result.exit, 0, "a skip for safety is reported, never an error");
  assert.ok(
    result.findings.some((item) =>
      item.code.endsWith(`SOURCE_REFRESH_${reason.toUpperCase().replace(/-/g, "_")}`),
    ),
    JSON.stringify(result.findings),
  );
  return entry;
}

test("fast-forwards a checkout that is strictly behind, once, with no merge commit or stash", async (t) => {
  const f = fixture(t);
  const before = f.head();
  const landed = f.land({ "skills/heyma/references/a.md": "# a, newer\n" });
  const result = await f.refresh();
  assert.equal(result.exit, 0, JSON.stringify(result.findings));
  const entry = record(result);
  assert.equal(entry.state, "advanced");
  assert.equal(entry.before, before);
  assert.equal(entry.after, landed);
  assert.equal(entry.fetch, "ok");
  assert.equal(f.head(), landed);
  assert.equal(
    readFileSync(join(f.checkout, "skills/heyma/references/a.md"), "utf8"),
    "# a, newer\n",
  );
  assert.equal(git(f.checkout, "rev-list", "--merges", "--count", "HEAD"), "0");
  assert.equal(git(f.checkout, "stash", "list"), "");
  assert.equal(git(f.checkout, "symbolic-ref", "--short", "HEAD"), "main");

  const again = await f.refresh();
  assert.equal(record(again).state, "current", "a second run is a no-op");
  assert.equal(f.head(), landed);
});

test("reports the hub lint after advancing and never lets it change the outcome", async (t) => {
  const f = fixture(t);
  f.land({ "skills/heyma/references/a.md": "# a\n[gone](missing.md)\n" });
  const result = await f.refresh([], { lint: true });
  const entry = record(result);
  assert.equal(entry.state, "advanced");
  assert.equal(entry.lint[0].skill, "heyma");
  assert.ok(entry.lint[0].lint.errors > 0, "the broken link is reported");
  assert.equal(result.exit, 0);
  assert.ok(result.findings.some((item) => item.code === "W_SOURCE_REFRESH_LINT"));
});

test("--no-fetch judges the refs as they are; fetching advances", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt": "newer\n" });
  const local = await f.refresh([], { fetch: false });
  assert.equal(record(local).state, "current");
  assert.equal(record(local).fetch, "skipped");
  const fetched = await f.refresh();
  assert.equal(record(fetched).state, "advanced");
  assert.equal(f.head(), landed);
  // A ref another process already moved (a worktree push, a hand fetch) advances without a fetch.
  const next = f.land({ "notes.txt": "newest\n" });
  git(f.checkout, "fetch", "-q", "origin");
  const hooked = await f.refresh([], { fetch: false });
  assert.equal(record(hooked).state, "advanced");
  assert.equal(f.head(), next);
});

test("--dry-run plans without moving anything", async (t) => {
  const f = fixture(t);
  const before = f.head();
  const landed = f.land({ "notes.txt": "newer\n" });
  const result = await f.refresh([], { dryRun: true });
  const entry = record(result);
  assert.equal(entry.state, "would-advance");
  assert.equal(entry.target, landed);
  assert.equal(f.head(), before);
  assert.equal(result.data.dryRun, true);
});

test("a diverged checkout is left alone", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "local.txt"), "mine\n");
  git(f.checkout, "add", "local.txt");
  git(f.checkout, "commit", "-qm", "local only");
  const mine = f.head();
  f.land({ "notes.txt": "theirs\n" });
  const entry = assertSkipped(await f.refresh(), "diverged");
  assert.equal(entry.ahead, 1);
  assert.equal(entry.behind, 1);
  assert.equal(f.head(), mine);
});

test("unpushed local commits with nothing incoming are current, not skipped", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "local.txt"), "mine\n");
  git(f.checkout, "add", "local.txt");
  git(f.checkout, "commit", "-qm", "local only");
  const entry = record(await f.refresh());
  assert.equal(entry.state, "current");
  assert.equal(entry.ahead, 1);
});

test("a modified file that the incoming range touches blocks the advance", async (t) => {
  const f = fixture(t);
  const before = f.head();
  write(join(f.checkout, "notes.txt"), "someone else is editing\n");
  f.land({ "notes.txt": "incoming\n" });
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.deepEqual(entry.detail, ["notes.txt"]);
  assert.equal(f.head(), before);
  assert.equal(readFileSync(join(f.checkout, "notes.txt"), "utf8"), "someone else is editing\n");
});

test("a staged change that the incoming range touches blocks the advance", async (t) => {
  const f = fixture(t);
  const before = f.head();
  write(join(f.checkout, "notes.txt"), "staged edit\n");
  git(f.checkout, "add", "notes.txt");
  f.land({ "notes.txt": "incoming\n" });
  assertSkipped(await f.refresh(), "dirty-overlap");
  assert.equal(f.head(), before);
  assert.equal(git(f.checkout, "diff", "--cached", "--name-only"), "notes.txt");
});

test("a deleted file that the incoming range touches blocks the advance", async (t) => {
  const f = fixture(t);
  rmSync(join(f.checkout, "notes.txt"));
  f.land({ "notes.txt": "incoming\n" });
  assertSkipped(await f.refresh(), "dirty-overlap");
  assert.equal(existsSync(join(f.checkout, "notes.txt")), false);
});

test("uncommitted work elsewhere in the tree does not block, and survives", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "skills/heyma/references/a.md"), "# a, edited by another session\n");
  write(join(f.checkout, "scratch/untracked.txt"), "wip\n");
  const landed = f.land({ "notes.txt": "incoming\n" });
  const entry = record(await f.refresh());
  assert.equal(entry.state, "advanced");
  assert.equal(f.head(), landed);
  assert.equal(
    readFileSync(join(f.checkout, "skills/heyma/references/a.md"), "utf8"),
    "# a, edited by another session\n",
  );
  assert.equal(readFileSync(join(f.checkout, "scratch/untracked.txt"), "utf8"), "wip\n");
  assert.equal(git(f.checkout, "stash", "list"), "");
});

test("an untracked file where the incoming range adds a path blocks the advance", async (t) => {
  const f = fixture(t);
  const before = f.head();
  write(join(f.checkout, "skills/heyma/references/new.md"), "my draft\n");
  f.land({ "skills/heyma/references/new.md": "# upstream new\n" });
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.deepEqual(entry.detail, ["skills/heyma/references/new.md"]);
  assert.equal(f.head(), before);
  assert.equal(
    readFileSync(join(f.checkout, "skills/heyma/references/new.md"), "utf8"),
    "my draft\n",
  );
});

test("an ignored file where the incoming range adds a path blocks the advance", async (t) => {
  const f = fixture(t);
  const before = f.head();
  write(join(f.checkout, "generated", "out.txt"), "build output\n");
  // The incoming commit force-adds a file inside the ignored directory.
  git(f.pusher, "pull", "-q", "--ff-only", "origin", "main");
  write(join(f.pusher, "generated", "out.txt"), "tracked now\n");
  git(f.pusher, "add", "-f", "generated/out.txt");
  git(f.pusher, "commit", "-qm", "track generated/out.txt");
  git(f.pusher, "push", "-q", "origin", "HEAD:main");
  assertSkipped(await f.refresh(), "dirty-overlap");
  assert.equal(f.head(), before);
  assert.equal(readFileSync(join(f.checkout, "generated/out.txt"), "utf8"), "build output\n");
});

test("a local file where the incoming range needs a directory blocks the advance", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "docs"), "a file named docs\n");
  f.land({ "docs/readme.md": "# docs\n" });
  assertSkipped(await f.refresh(), "dirty-overlap");
  assert.equal(readFileSync(join(f.checkout, "docs"), "utf8"), "a file named docs\n");
});

test("a checkout on another branch is left alone", async (t) => {
  const f = fixture(t);
  git(f.checkout, "switch", "-q", "-c", "feature");
  const before = f.head();
  f.land({ "notes.txt": "incoming\n" });
  const entry = assertSkipped(await f.refresh(), "wrong-branch");
  assert.equal(entry.branch, "feature");
  assert.equal(f.head(), before);
});

test("a detached HEAD is left alone", async (t) => {
  const f = fixture(t);
  git(f.checkout, "switch", "-q", "--detach");
  const before = f.head();
  f.land({ "notes.txt": "incoming\n" });
  assertSkipped(await f.refresh(), "detached");
  assert.equal(f.head(), before);
});

test("a rebase in progress is left alone", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "notes.txt"), "local edit\n");
  git(f.checkout, "commit", "-qam", "local edit of notes");
  f.land({ "notes.txt": "upstream edit\n" });
  git(f.checkout, "fetch", "-q", "origin");
  const rebase = spawnSync("git", ["-C", f.checkout, "rebase", "origin/main"], {
    encoding: "utf8",
    env: GIT_ENV,
  });
  assert.notEqual(rebase.status, 0, "the fixture rebase must stop on a conflict");
  assert.ok(existsSync(join(f.checkout, ".git", "rebase-merge")));
  const entry = assertSkipped(await f.refresh(), "in-progress-op");
  assert.deepEqual(entry.detail, ["rebase-merge"]);
});

test("a merge in progress is left alone, and a stale REBASE_HEAD alone is not an operation", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, ".git", "MERGE_HEAD"), `${f.head()}\n`);
  assertSkipped(await f.refresh(), "in-progress-op");
  rmSync(join(f.checkout, ".git", "MERGE_HEAD"));
  write(join(f.checkout, ".git", "REBASE_HEAD"), `${f.head()}\n`);
  const landed = f.land({ "notes.txt": "incoming\n" });
  assert.equal(record(await f.refresh()).state, "advanced");
  assert.equal(f.head(), landed);
});

test("a checkout that does not track origin/<default> is left alone", async (t) => {
  const f = fixture(t);
  git(f.checkout, "branch", "--unset-upstream");
  f.land({ "notes.txt": "incoming\n" });
  assertSkipped(await f.refresh(), "no-upstream");
});

test("a failed fetch is transient (75) and never claims the checkout is current", async (t) => {
  const f = fixture(t);
  git(f.checkout, "config", `url.${join(f.root, "nowhere.git")}.insteadOf`, REPO);
  git(f.checkout, "config", "--unset", `url.${f.remote}.insteadOf`);
  const result = await f.refresh();
  assert.equal(result.exit, 75, JSON.stringify(result.findings));
  assert.equal(result.ok, false);
  const entry = record(result);
  assert.equal(entry.state, "skipped");
  assert.equal(entry.reason, "fetch-failed");
  assert.equal(entry.fetch, "failed");
  assert.ok(entry.fetchError);
  assert.ok(
    result.findings.some(
      (item) =>
        item.code === "W_SOURCE_REFRESH_FETCH_FAILED" ||
        item.code === "W_SOURCE_REFRESH_FETCH_FAILED",
    ),
  );
});

test("a failed fetch still advances to a ref that is already local, and still exits 75", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt": "incoming\n" });
  git(f.checkout, "fetch", "-q", "origin");
  git(f.checkout, "config", `url.${join(f.root, "nowhere.git")}.insteadOf`, REPO);
  git(f.checkout, "config", "--unset", `url.${f.remote}.insteadOf`);
  const result = await f.refresh();
  assert.equal(result.exit, 75);
  assert.equal(record(result).state, "advanced");
  assert.equal(f.head(), landed);
});

test("a fetch that outlives its bound is a transient failure, not a hang", async (t) => {
  const f = fixture(t);
  // An ssh command that never answers stands in for a black-holed network.
  const hang = join(f.root, "hang.sh");
  write(hang, "#!/bin/sh\nexec sleep 30\n");
  spawnSync("chmod", ["+x", hang]);
  git(f.checkout, "config", "--unset", `url.${f.remote}.insteadOf`);
  git(f.checkout, "config", "core.sshCommand", hang);
  const started = Date.now();
  const result = await f.refresh([], { fetchTimeoutMs: 400 });
  assert.ok(Date.now() - started < 10_000);
  assert.equal(result.exit, 75);
  assert.match(record(result).fetchError, /timed out/);
});

test("a checkout locked by another refresh is skipped, and runs once it is released", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt": "incoming\n" });
  const root = realpathSync(f.checkout);
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  let acquired;
  const ready = new Promise((resolve) => {
    acquired = resolve;
  });
  const holder = withLock(
    `source-refresh:${root}`,
    async () => {
      acquired();
      await held;
    },
    { stateHome: f.options.stateHome, timeoutMs: 5_000 },
  );
  await ready;
  const blocked = await f.refresh([], { timeoutMs: 150 });
  assertSkipped(blocked, "locked");
  assert.notEqual(f.head(), landed);
  release();
  await holder;
  assert.equal(record(await f.refresh()).state, "advanced");
  assert.equal(f.head(), landed);
});

test("two concurrent refreshes serialize: one advances, the other finds it current", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt": "incoming\n" });
  const [a, b] = await Promise.all([f.refresh(), f.refresh()]);
  const states = [record(a).state, record(b).state].sort();
  assert.deepEqual(states, ["advanced", "current"]);
  assert.equal(f.head(), landed);
});

test("a source with no local checkout is skipped with its reason", async (t) => {
  const f = fixture(t);
  const result = await f.refresh([], { checkouts: {}, env: { HOME: f.home } });
  const entry = record(result);
  assert.equal(entry.state, "skipped");
  assert.equal(entry.reason, "missing-checkout");
  assert.equal(entry.checkout, null);
  assert.equal(result.exit, 0);
});

test("a checkout of the wrong repository is refused, not borrowed", async (t) => {
  const f = fixture(t);
  git(f.checkout, "remote", "set-url", "origin", "git@github.com:delorenj/Other.git");
  assertSkipped(await f.refresh(), "identity-mismatch");
});

test("a checkout marked stale is refused", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "STALE-CHECKOUT.md"), "retired\n");
  assertSkipped(await f.refresh(), "stale-checkout");
});

test("a clone with no origin/HEAD falls back to origin/main", async (t) => {
  const f = fixture(t);
  git(f.checkout, "remote", "set-head", "origin", "-d");
  const landed = f.land({ "notes.txt": "incoming\n" });
  assert.equal(record(await f.refresh()).state, "advanced");
  assert.equal(f.head(), landed);
});

test("names select a source or one of its hubs; unknown and vendored names are refused", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt": "incoming\n" });
  const byHub = await f.refresh(["heyma"]);
  assert.equal(record(byHub).state, "advanced");
  assert.equal(f.head(), landed);
  const unknown = await f.refresh(["nope"]);
  assert.equal(unknown.exit, 2);
  assert.ok(unknown.findings.some((item) => item.code === "E_SOURCE_UNKNOWN"));
  write(
    join(f.registry, "all-skills", "sources.toml"),
    `version = 1\n\n[[source]]\nname = "pinned"\nrepo = "git@github.com:delorenj/pinned.git"\nversion = "main"\ncheckout = "pinned"\n`,
  );
  const vendored = await f.refresh(["pinned"], { checkouts: {} });
  assert.equal(vendored.exit, 2);
  assert.ok(vendored.findings.some((item) => item.code === "E_SOURCE_NOT_LINKED"));
});

test("a full real run writes the link-source index the git hook reads; a dry run or a named run does not", async (t) => {
  const f = fixture(t);
  const index = join(f.options.cacheHome, "skillex", "link-sources.tsv");
  await f.refresh([], { dryRun: true });
  assert.equal(existsSync(index), false);
  await f.refresh(["heyma"]);
  assert.equal(existsSync(index), false);
  await f.refresh();
  const common = realpathSync(join(f.checkout, ".git"));
  const lines = readFileSync(index, "utf8")
    .split("\n")
    .filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(lines, [`${common}\theyma\tmain`]);
});

test("the CLI exits 75 on a transient fetch failure and emits the schema-2 envelope", async (t) => {
  const f = fixture(t);
  git(f.checkout, "config", `url.${join(f.root, "nowhere.git")}.insteadOf`, REPO);
  git(f.checkout, "config", "--unset", `url.${f.remote}.insteadOf`);
  const run = (...args) =>
    spawnSync(process.execPath, [cli, "--registry-root", f.registry, ...args], {
      encoding: "utf8",
      cwd: f.root,
      env: {
        ...process.env,
        HOME: f.home,
        XDG_STATE_HOME: f.options.stateHome,
        XDG_CACHE_HOME: f.options.cacheHome,
        SKILLEX_SOURCE_HEYMA: f.checkout,
      },
    });
  const failed = run("source", "refresh", "--json", "--no-lint");
  assert.equal(failed.status, 75, failed.stderr);
  const envelope = JSON.parse(failed.stdout);
  assert.equal(envelope.schema, 2);
  assert.equal(envelope.command, "source refresh");
  assert.equal(envelope.exit, 75);
  assert.equal(envelope.data.sources[0].reason, "fetch-failed");

  const offline = run("source", "refresh", "--json", "--no-fetch", "--dry-run");
  assert.equal(offline.status, 0, offline.stderr);
  assert.equal(JSON.parse(offline.stdout).data.sources[0].state, "current");
  const text = run("source", "refresh", "--no-fetch");
  assert.equal(text.status, 0);
  assert.match(text.stdout, /heyma\tcurrent/);
});
