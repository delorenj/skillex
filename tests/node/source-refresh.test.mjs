import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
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

  /** Land a commit on origin/main from the pusher clone (removals first, then writes). */
  function land(files, message = "land", remove = []) {
    git(pusher, "pull", "-q", "--ff-only", "origin", "main");
    for (const path of remove) rmSync(join(pusher, path), { recursive: true, force: true });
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

// ── submodules: a gitlink whose checkout differs from the recorded commit is not dirty work ──

/** A submodule at `path`, added upstream and initialized in the checkout (HeyMa/components/vinyl). */
function addSubmodule(f, path = "components/vinyl") {
  const remote = join(f.root, "vinyl.git");
  git(f.root, "init", "-q", "--bare", "-b", "main", remote);
  const seed = join(f.root, "vinyl-seed");
  git(f.root, "clone", "-q", remote, seed);
  write(join(seed, "README.md"), "vinyl v1\n");
  git(seed, "add", "--all");
  git(seed, "commit", "-qm", "vinyl seed");
  git(seed, "push", "-q", "origin", "HEAD:main");
  git(f.pusher, "pull", "-q", "--ff-only", "origin", "main");
  git(f.pusher, "-c", "protocol.file.allow=always", "submodule", "add", "-q", remote, path);
  git(f.pusher, "commit", "-qm", "add the vinyl submodule");
  git(f.pusher, "push", "-q", "origin", "HEAD:main");
  git(f.checkout, "pull", "-q", "--ff-only");
  git(f.checkout, "-c", "protocol.file.allow=always", "submodule", "update", "-q", "--init");
  const inner = join(f.checkout, path);
  /** A new vinyl commit, then the superproject pointer bump that records it, both pushed. */
  function bump(text) {
    write(join(seed, "README.md"), text);
    git(seed, "commit", "-qam", `vinyl ${text.trim()}`);
    git(seed, "push", "-q", "origin", "HEAD:main");
    const sub = git(seed, "rev-parse", "HEAD");
    const pusherInner = join(f.pusher, path);
    git(pusherInner, "fetch", "-q", "origin");
    git(pusherInner, "checkout", "-q", sub);
    git(f.pusher, "add", path);
    git(f.pusher, "commit", "-qm", `bump vinyl to ${text.trim()}`);
    git(f.pusher, "push", "-q", "origin", "HEAD:main");
    return { sub, superproject: git(f.pusher, "rev-parse", "HEAD") };
  }
  return { path, inner, bump };
}

test("a gitlink bump advances, leaves the submodule where it was and reports it; the next bump advances too", async (t) => {
  const f = fixture(t);
  const s = addSubmodule(f);
  const pinned = git(s.inner, "rev-parse", "HEAD");
  const first = s.bump("v2\n");
  const one = await f.refresh();
  const entry = record(one);
  assert.equal(entry.state, "advanced", JSON.stringify(entry, null, 2));
  assert.equal(f.head(), first.superproject);
  assert.equal(git(s.inner, "rev-parse", "HEAD"), pinned, "the refresh never moves a submodule");
  assert.deepEqual(entry.submodules, [{ path: s.path, recorded: first.sub, checkedOut: pinned }]);
  assert.equal(one.exit, 0);
  assert.ok(one.findings.some((item) => item.code === "I_SOURCE_REFRESH_SUBMODULE_DRIFT"));
  // The checkout now reads " M components/vinyl": that alone must not stall the next bump.
  assert.equal(git(f.checkout, "diff", "--name-only"), s.path, "the gitlink reads as modified");
  assert.equal(git(f.checkout, "diff", "--cached", "--name-only"), "", "but nothing is staged");
  const second = s.bump("v3\n");
  const two = record(await f.refresh());
  assert.equal(two.state, "advanced", JSON.stringify(two, null, 2));
  assert.equal(f.head(), second.superproject);
});

test("a submodule checkout refreshed ahead on its own does not stall the superproject", async (t) => {
  const f = fixture(t);
  const s = addSubmodule(f);
  const next = s.bump("v2\n");
  // vinyl is its own link source: its checkout (HeyMa's submodule) advanced before HeyMa did.
  git(s.inner, "fetch", "-q", "origin");
  git(s.inner, "checkout", "-q", next.sub);
  const entry = record(await f.refresh());
  assert.equal(entry.state, "advanced", JSON.stringify(entry, null, 2));
  assert.equal(f.head(), next.superproject);
  assert.equal(entry.submodules, undefined, "the submodule already sits on the recorded commit");
  assert.equal(git(f.checkout, "status", "--porcelain"), "");
});

test("a staged gitlink change blocks an incoming pointer bump", async (t) => {
  const f = fixture(t);
  const s = addSubmodule(f);
  git(s.inner, "commit", "--allow-empty", "-qm", "local vinyl work");
  git(f.checkout, "add", s.path);
  const before = f.head();
  s.bump("v2\n");
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.deepEqual(entry.detail, [s.path]);
  assert.equal(f.head(), before);
  assert.match(git(f.checkout, "status", "--porcelain"), /^M {2}components\/vinyl$/);
});

// ── never a stash, whatever the config says ─────────────────────────────────────────────────

test("merge.autoStash=true never stashes: another session's staged change stays staged", async (t) => {
  const f = fixture(t);
  git(f.checkout, "config", "merge.autoStash", "true");
  write(join(f.checkout, "skills/heyma/references/a.md"), "# staged by another session\n");
  git(f.checkout, "add", "skills/heyma/references/a.md");
  const landed = f.land({ "notes.txt": "incoming\n" });
  const entry = record(await f.refresh());
  assert.equal(entry.state, "advanced", JSON.stringify(entry, null, 2));
  assert.equal(f.head(), landed);
  assert.equal(git(f.checkout, "status", "--porcelain"), "M  skills/heyma/references/a.md");
  assert.equal(git(f.checkout, "stash", "list"), "");
  assert.equal(existsSync(join(f.checkout, ".git", "MERGE_AUTOSTASH")), false);
});

// ── the state a session can change during the fetch is read again before the merge ──────────

for (const [name, action, reason] of [
  ["a branch switch", "switch -q -c topic", "wrong-branch"],
  ["a detach", "switch -q --detach", "detached"],
]) {
  test(`${name} during the fetch is caught before the merge (${reason})`, async (t) => {
    const f = fixture(t);
    const before = f.head();
    f.land({ "notes.txt": "incoming\n" });
    // upload-pack runs inside the fetch: the moment a session acts in the checkout.
    const script = join(f.root, "act-then-upload-pack.sh");
    write(
      script,
      `#!/bin/sh\ngit -C '${f.checkout}' -c core.hooksPath=/dev/null ${action} >/dev/null 2>&1\nexec git upload-pack "$@"\n`,
    );
    chmodSync(script, 0o755);
    git(f.checkout, "config", "remote.origin.uploadpack", script);
    const entry = assertSkipped(await f.refresh(), reason);
    assert.equal(entry.fetch, "ok");
    assert.equal(f.head(), before, "nothing was fast-forwarded");
    assert.equal(git(f.checkout, "rev-parse", "refs/heads/main"), before);
  });
}

// ── what the range removes is not in the way of what it adds ────────────────────────────────

test("a file replaced by a directory upstream advances a clean checkout", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "notes.txt/inner.md": "# now a directory\n" }, "file to dir", [
    "notes.txt",
  ]);
  const entry = record(await f.refresh());
  assert.equal(entry.state, "advanced", JSON.stringify(entry, null, 2));
  assert.equal(f.head(), landed);
  assert.equal(readFileSync(join(f.checkout, "notes.txt/inner.md"), "utf8"), "# now a directory\n");
});

test("a directory replaced by a file upstream advances a clean checkout", async (t) => {
  const f = fixture(t);
  const landed = f.land({ "skills/heyma/references": "now a file\n" }, "dir to file", [
    "skills/heyma/references",
  ]);
  const entry = record(await f.refresh());
  assert.equal(entry.state, "advanced", JSON.stringify(entry, null, 2));
  assert.equal(f.head(), landed);
  assert.equal(readFileSync(join(f.checkout, "skills/heyma/references"), "utf8"), "now a file\n");
});

test("an ignored file in a directory that upstream replaces with a file blocks the advance", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, ".git", "info", "exclude"), "*.log\n");
  write(join(f.checkout, "skills/heyma/references/debug.log"), "local log\n");
  const before = f.head();
  f.land({ "skills/heyma/references": "now a file\n" }, "dir to file", ["skills/heyma/references"]);
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.ok(entry.detail.includes("skills/heyma/references"), JSON.stringify(entry.detail));
  assert.equal(f.head(), before);
  assert.equal(
    readFileSync(join(f.checkout, "skills/heyma/references/debug.log"), "utf8"),
    "local log\n",
  );
});

// ── renames are a delete plus an add, on both sides ─────────────────────────────────────────

test("a staged rename of a path the range changes blocks the advance", async (t) => {
  const f = fixture(t);
  git(f.checkout, "mv", "notes.txt", "moved.txt");
  const before = f.head();
  f.land({ "notes.txt": "incoming\n" });
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.deepEqual(entry.detail, ["notes.txt"]);
  assert.equal(f.head(), before);
});

test("an incoming rename onto a local untracked file blocks; a local move onto an incoming add blocks", async (t) => {
  const f = fixture(t);
  write(join(f.checkout, "renamed.txt"), "my own renamed.txt\n");
  git(f.pusher, "pull", "-q", "--ff-only", "origin", "main");
  git(f.pusher, "mv", "notes.txt", "renamed.txt");
  git(f.pusher, "commit", "-qm", "rename notes");
  git(f.pusher, "push", "-q", "origin", "HEAD:main");
  const entry = assertSkipped(await f.refresh(), "dirty-overlap");
  assert.deepEqual(entry.detail, ["renamed.txt"]);
  assert.equal(readFileSync(join(f.checkout, "renamed.txt"), "utf8"), "my own renamed.txt\n");

  const g = fixture(t);
  renameSync(join(g.checkout, "notes.txt"), join(g.checkout, "new.md"));
  g.land({ "new.md": "# upstream new\n" });
  const moved = assertSkipped(await g.refresh(), "dirty-overlap");
  assert.deepEqual(moved.detail, ["new.md"]);
  assert.equal(readFileSync(join(g.checkout, "new.md"), "utf8"), "notes\n");
});

// ── the caller's ssh choice survives the environment scrub ──────────────────────────────────

for (const variable of ["GIT_SSH_COMMAND", "GIT_SSH"]) {
  test(`a caller's ${variable} is used for the fetch, not dropped`, async (t) => {
    const f = fixture(t);
    git(f.checkout, "config", "--unset", `url.${f.remote}.insteadOf`);
    const seen = join(f.root, "ssh-args.log");
    const ssh = join(f.root, "fake-ssh.sh");
    write(ssh, `#!/bin/sh\necho "$@" >> '${seen}'\nexit 1\n`);
    chmodSync(ssh, 0o755);
    const result = await f.refresh([], { env: { [variable]: ssh } });
    assert.equal(result.exit, 75, JSON.stringify(result.findings));
    assert.match(readFileSync(seen, "utf8"), /github\.com/);
  });
}

// ── merge refusals: transient ones are skips, anything else fails the run ───────────────────

test("a held index.lock is index-locked, and the next run advances", async (t) => {
  const f = fixture(t);
  const before = f.head();
  const landed = f.land({ "notes.txt": "incoming\n" });
  const lock = join(f.checkout, ".git", "index.lock");
  write(lock, "");
  assertSkipped(await f.refresh(), "index-locked");
  assert.equal(f.head(), before);
  rmSync(lock);
  assert.equal(record(await f.refresh()).state, "advanced");
  assert.equal(f.head(), landed);
});

test("a merge that fails partway is a failure (exit 1), not a skip", async (t) => {
  if (process.getuid?.() === 0) return t.skip("root ignores directory permissions");
  const f = fixture(t);
  const before = f.head();
  f.land({ "skills/heyma/references/b.md": "# b\n" });
  const dir = join(f.checkout, "skills/heyma/references");
  chmodSync(dir, 0o555);
  let result;
  try {
    result = await f.refresh();
  } finally {
    chmodSync(dir, 0o755);
  }
  const entry = record(result);
  assert.equal(entry.state, "failed", JSON.stringify(entry, null, 2));
  assert.equal(entry.reason, "merge-failed");
  assert.equal(result.exit, 1);
  assert.equal(f.head(), before);
  assert.ok(result.findings.some((item) => item.code === "E_SOURCE_REFRESH_MERGE_FAILED"));
});
