import { realpath } from "node:fs/promises";
import { homedir } from "node:os";
import { join, parse, resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { entry, matches, recordIdentity, refuse, validateData } from "./activation-ownership.js";
import { readActivationReceipt, writeActivationReceipt } from "./activation-state.js";
import type { ActivationData, EntryIdentity } from "./activation-types.js";
import { aliasPaths } from "./aliases.js";
import { SkillexError } from "./error.js";
import { withLock } from "./lock.js";
import { isSkillName, parseManifest } from "./manifest.js";
import { preflightPreservation, reconcileUnlocked } from "./reconciliation.js";
import type { SyncOptions } from "./reconciliation-types.js";
import { ExitCode, makeResult } from "./result.js";
import { readSelectionManifest, writeSelectionManifest } from "./selection-manifest.js";

export interface PreserveOptions extends SyncOptions {
  readonly project: string;
  readonly names: readonly string[];
  readonly apply?: boolean;
}

export async function preserveProject(skill: string, options: PreserveOptions) {
  const command = "preserve";
  let started = false;
  try {
    if (
      !isSkillName(skill) ||
      !options.names.length ||
      options.names.some((name) => !isSkillName(name) || name === skill) ||
      new Set(options.names).size !== options.names.length
    )
      refuse(
        options.project,
        "Supply one canonical skill and distinct override names, excluding the added skill.",
      );
    const project = await realpath(resolve(options.project));
    if (process.platform !== "linux")
      refuse(project, "This bounded transaction requires Linux no-clobber symlink publication.");
    const home = await realpath(options.home ?? homedir());
    if (project === home || project === parse(project).root)
      refuse(project, "Preservation requires a distinct project.");
    const root = join(project, ".agents", "skills");
    const opts = { ...options, scope: "project" as const, project, home };
    const receiptOptions = {
      ...opts,
      forbiddenRoots: [project, ...(options.registryRoot ? [resolve(options.registryRoot)] : [])],
    };
    async function prepare() {
      const manifest = await readSelectionManifest(project);
      if (!manifest.raw || !manifest.manifest || manifest.manifest.set)
        refuse(manifest.path, "An existing composed project manifest is required.");
      const snap = await readActivationReceipt<ActivationData>(project, receiptOptions);
      if (!snap.document) refuse(snap.path, "A project activation receipt is required.");
      const data = validateData(
        snap.document.data,
        root,
        aliasPaths(project, "project"),
        snap.path,
      );
      if (data.pending)
        refuse(snap.path, "An activation journal is pending; recover ordinary sync first.");
      const existingIntent = data.preservation;
      if (
        existingIntent &&
        (existingIntent.skill !== skill ||
          !isDeepStrictEqual([...existingIntent.names].sort(), [...options.names].sort()))
      )
        refuse(snap.path, "A different preservation transaction is pending.");
      const before = existingIntent?.before ?? manifest.raw;
      const after =
        existingIntent?.after ??
        (manifest.manifest.skills.some((item) => item.name === skill)
          ? before
          : { ...before, skills: [...((before.skills as unknown[]) ?? []), skill] });
      parseManifest(before, manifest.path);
      parseManifest(after, manifest.path);
      const beforeSkills = Array.isArray(before.skills) ? before.skills : [];
      const hasSkill = beforeSkills.some(
        (entry) =>
          entry === skill ||
          (typeof entry === "object" && entry !== null && "name" in entry && entry.name === skill),
      );
      const expectedAfter = hasSkill ? before : { ...before, skills: [...beforeSkills, skill] };
      if (!isDeepStrictEqual(after, expectedAfter))
        refuse(snap.path, "Preservation journal is not an additive single-skill selection.");
      if (!isDeepStrictEqual(manifest.raw, before) && !isDeepStrictEqual(manifest.raw, after))
        refuse(manifest.path, "Manifest differs from the pending transaction.");
      const rootItem = await entry(root);
      if (
        !rootItem?.info.isDirectory() ||
        !data.directories[root] ||
        !matches(rootItem, data.directories[root])
      )
        refuse(root, "A receipt-owned real project root is required.");
      const addedPath = join(root, skill);
      if ((await entry(addedPath)) && !data.links[addedPath])
        refuse(addedPath, "The requested skill collides with an unowned entry.");
      const links = { ...data.links };
      const overrides: Record<string, EntryIdentity> = { ...data.overrides };
      for (const name of options.names) {
        const path = join(root, name);
        const item = await entry(path);
        if (!item) refuse(path, "A preserved replacement must exist.");
        if (overrides[path]) {
          if (!matches(item, overrides[path]))
            refuse(path, "Previously preserved object changed.", "E_OWNERSHIP_CHANGED");
        } else {
          if (!links[path] || matches(item, links[path]))
            refuse(
              path,
              "Only an explicitly named replacement of a recorded link can be preserved.",
            );
          overrides[path] = recordIdentity(item);
          delete links[path];
        }
      }
      if (existingIntent && Object.keys(overrides).some((path) => !data.overrides?.[path]))
        refuse(snap.path, "Cannot change overrides during recovery.");
      const clean: ActivationData = {
        version: 1,
        links,
        directories: data.directories,
        sources: data.sources,
        overrides,
      };
      const plan = await preflightPreservation(opts, after, clean);
      if (options.names.some((name) => !plan.skills.some((item) => item.name === name)))
        refuse(root, "Every preserved replacement must be a selected project skill.");
      if (!plan.skills.some((item) => item.name === skill))
        refuse(root, "The requested canonical skill is excluded or unavailable.");
      for (const change of plan.changes) {
        if (
          change.action !== "write-receipt" &&
          !(change.action === "create-link" && change.path === join(root, skill))
        )
          refuse(change.path, "Preservation refuses unrelated activation changes.");
      }
      const changes = [
        ...options.names
          .filter((name) => !data.overrides?.[join(root, name)])
          .map((name) => ({ action: "preserve-override", path: join(root, name) })),
        ...(!isDeepStrictEqual(manifest.raw, after)
          ? [{ action: "write-manifest", path: manifest.path }]
          : []),
        ...plan.changes,
        ...(existingIntent ? [{ action: "recover", path: snap.path }] : []),
      ];
      return { manifest, snap, data, clean, before, after, plan, changes };
    }
    const initial = await prepare();
    if (!options.apply || !initial.changes.length)
      return makeResult(command, {
        project,
        skill,
        changes: initial.changes,
        plan: initial.plan,
        dryRun: !options.apply,
      });
    return await withLock(
      "skillex:activation:v2",
      async () => {
        const current = await prepare();
        if (
          !isDeepStrictEqual(
            {
              data: current.data,
              clean: current.clean,
              before: current.before,
              after: current.after,
              plan: current.plan,
            },
            {
              data: initial.data,
              clean: initial.clean,
              before: initial.before,
              after: initial.after,
              plan: initial.plan,
            },
          )
        )
          refuse(root, "State changed while acquiring the activation lock.", "E_OWNERSHIP_CHANGED");
        let snap = current.snap;
        started = true;
        if (!current.data.preservation)
          snap = await writeActivationReceipt(
            snap,
            {
              ...current.clean,
              preservation: {
                skill,
                names: [...options.names],
                before: current.before,
                after: current.after,
              },
            },
            receiptOptions,
          );
        if (!isDeepStrictEqual(current.manifest.raw, current.after))
          await writeSelectionManifest(current.manifest, current.after);
        const checked = await prepare();
        if (
          !isDeepStrictEqual(checked.clean, current.clean) ||
          !isDeepStrictEqual(checked.after, current.after)
        )
          refuse(
            root,
            "State changed before preservation receipt publication.",
            "E_OWNERSHIP_CHANGED",
          );
        const guard = async () => {
          for (const [path, identity] of Object.entries({
            ...current.clean.directories,
            ...current.clean.links,
            ...current.clean.overrides,
          })) {
            const item = await entry(path);
            if (!item || !matches(item, identity))
              refuse(
                path,
                "A preserved activation identity changed during reconciliation.",
                "E_OWNERSHIP_CHANGED",
              );
          }
        };
        await guard();
        snap = await writeActivationReceipt(snap, current.clean, receiptOptions);
        const result = await reconcileUnlocked(
          opts,
          new Map([[current.manifest.path, current.after]]),
          { plan: current.plan, guard },
        );
        if (!result.ok) throw new SkillexError(result.exit, result.findings);
        return makeResult(command, {
          project,
          skill,
          changes: current.changes,
          plan: current.plan,
          dryRun: false,
        });
      },
      opts,
    );
  } catch (error) {
    return makeResult(command, null, {
      exit: started
        ? ExitCode.PARTIAL
        : error instanceof SkillexError
          ? error.exit
          : ExitCode.FAILURE,
      findings: [
        ...(error instanceof SkillexError
          ? error.findings
          : [
              {
                code: "E_IO" as const,
                severity: "error" as const,
                message: error instanceof Error ? error.message : String(error),
                fix: "Inspect transaction state before retrying.",
              },
            ]),
        ...(started
          ? [
              {
                code: "E_PRESERVATION_PARTIAL" as const,
                severity: "error" as const,
                message:
                  "Preservation may have written a journal or manifest; no rollback was attempted.",
                fix: "Inspect the receipt. Retry the same preserve command for a preservation intent, or recover a pending activation journal with project sync.",
              },
            ]
          : []),
      ],
    });
  }
}
