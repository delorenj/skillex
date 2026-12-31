import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const root = resolve(import.meta.dirname, "../..");
const cli = join(root, "dist/cli.js");
const retired = ["web-artifacts-builder", "html-artifact-delivery"];
const members = [
  "anthropic-brand-guidelines",
  "docx",
  "import-memory",
  "mcp-builder",
  "morning",
  "orca-cli",
  "orchestration",
  "pdf",
  "pptx",
  "skill-evaluation",
  "slack-gif-creator",
  "theme-factory",
  "xlsx",
];

test("retired publishing routes cannot be discovered or selected in the candidate registry", (t) => {
  const temp = mkdtempSync(join(process.env.TMPDIR, "skrill85-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const project = join(temp, "project");
  mkdirSync(join(project, ".agents"), { recursive: true });
  writeFileSync(join(project, ".agents/skills.json"), '{"skills":[]}\n');
  const env = {
    ...process.env,
    HOME: temp,
    XDG_CONFIG_HOME: join(temp, "config"),
    XDG_STATE_HOME: join(temp, "state"),
  };
  function run(args) {
    const result = spawnSync(process.execPath, [cli, ...args, "--registry-root", root, "--json"], {
      encoding: "utf8",
      env,
      cwd: temp,
    });
    assert.equal(result.stderr, "");
    const data = JSON.parse(result.stdout);
    assert.equal(data.exit, result.status);
    return data;
  }
  const list = run(["skill", "list"]);
  // Existing all-skills/tests directory is reported as E_SKILL_MISSING by this CLI.
  assert.ok(
    list.exit === 0 ||
      (list.exit === 4 &&
        list.findings.every((f) => f.name === "tests" && f.code === "E_SKILL_MISSING")),
  );
  const names = list.data.skills.map((s) => s.name);
  assert.ok(names.includes("artifacts"));
  for (const name of retired) {
    assert.ok(!names.includes(name));
    assert.equal(run(["skill", "show", name]).exit, 3);
    assert.equal(run(["enable", "skill", name, "--project", project, "--dry-run"]).exit, 3);
  }
  assert.equal(run(["skill", "show", "artifacts"]).exit, 0);
  assert.equal(run(["enable", "skill", "artifacts", "--project", project, "--dry-run"]).exit, 0);
  assert.equal(readFileSync(join(project, ".agents/skills.json"), "utf8"), '{"skills":[]}\n');
  const pack = run(["pack", "verify", "holocene-extras@1.0.0"]);
  assert.equal(pack.exit, 0);
  assert.deepEqual(pack.data.pack.skills.map((s) => s.name).sort(), members.toSorted());
  for (const dir of [
    "packs/holocene-extras/1.0.0/skills",
    "sets/global",
    "sets/holocene-pilot-capture",
    "sets/min-global-91a161",
  ]) {
    for (const name of readdirSync(join(root, dir))) {
      assert.ok(!retired.includes(name));
      const path = join(root, dir, name);
      try {
        assert.ok(!retired.some((r) => readlinkSync(path).includes(r)));
      } catch (error) {
        if (error.code !== "EINVAL") throw error;
      }
    }
  }
  const sourceNames = JSON.parse(
    readFileSync(join(root, "all-skills/tests/description-index/first-party.json")),
  ).names;
  for (const name of retired) assert.ok(!sourceNames.includes(name));
  assert.ok(sourceNames.includes("artifacts"));
  // The old artifact service remains the positive publishing route, without editing it.
  assert.match(readFileSync(join(root, "all-skills/artifacts/SKILL.md"), "utf8"), /publish\.py/);
});
