import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("interactive artifact CLI and browser controls", { timeout: 120_000 }, () => {
  const unit = spawnSync(
    process.execPath,
    ["--test", "scripts/interactive-artifacts/assemble.test.mjs"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  assert.equal(unit.status, 0, `${unit.stdout}\n${unit.stderr}\n${unit.error ?? ""}`);
  const result = spawnSync("python3", ["scripts/interactive-artifacts/browser_test.py"], {
    cwd: root,
    encoding: "utf8",
    timeout: 110_000,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}\n${result.error ?? ""}`);
  for (const width of [390, 1440]) {
    for (const embedded of ["False", "True"]) {
      assert.match(result.stdout, new RegExp(`PASS width=${width} embedded=${embedded}`));
    }
  }
});
