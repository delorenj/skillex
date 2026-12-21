import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";

it("preserves explicitly named replacements while adding one canonical project skill", async (t) => {
  const base = mkdtempSync(join(tmpdir(), "skrill-76-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, "home"),
    project = join(base, "project"),
    registry = join(base, "registry"),
    state = join(base, "state");
  const write = (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  mkdirSync(home);
  mkdirSync(project);
  mkdirSync(join(registry, "sets"), { recursive: true });
  mkdirSync(join(registry, "packs"));
  for (const name of ["alpha", "beta", "gamma", "delta", "epsilon"])
    write(join(registry, "all-skills", name, "SKILL.md"), `# ${name}\n`);
  write(join(home, ".agents", "skills.json"), "{}\n");
  write(
    join(project, ".agents", "skills.json"),
    JSON.stringify({ inherit_global: false, skills: ["alpha", "beta", "delta", "epsilon"] }),
  );
  const cli = join(process.cwd(), "dist", "cli.js");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: state };
  const run = (...args) => {
    const p = spawnSync(process.execPath, [cli, ...args, "--registry-root", registry, "--json"], {
      cwd: project,
      env,
      encoding: "utf8",
    });
    assert.equal(p.stderr, "", p.stderr);
    return { status: p.status, ...JSON.parse(p.stdout) };
  };
  assert.equal(run("sync", "--scope", "project", "--project", project).exit, 0);
  const root = join(project, ".agents", "skills"),
    alpha = join(root, "alpha"),
    beta = join(root, "beta");
  const receiptPath = join(
    state,
    "skillex",
    "activations",
    "v2",
    readdirSync(join(state, "skillex", "activations", "v2"))[0],
  );
  const beforeReceipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  const aliases = Object.entries(beforeReceipt.data.links).filter(
    ([path]) => dirname(path) !== root,
  );
  const tree = (path) => {
    const s = lstatSync(path);
    return [
      s.mode,
      s.ino,
      s.mtimeMs,
      s.isSymbolicLink()
        ? readlinkSync(path)
        : s.isDirectory()
          ? readdirSync(path)
              .sort()
              .map((name) => [name, tree(join(path, name))])
          : readFileSync(path, "utf8"),
    ];
  };
  unlinkSync(alpha);
  mkdirSync(alpha);
  write(join(alpha, "SKILL.md"), "local authored bytes\n");
  for (const name of ["delta", "epsilon"]) {
    unlinkSync(join(root, name));
    mkdirSync(join(root, name));
    write(join(root, name, "SKILL.md"), `${name} local\n`);
  }
  const overrideInodes = Object.fromEntries(
    ["alpha", "delta", "epsilon"].map((name) => [name, lstatSync(join(root, name)).ino]),
  );
  const alphaIno = lstatSync(alpha).ino,
    betaIno = lstatSync(beta).ino;
  assert.equal(run("sync", "--scope", "project", "--project", project, "--dry-run").exit, 3);
  const args = [
    "preserve",
    "gamma",
    "--project",
    project,
    "--override",
    "alpha",
    "delta",
    "epsilon",
  ];
  const manifest = readFileSync(join(project, ".agents", "skills.json"), "utf8");
  mkdirSync(join(root, "gamma"));
  const refusalBefore = tree(base);
  assert.equal(run(...args, "--apply").exit, 3);
  assert.deepEqual(tree(base), refusalBefore);
  rmSync(join(root, "gamma"), { recursive: true });
  assert.equal(
    run("preserve", "gamma", "--project", project, "--override", "beta", "--apply").exit,
    3,
  );
  assert.equal(
    run("preserve", "gamma", "--project", project, "--override", "../bad", "--apply").exit,
    3,
  );
  // Hold the same scope lock across the worker's initial preflight, then replace
  // the foreign object before it can revalidate under the lock.
  const { withLock } = await import("@delorenj/skillex");
  let child,
    output = "";
  await withLock(
    "skillex:activation:v2",
    async () => {
      child = spawn(
        process.execPath,
        [cli, ...args, "--apply", "--registry-root", registry, "--json"],
        { cwd: project, env },
      );
      child.stdout.on("data", (chunk) => {
        output += chunk;
      });
      const lockDir = join(
        state,
        "skillex",
        "locks",
        createHash("sha256").update("skillex:activation:v2").digest("hex"),
      );
      let observed = false;
      for (let i = 0; i < 250; i += 1) {
        if (readdirSync(lockDir).some((name) => name.includes(`.${child.pid}.`))) {
          observed = true;
          break;
        }
        if (child.exitCode !== null) break;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      assert.equal(observed, true, "worker did not reach the locked revalidation boundary");
      renameSync(alpha, join(base, "original-alpha"));
      mkdirSync(alpha);
      write(join(alpha, "SKILL.md"), "concurrent replacement\n");
    },
    { home, stateHome: state, env: {} },
  );
  await new Promise((resolve) => child.on("close", resolve));
  assert.equal(JSON.parse(output).exit, 3, output);
  assert.equal(readFileSync(join(project, ".agents", "skills.json"), "utf8"), manifest);
  rmSync(alpha, { recursive: true });
  renameSync(join(base, "original-alpha"), alpha);
  const before = tree(base);
  const preview = run(...args);
  assert.equal(preview.exit, 0, JSON.stringify(preview));
  assert.deepEqual(tree(base), before);
  assert.equal(readFileSync(join(project, ".agents", "skills.json"), "utf8"), manifest);
  const applied = run(...args, "--apply");
  assert.equal(applied.exit, 0, JSON.stringify(applied));
  assert.deepEqual(applied.data.changes, preview.data.changes);
  assert.equal(lstatSync(alpha).ino, alphaIno);
  assert.equal(readFileSync(join(alpha, "SKILL.md"), "utf8"), "local authored bytes\n");
  assert.equal(lstatSync(beta).ino, betaIno);
  assert.equal(realpathSync(join(root, "gamma")), join(registry, "all-skills", "gamma"));
  const afterReceipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  assert.deepEqual(afterReceipt.data.links[beta], beforeReceipt.data.links[beta]);
  assert.equal(afterReceipt.data.links[alpha], undefined);
  assert.equal(afterReceipt.data.overrides[alpha].ino, String(alphaIno));
  for (const [name, inode] of Object.entries(overrideInodes)) {
    assert.equal(lstatSync(join(root, name)).ino, inode);
    assert.equal(afterReceipt.data.overrides[join(root, name)].ino, String(inode));
    assert.equal(afterReceipt.data.links[join(root, name)], undefined);
  }
  for (const [path, claim] of aliases) {
    assert.deepEqual(afterReceipt.data.links[path], claim);
    assert.equal(String(lstatSync(path).ino), claim.ino);
  }
  assert.deepEqual(
    JSON.parse(readFileSync(join(project, ".agents", "skills.json"), "utf8")).skills,
    ["alpha", "beta", "delta", "epsilon", "gamma"],
  );
  assert.equal(run("sync", "--scope", "project", "--project", project, "--dry-run").exit, 0);
  assert.deepEqual(run(...args).data.changes, []);
  // Reconstruct the durable boundary after override receipt publication and before manifest publication.
  unlinkSync(join(root, "gamma"));
  const interrupted = JSON.parse(readFileSync(receiptPath, "utf8"));
  delete interrupted.data.links[join(root, "gamma")];
  interrupted.data.preservation = {
    skill: "gamma",
    names: ["alpha", "delta", "epsilon"],
    before: JSON.parse(manifest),
    after: JSON.parse(readFileSync(join(project, ".agents", "skills.json"), "utf8")),
  };
  writeFileSync(receiptPath, JSON.stringify(interrupted));
  writeFileSync(join(project, ".agents", "skills.json"), manifest);
  assert.equal(run("sync", "--scope", "project", "--project", project, "--dry-run").exit, 3);
  const pendingBefore = tree(base);
  assert.equal(run(...args).exit, 0);
  assert.deepEqual(tree(base), pendingBefore);
  assert.equal(run(...args, "--apply").exit, 0);
  assert.equal(realpathSync(join(root, "gamma")), join(registry, "all-skills", "gamma"));
  assert.deepEqual(run(...args).data.changes, []);
});

it("refuses an unrelated sibling moved after the clean receipt is published", (t) => {
  const base = mkdtempSync(join(tmpdir(), "skrill-76-final-boundary-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, "home");
  const project = join(base, "project");
  const registry = join(base, "registry");
  const state = join(base, "state");
  const write = (path, value) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, value);
  };
  mkdirSync(home);
  mkdirSync(project);
  mkdirSync(join(registry, "sets"), { recursive: true });
  mkdirSync(join(registry, "packs"));
  for (const name of ["alpha", "beta", "gamma"])
    write(join(registry, "all-skills", name, "SKILL.md"), `# ${name}\n`);
  write(join(home, ".agents", "skills.json"), "{}\n");
  write(
    join(project, ".agents", "skills.json"),
    JSON.stringify({ inherit_global: false, skills: ["alpha", "beta"] }),
  );
  const cli = join(process.cwd(), "dist", "cli.js");
  const env = { ...process.env, HOME: home, XDG_STATE_HOME: state, PROBE_PROJECT: project };
  const preload = join(base, "inject.mjs");
  write(
    preload,
    `import fs from 'node:fs';\nimport { syncBuiltinESMExports } from 'node:module';\nconst rename = fs.promises.rename;\nfs.promises.rename = async function(a,b,...rest) { const result = await rename.call(this,a,b,...rest); if (b.includes('/activations/v2/') && b.endsWith('.json')) { const data = JSON.parse(fs.readFileSync(b)).data; const project = process.env.PROBE_PROJECT; if (data.overrides && !data.preservation && !data.pending && fs.readFileSync(project+'/.agents/skills.json','utf8').includes('gamma') && !fs.existsSync(project+'/injected')) { fs.renameSync(project+'/.agents/skills/beta', project+'/beta-moved'); fs.writeFileSync(project+'/injected', 'done'); } } return result; };\nsyncBuiltinESMExports();\n`,
  );
  const run = (args, inject = false) => {
    const child = spawnSync(
      process.execPath,
      [
        ...(inject ? ["--import", preload] : []),
        cli,
        ...args,
        "--registry-root",
        registry,
        "--json",
      ],
      { cwd: project, env, encoding: "utf8" },
    );
    assert.equal(child.stderr, "", child.stderr);
    return JSON.parse(child.stdout);
  };
  assert.equal(run(["sync", "--scope", "project", "--project", project]).exit, 0);
  const root = join(project, ".agents", "skills");
  const alpha = join(root, "alpha");
  const beta = join(root, "beta");
  const betaInode = lstatSync(beta).ino;
  unlinkSync(alpha);
  mkdirSync(alpha);
  write(join(alpha, "SKILL.md"), "foreign\n");
  const result = run(
    ["preserve", "gamma", "--project", project, "--override", "alpha", "--apply"],
    true,
  );
  assert.equal(result.exit, 4, JSON.stringify(result));
  assert.ok(result.findings.some(({ code }) => code === "E_OWNERSHIP_CHANGED"));
  assert.equal(lstatSync(join(project, "beta-moved")).ino, betaInode);
  assert.throws(() => lstatSync(beta), { code: "ENOENT" });
  assert.throws(() => lstatSync(join(root, "gamma")), { code: "ENOENT" });
  const receiptDir = join(state, "skillex", "activations", "v2");
  const receipt = JSON.parse(readFileSync(join(receiptDir, readdirSync(receiptDir)[0]), "utf8"));
  assert.equal(receipt.data.links[beta].ino, String(betaInode));
  assert.equal(receipt.data.links[join(root, "gamma")], undefined);
});
