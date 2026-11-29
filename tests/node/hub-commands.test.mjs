import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { generateHubCommands, lintSkill } from "@delorenj/skillex";

const cli = new URL("../../dist/cli.js", import.meta.url);
const markers =
  "before\n<!-- skillex:commands:start -->\nold\n<!-- skillex:commands:end -->\nafter\n";
const spec =
  'name "toy"\nabout "Toy CLI"\nflag "--debug" help="Debug."\ncmd "run" {\n  help "Run task."\n  flag "--force" help="Force run."\n}\n';
function fixture(t) {
  const root = mkdtempSync(join(process.env.TMPDIR, "skillex-commands-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const hub = join(root, "skills", "toy");
  mkdirSync(hub, { recursive: true });
  const skill = join(hub, "SKILL.md");
  const usage = join(hub, "usage.kdl");
  writeFileSync(skill, `---\nname: toy\ndescription: Toy hub\n---\n${markers}`);
  writeFileSync(usage, spec);
  return { hub, root, skill, usage };
}
const codes = (result) => result.findings.map((finding) => finding.code);
function run(args) {
  const processResult = spawnSync(process.execPath, [cli.pathname, ...args, "--json"], {
    encoding: "utf8",
  });
  return { status: processResult.status, data: JSON.parse(processResult.stdout) };
}

it("parses real usage KDL, preserves outside bytes, and regenerates byte-identically", async (t) => {
  const f = fixture(t);
  const dry = await generateHubCommands(undefined, { path: f.hub, dryRun: true });
  assert.equal(dry.data.changed, true);
  assert.match(readFileSync(f.skill, "utf8"), /\nold\n/);
  const first = run(["skill", "commands", "--path", f.hub]);
  assert.equal(first.status, 0, JSON.stringify(first.data));
  assert.equal(first.data.data.changed, true);
  const bytes = readFileSync(f.skill, "utf8");
  assert.ok(bytes.startsWith("---\nname: toy\ndescription: Toy hub\n---\nbefore\n"));
  assert.ok(bytes.endsWith("\nafter\n"));
  assert.match(bytes, /`toy run`.*`--force`/);
  assert.match(bytes, /`--debug`/);
  assert.equal(run(["skill", "commands", "--path", f.hub]).data.data.changed, false);
  assert.equal(readFileSync(f.skill, "utf8"), bytes);
  assert.deepEqual(codes(await lintSkill(undefined, { path: f.hub })), []);
});

it("command and flag changes warn with exit 6, regeneration clears only drift", async (t) => {
  const f = fixture(t);
  await generateHubCommands(undefined, { path: f.hub });
  writeFileSync(
    f.usage,
    spec.replace('cmd "run"', 'cmd "launch"').replace('"--force"', '"--hard"'),
  );
  const stale = run(["skill", "lint", "--path", f.hub]);
  assert.equal(stale.status, 6, JSON.stringify(stale.data));
  assert.ok(codes(stale.data).includes("W_HUB_COMMANDS_DRIFT"));
  writeFileSync(f.skill, `${readFileSync(f.skill, "utf8")}\n[missing](references/absent.md)\n`);
  const broken = run(["skill", "lint", "--path", f.hub]);
  assert.equal(broken.status, 3);
  assert.ok(codes(broken.data).includes("W_HUB_COMMANDS_DRIFT"));
  assert.ok(codes(broken.data).includes("E_HUB_REFERENCE_MISSING"));
  await generateHubCommands(undefined, { path: f.hub });
  const after = run(["skill", "lint", "--path", f.hub]);
  assert.equal(after.status, 3);
  assert.ok(!codes(after.data).includes("W_HUB_COMMANDS_DRIFT"));
  assert.ok(codes(after.data).includes("E_HUB_REFERENCE_MISSING"));
});

it("missing and invalid specs skip or refuse without changing the hub", async (t) => {
  const f = fixture(t);
  rmSync(f.usage);
  const original = readFileSync(f.skill, "utf8");
  const missing = run(["skill", "commands", "--path", f.hub]);
  assert.equal(missing.status, 0);
  assert.equal(missing.data.data.skipped, true);
  assert.ok(codes(missing.data).includes("I_HUB_COMMANDS_SPEC_MISSING"));
  writeFileSync(f.usage, 'name "toy"\ncmd "broken" {\n');
  const invalid = run(["skill", "commands", "--path", f.hub]);
  assert.equal(invalid.status, 3);
  assert.ok(codes(invalid.data).includes("E_HUB_COMMANDS_SPEC_INVALID"));
  assert.equal(readFileSync(f.skill, "utf8"), original);
});

it("Skillex's committed usage spec matches its registered CLI and generated hub block", async () => {
  const hub = new URL("../../skills/skillex-skill-registry/", import.meta.url).pathname;
  const live = spawnSync(process.execPath, [cli.pathname, "--usage-spec"], { encoding: "utf8" });
  assert.equal(live.status, 0, live.stderr);
  assert.equal(readFileSync(join(hub, "usage.kdl"), "utf8"), live.stdout);
  const preview = await generateHubCommands(undefined, { path: hub, dryRun: true });
  assert.equal(preview.exit, 0, JSON.stringify(preview.findings));
  assert.equal(preview.data.changed, false);
});

it("named generation resolves a declared owning checkout without writing registry files", async (t) => {
  const f = fixture(t);
  const repo = join(f.root, "owner");
  const checkoutHub = join(repo, "skills", "toy");
  mkdirSync(checkoutHub, { recursive: true });
  writeFileSync(join(checkoutHub, "SKILL.md"), readFileSync(f.skill));
  writeFileSync(join(checkoutHub, "usage.kdl"), spec);
  const git = (...args) => {
    const result = spawnSync("git", ["-C", repo, ...args], {
      encoding: "utf8",
      env: { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" },
    });
    assert.equal(result.status, 0, result.stderr);
  };
  git("init", "-q", "-b", "main");
  git("remote", "add", "origin", "git@github.com:example/toy.git");
  const registry = join(f.root, "catalog");
  mkdirSync(join(registry, "all-skills"), { recursive: true });
  const manifest = join(registry, "all-skills", "sources.toml");
  writeFileSync(
    manifest,
    'version = 1\n[[source]]\nname = "toy"\nrepo = "git@github.com:example/toy.git"\ncheckout = "toy"\nmode = "link"\nskills = ["toy"]\n',
  );
  const options = {
    registryRoot: registry,
    home: f.root,
    cwd: f.root,
    env: {},
    checkouts: { toy: repo },
  };
  const originalManifest = readFileSync(manifest, "utf8");
  const result = await generateHubCommands("toy", options);
  assert.equal(result.exit, 0, JSON.stringify(result.findings));
  assert.match(readFileSync(join(checkoutHub, "SKILL.md"), "utf8"), /`toy run`/);
  assert.equal((await lintSkill("toy", options)).exit, 0);
  assert.equal(readFileSync(manifest, "utf8"), originalManifest);
});

it("reserved markers in parsed command names refuse before mutation and do not poison lint", async (t) => {
  for (const marker of ["<!-- skillex:commands:start -->", "<!-- skillex:commands:end -->"]) {
    for (const injected of [`cmd "${marker}" { help "Run." }`, `flag "--${marker}" help="Flag."`]) {
      const f = fixture(t);
      writeFileSync(f.usage, `name "toy"\nabout "Toy CLI"\n${injected}\n`);
      const original = readFileSync(f.skill, "utf8");
      const result = await generateHubCommands(undefined, { path: f.hub });
      assert.equal(result.exit, 3, JSON.stringify(result.findings));
      assert.ok(codes(result).includes("E_HUB_COMMANDS_SPEC_INVALID"));
      assert.equal(readFileSync(f.skill, "utf8"), original);
      assert.ok(
        codes(await lintSkill(undefined, { path: f.hub })).includes("E_HUB_COMMANDS_SPEC_INVALID"),
      );
    }
  }
});

it("Markdown link text and backticks in command and flag usages stay inert", async (t) => {
  const f = fixture(t);
  writeFileSync(
    f.usage,
    'name "toy"\nabout "Toy CLI"\ncmd "run`[escape](../../other)" {\n  help "Run."\n  flag "--bad`[escape](../../other)" help="Bad flag."\n}\n',
  );
  const result = await generateHubCommands(undefined, { path: f.hub });
  assert.equal(result.exit, 0, JSON.stringify(result.findings));
  const bytes = readFileSync(f.skill, "utf8");
  assert.match(bytes, /`` toy run`\[escape\]\(\.\.\/\.\.\/other\) ``/);
  const report = await lintSkill(undefined, { path: f.hub });
  assert.equal(report.exit, 0, JSON.stringify(report.findings));
  assert.equal(report.data.links, 0);
  assert.equal((await generateHubCommands(undefined, { path: f.hub })).data.changed, false);
  assert.equal(readFileSync(f.skill, "utf8"), bytes);
});

it("--path rejects symlink hubs and ancestor aliases without modifying target", async (t) => {
  const f = fixture(t);
  const alias = join(f.root, "alias");
  symlinkSync(f.hub, alias, "dir");
  const parentAlias = join(f.root, "alias-skills");
  symlinkSync(join(f.root, "skills"), parentAlias, "dir");
  const original = readFileSync(f.skill, "utf8");
  for (const path of [alias, join(parentAlias, "toy")]) {
    const result = await generateHubCommands(undefined, { path });
    assert.equal(result.exit, 3, JSON.stringify(result.findings));
    assert.ok(codes(result).includes("E_HUB_COMMANDS_IO"));
    assert.equal(readFileSync(f.skill, "utf8"), original);
  }
});

it("missing, duplicate and reversed markers refuse without any write", async (t) => {
  const f = fixture(t);
  for (const text of [
    "# no markers\n",
    markers.replace("<!-- skillex:commands:end -->", ""),
    `${markers}<!-- skillex:commands:start -->\n`,
    markers
      .replace("<!-- skillex:commands:start -->", "<!-- skillex:commands:end -->")
      .replace("<!-- skillex:commands:end -->\nafter", "<!-- skillex:commands:start -->\nafter"),
  ]) {
    writeFileSync(f.skill, `---\nname: toy\ndescription: Toy hub\n---\n${text}`);
    const before = readFileSync(f.skill, "utf8");
    const attempt = run(["skill", "commands", "--path", f.hub]);
    assert.equal(attempt.status, 3, JSON.stringify(attempt.data));
    assert.ok(codes(attempt.data).includes("E_HUB_COMMANDS_MARKERS"));
    assert.equal(readFileSync(f.skill, "utf8"), before);
  }
});
