import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { link, mkdir, readdir, realpath, rename, rmdir, symlink, unlink } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual, promisify } from "node:util";
import {
  emptyData,
  entry,
  inspectOwnedNode,
  lexicalTarget,
  matches,
  needsUpgrade,
  recordIdentity,
  refuse,
  replaceOwnership,
  requireIdentity,
  sansDevice,
  validateData,
  within,
} from "./activation-ownership.js";
import {
  type ReceiptOptions,
  type ReceiptSnapshot,
  readActivationReceipt,
  writeActivationReceipt,
} from "./activation-state.js";
import type {
  ActivationData,
  ActivationJournal,
  EntryIdentity,
  OwnedNode,
  SourceRevision,
} from "./activation-types.js";
import { aliasPaths } from "./aliases.js";
import { canonicalSkill, setMembers, setMemberTarget } from "./composition.js";
import { type DerivationPreview, planDerivedSet, verifyDerivedMembers } from "./derivation.js";
import {
  danglingDownstreamLinks,
  downstreamChanges,
  downstreamFindings,
  pruneDownstreamLinks,
} from "./downstream.js";
import { fail, SkillexError } from "./error.js";
import { withLock } from "./lock.js";
import { ownedSkill, ownedSource } from "./owned-sources.js";
import { verifyPack } from "./packs.js";
import type {
  SyncChange,
  SyncOptions,
  SyncPlan,
  SyncResult,
  SyncScopePlan,
} from "./reconciliation-types.js";
import { resolveSelectionWithManifests } from "./resolution.js";
import { type Diagnostic, ExitCode, makeResult, type ResultEnvelope } from "./result.js";
import type {
  RegistrySelection,
  Resolution,
  ResolvedScope,
  ScopeName,
  SkillsManifest,
} from "./selection.js";
import { readSetOrigin } from "./set-origin.js";

const runFile = promisify(execFile);
const lockResource = "skillex:activation:v2";

interface Operation {
  readonly path: string;
  readonly previous?: OwnedNode;
  readonly target?: string;
  readonly children?: ReadonlyMap<string, string>;
  readonly changes: readonly SyncChange[];
}

interface Recovery {
  readonly journal: ActivationJournal;
  readonly published: boolean;
  readonly restore: boolean;
  readonly data: ActivationData;
}

interface ScopeWork {
  readonly options: SyncOptions;
  readonly scope: ResolvedScope;
  /** Every registry the resolution consulted; inherited bindings may come from another one. */
  readonly registries: readonly RegistrySelection[];
  readonly snapshot: ReceiptSnapshot<ActivationData>;
  readonly receiptOptions: ReceiptOptions;
  readonly data: ActivationData;
  readonly sources: readonly SourceRevision[];
  readonly recovery?: Recovery;
  readonly directories: ReadonlyMap<string, EntryIdentity>;
  readonly missingDirectories: readonly string[];
  readonly operations: readonly Operation[];
  readonly plan: SyncScopePlan;
}

interface ScopeExecution {
  snapshot: ReceiptSnapshot<ActivationData>;
  data: ActivationData;
  readonly directories: Map<string, EntryIdentity>;
}

/** Internal only: create and consume inside the activation ownership lock. */
export interface PreparedSync {
  readonly plan: SyncPlan;
  readonly scopes: readonly ScopeWork[];
  readonly findings: readonly Diagnostic[];
  readonly resolution: Resolution;
}

function errorResult<T>(command: string, error: unknown): ResultEnvelope<T | null> {
  return makeResult(command, null, {
    exit: error instanceof SkillexError ? error.exit : ExitCode.FAILURE,
    findings:
      error instanceof SkillexError
        ? error.findings
        : [
            {
              code: "E_IO",
              severity: "error",
              message: error instanceof Error ? error.message : String(error),
              fix: "Check the named activation paths and filesystem permissions, then retry sync.",
            },
          ],
  });
}

function checkCancelled(options: SyncOptions, path?: string): void {
  if (options.signal?.aborted)
    fail(
      "E_INTERRUPTED",
      "Sync was interrupted.",
      {
        ...(path === undefined ? {} : { path }),
        fix: "Rerun sync to verify recorded ownership, recover any pending operation, and apply the current manifests.",
      },
      ExitCode.INTERRUPTED,
    );
}

function change(
  scope: ScopeName,
  action: SyncChange["action"],
  path: string,
  target?: string,
): SyncChange {
  return { scope, action, path, ...(target === undefined ? {} : { target }) };
}

/** Internal shared revision evidence for scope and profile receipts. */
export async function sourceRevision(
  kind: SourceRevision["kind"],
  path: string,
): Promise<SourceRevision> {
  try {
    const { stdout } = await runFile("git", ["-C", path, "rev-parse", "HEAD"], {
      encoding: "utf8",
      timeout: 5000,
      maxBuffer: 4096,
    });
    const commit = stdout.trim();
    if (/^[a-f0-9]{40,64}$/.test(commit)) return { kind, path, commit, reason: null };
  } catch {
    /* An unpacked/offline catalog can have no Git metadata. */
  }
  return {
    kind,
    path,
    commit: null,
    reason: "No readable local Git commit is available for this source directory.",
  };
}

/**
 * Revisions to compare a fresh plan against its receipt. A repo-owned hub is a live link into
 * its owning checkout, so that repository's HEAD moving changes no link: a source that is not
 * some registry's all-skills/ keeps its recorded commit for the comparison. The fresh commit
 * is still written whenever the receipt is rewritten for any other reason.
 */
export function settledRevisions(
  next: readonly SourceRevision[],
  recorded: readonly SourceRevision[] | undefined,
  catalogRoots: ReadonlySet<string>,
): SourceRevision[] {
  return next.map((source) => {
    if (source.kind !== "catalog" || catalogRoots.has(source.path)) return source;
    const previous = recorded?.find(
      (entry) => entry.kind === source.kind && entry.path === source.path,
    );
    return previous && previous.commit !== null && source.commit !== null ? previous : source;
  });
}

async function verifyResolvedPack(scope: ResolvedScope, options: SyncOptions): Promise<void> {
  // Each pack is verified against its own members; the scope may legitimately
  // compose several packs plus individual skills around them.
  for (const selected of scope.manifest.packs) {
    const ref = selected.version ? `${selected.name}@${selected.version}` : selected.name;
    const verified = await verifyPack(ref, { ...options, registryRoot: scope.registry.root });
    if (!verified.ok) throw new SkillexError(verified.exit, verified.findings);
  }
}

/** Set-mode preflight: the root alias must expose exactly the set's own links. */
async function verifySelectedSet(scope: ResolvedScope): Promise<void> {
  if (!scope.set) return;
  const inventory = await setMembers(scope.registry.root, scope.set.name);
  for (const name of inventory.names)
    await setMemberTarget(scope.registry.root, inventory.path, name);
  const links = inventory.names;
  const bindings = scope.bindings.map((binding) => binding.name).sort();
  if (JSON.stringify(links) !== JSON.stringify(bindings)) {
    refuse(
      inventory.path,
      "Set membership changed during activation preflight.",
      "E_OWNERSHIP_CHANGED",
    );
  }
  const derived = (await readSetOrigin(inventory.path))?.derived;
  if (derived) await verifyDerivedMembers(scope.registry.root, inventory, derived);
  const owned = derived?.owner.scope === scope.scope && derived.owner.root === scope.root;
  const selected = scope.manifest.set;
  if (!selected)
    refuse(scope.manifest.path, "The set selection disappeared.", "E_OWNERSHIP_CHANGED");
  const declared = owned
    ? {
        packs: [...derived.packs],
        skills: [...derived.skills],
        removed: [...derived.removed],
      }
    : { packs: [] as string[], skills: [] as string[], removed: [] as string[] };
  const expected = {
    packs: scope.manifest.packs.map((pack) =>
      pack.version === undefined ? pack.name : `${pack.name}@${pack.version}`,
    ),
    skills: scope.manifest.skills.map((skill) => skill.name),
    removed: [...scope.manifest.exclude],
  };
  if (!isDeepStrictEqual(declared, expected)) {
    fail(
      "E_SET_DRIFT",
      `Set ${scope.set.name} no longer matches the selection that selected it.`,
      {
        path: inventory.path,
        fix: "Re-run the skillex enable/disable command that owns this set, or run skillex normalize --dry-run to plan the repair.",
      },
      ExitCode.REFUSED,
    );
  }
}

function withoutPending(data: ActivationData): ActivationData {
  return {
    version: 1,
    links: data.links,
    directories: data.directories,
    sources: data.sources,
    ...(data.overrides ? { overrides: data.overrides } : {}),
  };
}

async function inspectRecovery(data: ActivationData): Promise<Recovery | undefined> {
  const journal = data.pending;
  if (!journal) return undefined;
  const current = await entry(journal.path);
  const staged = await entry(journal.stage);
  const parked = await entry(journal.parked);
  if (staged) {
    if (!journal.next)
      refuse(
        journal.stage,
        "Unexpected content occupies an unused journal staging path.",
        "E_OWNERSHIP_CHANGED",
      );
    await inspectOwnedNode(journal.stage, journal.next);
  }
  if (parked) {
    if (!journal.previous)
      refuse(
        journal.parked,
        "Unexpected content occupies an unused retired path.",
        "E_OWNERSHIP_CHANGED",
      );
    await inspectOwnedNode(journal.parked, journal.previous);
  }
  if (journal.next && matches(current, journal.next.identity)) {
    return {
      journal,
      published: true,
      restore: false,
      data: replaceOwnership(data, journal.path, journal.next),
    };
  }
  if (journal.previous && matches(current, journal.previous.identity)) {
    return { journal, published: false, restore: false, data: withoutPending(data) };
  }
  if (current)
    refuse(
      journal.path,
      "An interrupted activation operation encountered a foreign replacement.",
      "E_OWNERSHIP_CHANGED",
    );
  if (journal.previous && parked)
    return { journal, published: false, restore: true, data: withoutPending(data) };
  return {
    journal,
    published: !journal.next,
    restore: false,
    data: replaceOwnership(data, journal.path),
  };
}

function physicalPath(path: string, recovery?: Recovery): string {
  return recovery?.restore && within(path, recovery.journal.path)
    ? join(recovery.journal.parked, relative(recovery.journal.path, path))
    : path;
}

async function destinationParents(scope: ResolvedScope, paths: readonly string[]) {
  const directories = new Map<string, EntryIdentity>();
  const missing = new Set<string>();
  const root = await entry(scope.root);
  if (!root?.info.isDirectory())
    refuse(scope.root, "The selected scope root must remain a real directory.");
  directories.set(scope.root, recordIdentity(root));
  for (const path of paths) {
    const parent = dirname(path);
    if (!within(parent, scope.root))
      refuse(path, "Activation destination escaped its selected scope.");
    let current = scope.root;
    for (const part of relative(scope.root, parent).split(sep).filter(Boolean)) {
      current = join(current, part);
      if (directories.has(current) || missing.has(current)) continue;
      const found = await entry(current);
      if (found) {
        if (!found.info.isDirectory())
          refuse(
            current,
            "Activation parents must be real directories; redirected or foreign parents are preserved.",
          );
        directories.set(current, recordIdentity(found));
      } else missing.add(current);
    }
  }
  return {
    directories,
    missing: [...missing].sort(
      (a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b),
    ),
  };
}

function requireLocalStaging(
  root: string,
  operations: readonly Operation[],
  directories: ReadonlyMap<string, EntryIdentity>,
): void {
  const deviceAt = (path: string): string => {
    let current = path;
    while (!directories.has(current)) {
      const parent = dirname(current);
      if (parent === current)
        refuse(path, "No validated filesystem parent exists for activation staging.");
      current = parent;
    }
    return directories.get(current)?.dev ?? "";
  };
  const stagingDevice = deviceAt(dirname(root));
  for (const operation of operations) {
    if (
      deviceAt(dirname(operation.path)) !== stagingDevice ||
      (operation.previous?.identity.kind === "directory" &&
        operation.previous.identity.dev !== stagingDevice)
    ) {
      fail(
        "E_ACTIVATION_FILESYSTEM",
        "Activation staging and this changed destination are on different filesystems.",
        {
          path: operation.path,
          fix: "Keep .agents staging and each changed activation or CLI alias destination on the same local filesystem, or migrate the mounted layout explicitly before syncing.",
        },
        ExitCode.REFUSED,
      );
    }
  }
}

/** Resolve aliases while treating the planned activation root as the stable anchor. */
async function aliasTarget(path: string, raw: string, root: string): Promise<string> {
  let target = lexicalTarget(path, raw);
  const seen = new Set<string>();
  for (let hop = 0; hop < 40; hop += 1) {
    if (target === root) return root;
    if (seen.has(target))
      refuse(path, "CLI alias contains a symbolic-link cycle.", "E_ACTIVATION_RECURSIVE");
    seen.add(target);
    let current = resolve(target, "/");
    let followed = false;
    const parts = target.slice(current.length).split(sep).filter(Boolean);
    for (let index = 0; index < parts.length; index += 1) {
      current = join(current, parts[index] ?? "");
      if (current === root) return parts.length === index + 1 ? root : target;
      const found = await entry(current);
      if (!found) return target;
      if (found.info.isSymbolicLink()) {
        target = resolve(dirname(current), found.raw ?? "", ...parts.slice(index + 1));
        followed = true;
        break;
      }
    }
    if (!followed) return target;
  }
  refuse(
    path,
    "CLI alias exceeds the safe symbolic-link traversal limit.",
    "E_ACTIVATION_RECURSIVE",
  );
}

async function buildScope(
  scope: ResolvedScope,
  options: SyncOptions,
  forbiddenRoots: readonly string[],
  verifySet: (scope: ResolvedScope) => Promise<void> = verifySelectedSet,
  registries: readonly RegistrySelection[] = [scope.registry],
  simulatedData?: ActivationData,
): Promise<ScopeWork> {
  const root = join(scope.root, ".agents", "skills");
  const aliases = aliasPaths(scope.root, scope.scope);
  const receiptOptions = { ...options, forbiddenRoots };
  const snapshot = await readActivationReceipt<ActivationData>(scope.root, receiptOptions);
  const storedData = snapshot.document
    ? validateData(snapshot.document.data, root, aliases, snapshot.path)
    : emptyData();
  const rawData = simulatedData ?? storedData;
  if (rawData.preservation)
    refuse(
      snapshot.path,
      "A preservation transaction is pending; retry its explicit command.",
      "E_ACTIVATION_RECEIPT",
    );
  if (scope.scope !== "project" && rawData.overrides)
    refuse(snapshot.path, "Overrides are project-only.", "E_ACTIVATION_RECEIPT");
  if (rawData.overrides && scope.mode !== "composed")
    refuse(root, "Overrides require a real composed root.");
  for (const [path, expected] of Object.entries(rawData.overrides ?? {}))
    await requireIdentity(path, expected);
  const recovery = await inspectRecovery(rawData);
  const data = recovery?.data ?? rawData;
  const parents = await destinationParents(scope, [root, ...aliases]);
  const read = (path: string) => entry(physicalPath(path, recovery));
  const rootEntry = await read(root);
  if (rootEntry?.info.isDirectory()) parents.directories.set(root, recordIdentity(rootEntry));
  if (rootEntry && !rootEntry.info.isDirectory() && !rootEntry.info.isSymbolicLink())
    refuse(root, "Activation root collides with a real file or special entry.");
  if (
    rootEntry?.info.isSymbolicLink() &&
    Object.keys(data.links).some((path) => dirname(path) === root)
  )
    refuse(
      root,
      "A symlinked root cannot grant receipt ownership of target children.",
      "E_ACTIVATION_RECEIPT",
    );
  const links = { ...data.links };
  const directories = { ...data.directories };
  for (const [path, expected] of [...Object.entries(directories), ...Object.entries(links)]) {
    const actual = await read(path);
    if (!actual) {
      delete links[path];
      delete directories[path];
    } else if (!matches(actual, expected))
      refuse(path, "The activation receipt does not own the current entry.", "E_OWNERSHIP_CHANGED");
    else if (needsUpgrade(actual, expected)) {
      // Same inode on the same volume under a renumbered device (or a legacy dev-only record):
      // carry the fresh volume-keyed identity so the next receipt write upgrades it. A stale
      // hint alone is not drift (see sansDevice), so nothing is written just for this, and
      // read-only commands never write.
      if (expected.kind === "directory") directories[path] = recordIdentity(actual);
      else links[path] = recordIdentity(actual);
    }
  }
  const currentData: ActivationData = {
    version: 1,
    links,
    directories,
    sources: data.sources,
    ...(data.overrides ? { overrides: data.overrides } : {}),
  };
  const selected = new Map(scope.bindings.map((binding) => [binding.name, binding.path]));
  for (const target of selected.values()) {
    if (within(target, root) || within(root, target))
      refuse(
        root,
        "A selected skill would recursively contain its activation destination.",
        "E_ACTIVATION_RECURSIVE",
      );
  }
  if (scope.mode === "set") {
    if (!scope.set)
      fail(
        "E_INCOMPLETE_RESOLUTION",
        "A selected set was unavailable; existing activation is preserved.",
        {
          path: scope.manifest.path,
          fix: "Make the selected set available, or remove its selection before syncing.",
        },
        ExitCode.PARTIAL,
      );
    if (within(scope.set.path, root) || within(root, scope.set.path))
      refuse(root, "Set activation would create recursive topology.", "E_ACTIVATION_RECURSIVE");
    await verifySet(scope);
  } else {
    await verifyResolvedPack(scope, options);
  }
  const operations: Operation[] = [];
  const rootChanges =
    scope.mode === "set"
      ? [change(scope.scope, rootEntry ? "replace-root" : "create-link", root, scope.set?.path)]
      : [
          change(scope.scope, rootEntry ? "replace-root" : "create-directory", root),
          ...[...selected].map(([name, target]) =>
            change(scope.scope, "create-link", join(root, name), target),
          ),
        ];
  const previousRoot = (): OwnedNode => {
    if (!rootEntry) refuse(root, "The activation root disappeared while planning.");
    const owned = rootEntry.info.isDirectory() ? directories[root] : links[root];
    if (!owned)
      refuse(root, "Whole-root switching requires explicit ownership of the existing root.");
    if (owned.kind === "link") return { identity: owned };
    const children: Record<string, EntryIdentity> = {};
    for (const name of awaitableNames) {
      const child = links[join(root, name)];
      if (!child)
        refuse(
          join(root, name),
          "Foreign content prevents a whole-root switch; it will not be removed.",
        );
      children[name] = child;
    }
    return { identity: owned, children };
  };
  const awaitableNames = rootEntry?.info.isDirectory()
    ? await readdir(physicalPath(root, recovery))
    : [];
  if (!rootEntry) {
    operations.push({
      path: root,
      ...(scope.mode === "set" ? { target: scope.set?.path ?? "" } : { children: selected }),
      changes: rootChanges,
    });
  } else if (scope.mode === "set") {
    let correct = false;
    if (rootEntry.info.isSymbolicLink()) {
      try {
        correct = (await realpath(physicalPath(root, recovery))) === scope.set?.path;
      } catch {
        /* Wrong/dangling roots require exact ownership before replacement. */
      }
    }
    if (!correct)
      operations.push({
        path: root,
        previous: previousRoot(),
        target: scope.set?.path ?? "",
        changes: rootChanges,
      });
  } else if (rootEntry.info.isSymbolicLink()) {
    operations.push({
      path: root,
      previous: previousRoot(),
      children: selected,
      changes: rootChanges,
    });
  } else {
    for (const [name, target] of selected) {
      const path = join(root, name);
      if (data.overrides?.[path]) continue;
      const actual = await read(path);
      let correct = false;
      if (actual?.info.isSymbolicLink()) {
        try {
          correct = (await realpath(physicalPath(path, recovery))) === target;
        } catch {
          /* A recorded dangling link can be replaced. */
        }
      }
      if (correct) continue;
      const owned = links[path];
      if (actual && !owned)
        refuse(path, "Selected skill collides with foreign activation content.");
      operations.push({
        path,
        ...(owned ? { previous: { identity: owned } } : {}),
        target,
        changes: [change(scope.scope, actual ? "replace-link" : "create-link", path, target)],
      });
    }
    for (const [path, owned] of Object.entries(links)) {
      if (dirname(path) !== root || selected.has(path.slice(root.length + 1))) continue;
      operations.push({
        path,
        previous: { identity: owned },
        changes: [change(scope.scope, "remove-link", path)],
      });
    }
  }
  for (const path of aliases) {
    const actual = await read(path);
    let correct = false;
    if (actual?.info.isSymbolicLink()) {
      const target = await aliasTarget(path, actual.raw ?? "", root);
      correct = target === root || (scope.mode === "set" && target === scope.set?.path);
    }
    if (correct) continue;
    const owned = links[path];
    if (actual && !owned)
      refuse(
        path,
        "Supported CLI alias is foreign or would not reach the planned activation root.",
      );
    operations.push({
      path,
      ...(owned ? { previous: { identity: owned } } : {}),
      target: root,
      changes: [change(scope.scope, actual ? "replace-link" : "create-link", path, root)],
    });
  }
  operations.sort(
    (a, b) =>
      Number(a.target === undefined && a.children === undefined) -
      Number(b.target === undefined && b.children === undefined),
  );
  requireLocalStaging(root, operations, parents.directories);
  const catalogPaths = new Set([
    join(scope.registry.root, "all-skills"),
    ...scope.bindings.map((binding) => dirname(binding.path)),
  ]);
  const sources = await Promise.all(
    [...catalogPaths].sort().map((path) => sourceRevision("catalog", path)),
  );
  if (scope.set) sources.push(await sourceRevision("set", scope.set.path));
  const changes: SyncChange[] = [
    ...(recovery ? [change(scope.scope, "recover", root)] : []),
    ...(simulatedData && !isDeepStrictEqual(sansDevice(simulatedData), sansDevice(storedData))
      ? [change(scope.scope, "write-receipt", snapshot.path)]
      : []),
    ...parents.missing.map((path) => change(scope.scope, "create-directory", path)),
    ...operations.flatMap((operation) => operation.changes),
  ];
  if (
    !changes.some((item) => item.action === "write-receipt") &&
    (changes.length ||
      (snapshot.document &&
        JSON.stringify(
          sansDevice({
            ...currentData,
            sources: settledRevisions(
              sources,
              rawData.sources,
              new Set(registries.map((registry) => join(registry.root, "all-skills"))),
            ),
          }),
        ) !== JSON.stringify(sansDevice(withoutPending(rawData)))))
  )
    changes.push(change(scope.scope, "write-receipt", snapshot.path));
  return {
    options,
    scope,
    registries: [scope.registry, ...registries.filter((registry) => registry !== scope.registry)],
    snapshot,
    receiptOptions,
    data: currentData,
    sources,
    ...(recovery ? { recovery } : {}),
    directories: parents.directories,
    missingDirectories: parents.missing,
    operations,
    plan: {
      scope: scope.scope,
      root: scope.root,
      activationRoot: root,
      mode: scope.mode,
      skills: scope.bindings.map(({ name, path }) => ({ name, path })),
      receiptPath: snapshot.path,
      changes,
    },
  };
}

async function forbiddenActivationRoots(
  scopes: readonly ResolvedScope[],
  selected: readonly ResolvedScope[],
): Promise<string[]> {
  // A repo-owned skill's checkout is a source root too: receipts never live inside it. A project
  // that is itself the owning repository already forbids its own root, and still activates
  // its hub through an ordinary relative link (.agents/skills/<hub> -> ../../skills/<hub>).
  const owned: string[] = [];
  for (const scope of scopes)
    for (const binding of scope.bindings) {
      const skill = await ownedBinding(
        scopes.map((candidate) => candidate.registry),
        binding.name,
        binding.path,
      );
      if (skill) owned.push(skill.checkoutRoot);
    }
  return [
    ...new Set([
      ...scopes.map((scope) => scope.registry.root),
      ...owned,
      ...selected.flatMap((scope) => [
        join(scope.root, ".agents"),
        ...(scope.scope === "project" ? [scope.root] : []),
        ...aliasPaths(scope.root, scope.scope).map(dirname),
      ]),
    ]),
  ];
}

/** The repo-owned skill a binding resolved to, looked up in the registries that could own it. */
async function ownedBinding(
  registries: readonly RegistrySelection[],
  name: string,
  target: string,
) {
  const unique = [...new Set(registries)];
  if (unique.some((registry) => dirname(target) === join(registry.root, "all-skills")))
    return undefined;
  for (const registry of unique) {
    if (!(await ownedSource(registry, name))) continue;
    const skill = await ownedSkill(registry, name);
    if (skill?.path === target) return skill;
  }
  return undefined;
}

/**
 * Re-resolve a planned link target immediately before publication. A catalog target names its
 * own registry (registry/all-skills/name, possibly inherited from another scope's registry); a
 * repo-owned target is re-resolved through the registries this activation consulted.
 */
async function canonicalTarget(work: ScopeWork, name: string, target: string): Promise<boolean> {
  const registries = [...new Set(work.registries)];
  for (const registry of registries)
    if (dirname(target) === join(registry.root, "all-skills"))
      return (await canonicalSkill(registry, name)) === target;
  // A refusal here (missing checkout, wrong identity, escape) is the precise reason to stop.
  for (const registry of registries)
    if (await ownedSource(registry, name)) return (await canonicalSkill(registry, name)) === target;
  if (basename(dirname(target)) === "all-skills")
    return (await canonicalSkill(dirname(dirname(target)), name)) === target;
  return false;
}

/**
 * Plan-only boundary for a set not yet materialized. Reuses every destination,
 * receipt, recovery and alias guard; only the on-disk set check is replaced by
 * validated derivation inputs. No executable ScopeWork escapes this function.
 * Activation still re-resolves and verifies the actual set after materializing.
 */
export async function preflightDerivedActivation(
  options: SyncOptions,
  manifest: SkillsManifest,
  preview: DerivationPreview,
): Promise<SyncScopePlan> {
  checkCancelled(options);
  const expected = {
    packs: manifest.packs.map((pack) =>
      pack.version === undefined ? pack.name : `${pack.name}@${pack.version}`,
    ),
    skills: manifest.skills.map((skill) => skill.name),
    removed: [...manifest.exclude],
  };
  if (
    manifest.set !== preview.name ||
    !isDeepStrictEqual(expected, {
      packs: [...preview.inputs.packs],
      skills: [...preview.inputs.skills],
      removed: [...preview.inputs.removed],
    })
  )
    refuse(
      manifest.path,
      "The derivation preview does not match this selection.",
      "E_OWNERSHIP_CHANGED",
    );
  const scope: ResolvedScope = {
    ...preview.owner,
    manifest,
    registry: preview.registry,
    mode: "set",
    set: { name: preview.name, path: preview.path },
    bindings: preview.members.map((member) => ({
      ...member,
      origins: [
        {
          scope: preview.owner.scope,
          manifest: manifest.path,
          kind: "set",
          reference: preview.name,
        },
      ],
    })),
    excluded: [],
  };
  const work = await buildScope(
    scope,
    options,
    await forbiddenActivationRoots([scope], [scope]),
    async () => {
      const current = await planDerivedSet({
        ...options,
        registryRoot: preview.registry.root,
        owner: preview.owner,
        inputs: preview.inputs,
      });
      if (current.path !== preview.path || !isDeepStrictEqual(current.members, preview.members))
        refuse(
          preview.path,
          "Derived membership changed during activation preflight.",
          "E_OWNERSHIP_CHANGED",
        );
      await verifyResolvedPack(scope, options);
    },
  );
  checkCancelled(options);
  return work.plan;
}

/** Read-only bounded simulation for an explicit preservation transaction. */
export async function preflightPreservation(
  options: SyncOptions,
  raw: unknown,
  data: ActivationData,
): Promise<SyncScopePlan> {
  const resolved = await resolveSelectionWithManifests(
    options,
    new Map([[join(options.project ?? "", ".agents", "skills.json"), raw]]),
  );
  if (!resolved.ok || !resolved.data) throw new SkillexError(resolved.exit, resolved.findings);
  const scope = resolved.data.scopes.find((item) => item.scope === "project");
  if (!scope || resolved.data.writeScopes.length !== 1 || scope.mode !== "composed")
    refuse(options.project ?? "", "Preservation requires one composed project scope.");
  const selected = [scope];
  return (
    await buildScope(
      scope,
      options,
      await forbiddenActivationRoots(resolved.data.scopes, selected),
      verifySelectedSet,
      resolved.data.scopes.map((item) => item.registry),
      data,
    )
  ).plan;
}

/** Read-only internal preparation; callers must not retain it across lock acquisitions. */
export async function prepareSyncUnlocked(
  options: SyncOptions = {},
  proposed: ReadonlyMap<string, unknown> = new Map(),
  expected: ReadonlyMap<string, unknown> = new Map(),
): Promise<PreparedSync> {
  checkCancelled(options);
  const resolved = await resolveSelectionWithManifests(options, proposed, expected);
  checkCancelled(options);
  if (!resolved.ok || !resolved.data)
    throw new SkillexError(
      resolved.exit,
      resolved.findings.length
        ? resolved.findings
        : [
            {
              code: "E_INCOMPLETE_RESOLUTION",
              severity: "error",
              message: "Selection is incomplete; activation was preserved.",
              fix: "Correct the selection before syncing.",
            },
          ],
    );
  const resolution = resolved.data;
  const selected = resolution.scopes.filter((scope) =>
    resolution.writeScopes.includes(scope.scope),
  );
  const forbiddenRoots = await forbiddenActivationRoots(resolution.scopes, selected);
  const registries = resolution.scopes.map((scope) => scope.registry);
  const scopes: ScopeWork[] = [];
  for (const scope of selected) {
    checkCancelled(options, scope.root);
    scopes.push(await buildScope(scope, options, forbiddenRoots, verifySelectedSet, registries));
  }
  checkCancelled(options);
  return {
    plan: {
      writeScopes: resolution.writeScopes,
      scopes: scopes.map((scope) => scope.plan),
      changes: scopes.flatMap((scope) => scope.plan.changes),
    },
    scopes,
    findings: resolved.findings,
    resolution,
  };
}

async function removeNode(path: string, node: OwnedNode): Promise<void> {
  if (!(await inspectOwnedNode(path, node, true))) return;
  if (node.identity.kind === "link") {
    await unlink(path);
    return;
  }
  for (const [name, child] of Object.entries(node.children ?? {})) {
    if (await requireIdentity(join(path, name), child, true)) await unlink(join(path, name));
  }
  await requireIdentity(path, node.identity);
  await rmdir(path);
}

async function checkParents(
  work: ScopeWork,
  path: string,
  directories: ReadonlyMap<string, EntryIdentity>,
): Promise<void> {
  let parent = dirname(path);
  while (within(parent, work.scope.root)) {
    const owned = directories.get(parent);
    if (!owned)
      refuse(
        parent,
        "A destination parent was not part of this operation's validated directory chain.",
      );
    await requireIdentity(parent, owned);
    if (parent === work.scope.root) return;
    parent = dirname(parent);
  }
  refuse(path, "Activation destination escaped its selected scope.");
}

async function recover(work: ScopeWork): Promise<void> {
  checkCancelled(work.options, work.plan.activationRoot);
  const recovery = work.recovery;
  if (!recovery) return;
  const { journal } = recovery;
  // Re-read and validate the entire pending boundary immediately before recovery.
  const current = await inspectRecovery(work.snapshot.document?.data ?? emptyData());
  if (!current || current.published !== recovery.published || current.restore !== recovery.restore)
    refuse(
      journal.path,
      "Interrupted activation state changed during recovery preflight.",
      "E_OWNERSHIP_CHANGED",
    );
  for (const [path, expected] of work.directories)
    await requireIdentity(physicalPath(path, recovery), expected);
  if (recovery.restore) {
    if (journal.previous)
      await publishPrepared(work, journal.parked, journal.path, journal.previous, work.directories);
  }
  if (journal.next && (await entry(journal.stage))) await removeNode(journal.stage, journal.next);
  if (journal.previous && (await entry(journal.parked)))
    await removeNode(journal.parked, journal.previous);
  await writeActivationReceipt(work.snapshot, recovery.data, work.receiptOptions);
}

async function publishPrepared(
  work: ScopeWork,
  staged: string,
  destination: string,
  node: OwnedNode,
  directories: ReadonlyMap<string, EntryIdentity>,
): Promise<void> {
  await checkParents(work, staged, directories);
  await checkParents(work, destination, directories);
  await inspectOwnedNode(staged, node);
  if (await entry(destination))
    refuse(destination, "Foreign content blocks activation publication.");
  // Linux hard-link publication of a symlink is atomic and refuses an occupied destination.
  // Other platforms retain the existing verified rename behavior.
  if (
    process.platform === "linux" &&
    node.identity.kind === "link" &&
    Object.keys(work.data.overrides ?? {}).length > 0 &&
    dirname(destination) === work.plan.activationRoot
  ) {
    try {
      await link(staged, destination);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "EEXIST")
        refuse(destination, "Foreign content blocks activation publication.");
      throw error;
    }
    await requireIdentity(destination, node.identity);
    await requireIdentity(staged, node.identity);
    await unlink(staged);
  } else await rename(staged, destination);
  await requireIdentity(destination, node.identity);
}

async function stageNode(
  work: ScopeWork,
  operation: Operation,
  path: string,
): Promise<OwnedNode | undefined> {
  if (operation.children !== undefined) {
    await mkdir(path, { mode: 0o755 });
    const children: Record<string, EntryIdentity> = {};
    for (const [name, target] of operation.children) {
      const destination = join(operation.path, name);
      if (!(await canonicalTarget(work, name, target)))
        refuse(destination, "Canonical source changed during activation.");
      const child = join(path, name);
      await symlink(relative(dirname(destination), target), child);
      const found = await entry(child);
      if (!found) refuse(child, "Prepared activation link disappeared.");
      children[name] = recordIdentity(found);
    }
    const found = await entry(path);
    if (!found) refuse(path, "Prepared activation directory disappeared.");
    return { identity: recordIdentity(found), children };
  }
  if (operation.target !== undefined) {
    if (
      dirname(operation.path) === work.plan.activationRoot &&
      !(await canonicalTarget(work, basename(operation.path), operation.target))
    )
      refuse(operation.path, "Canonical source changed during activation.");
    if (operation.path === work.plan.activationRoot && work.scope.mode === "set")
      await verifySelectedSet(work.scope);
    await symlink(relative(dirname(operation.path), operation.target), path);
    const found = await entry(path);
    if (!found) refuse(path, "Prepared activation link disappeared.");
    return { identity: recordIdentity(found) };
  }
  return undefined;
}

async function verifyOperationSources(work: ScopeWork, operation: Operation): Promise<void> {
  for (const [name, target] of operation.children ?? []) {
    if (!(await canonicalTarget(work, name, target)))
      refuse(operation.path, "Canonical source changed before activation publication.");
  }
  if (operation.target === undefined) return;
  if (operation.path === work.plan.activationRoot && work.scope.mode === "set")
    await verifySelectedSet(work.scope);
  else if (
    dirname(operation.path) === work.plan.activationRoot &&
    !(await canonicalTarget(work, basename(operation.path), operation.target))
  )
    refuse(operation.path, "Canonical source changed before activation publication.");
}

async function executeScope(
  work: ScopeWork,
  state: ScopeExecution,
  phase: "add" | "remove",
  mark: (change?: SyncChange) => void,
  guard?: () => Promise<void>,
): Promise<void> {
  let { snapshot, data } = state;
  const { directories } = state;
  const root = work.plan.activationRoot;
  checkCancelled(work.options, root);
  for (const [path, expected] of directories) await requireIdentity(path, expected);
  for (const path of phase === "add" ? work.missingDirectories : []) {
    checkCancelled(work.options, path);
    await checkParents(work, path, directories);
    if (await entry(path))
      refuse(path, "A previously absent destination parent appeared during sync.");
    await mkdir(path, { mode: 0o755 });
    mark(change(work.scope.scope, "create-directory", path));
    const found = await entry(path);
    if (!found?.info.isDirectory())
      refuse(path, "A created activation parent was replaced.", "E_OWNERSHIP_CHANGED");
    directories.set(path, recordIdentity(found));
  }
  const intent = createHash("sha256")
    .update(
      JSON.stringify({
        mode: work.scope.mode,
        bindings: work.scope.bindings.map(({ name, path }) => ({ name, path })),
        set: work.scope.set,
      }),
    )
    .digest("hex");
  for (const operation of work.operations.filter(
    (operation) =>
      (operation.target === undefined && operation.children === undefined) === (phase === "remove"),
  )) {
    await guard?.();
    checkCancelled(work.options, operation.path);
    await checkParents(work, operation.path, directories);
    if (operation.previous) await inspectOwnedNode(operation.path, operation.previous);
    else if (await entry(operation.path))
      refuse(operation.path, "A previously absent activation entry appeared during sync.");
    const id = randomUUID();
    const stage = join(dirname(root), `.skillex-tmp-${id}-new`);
    const parked = join(dirname(root), `.skillex-tmp-${id}-old`);
    if ((await entry(stage)) || (await entry(parked)))
      refuse(stage, "Activation staging paths are already occupied.");
    // Stage first, then journal the actual identities before publishing paths.
    mark();
    const next = await stageNode(work, operation, stage);
    const pending: ActivationJournal = {
      id,
      intent,
      path: operation.path,
      stage,
      parked,
      ...(operation.previous ? { previous: operation.previous } : {}),
      ...(next ? { next } : {}),
    };
    snapshot = await writeActivationReceipt(snapshot, { ...data, pending }, work.receiptOptions);
    // Cancellation begins only after prepared identities are durably journaled.
    await guard?.();
    checkCancelled(work.options, operation.path);
    await checkParents(work, operation.path, directories);
    await verifyOperationSources(work, operation);
    checkCancelled(work.options, operation.path);
    if (operation.previous) {
      await inspectOwnedNode(operation.path, operation.previous);
      if (await entry(parked)) refuse(parked, "Foreign content occupies the parked-root path.");
      await rename(operation.path, parked);
      await inspectOwnedNode(parked, operation.previous);
    } else if (await entry(operation.path))
      refuse(operation.path, "Foreign content appeared before activation publication.");
    if (next) {
      await inspectOwnedNode(stage, next);
      await verifyOperationSources(work, operation);
      checkCancelled(work.options, operation.path);
      await publishPrepared(work, stage, operation.path, next, directories);
    }
    if (operation.previous) await removeNode(parked, operation.previous);
    data = replaceOwnership(data, operation.path, next);
    snapshot = await writeActivationReceipt(snapshot, data, work.receiptOptions);
    if (operation.path === root) {
      directories.delete(root);
      if (next?.identity.kind === "directory") directories.set(root, next.identity);
    }
    for (const completed of operation.changes) mark(completed);
  }
  if (phase === "remove" && work.plan.changes.length) {
    checkCancelled(work.options, root);
    mark();
    snapshot = await writeActivationReceipt(
      snapshot,
      { ...data, sources: work.sources },
      work.receiptOptions,
    );
    mark(change(work.scope.scope, "write-receipt", snapshot.path));
  }
  state.snapshot = snapshot;
  state.data = data;
}

/** Internal C06 boundary: caller holds the activation lock; this function re-resolves intent itself. */
export async function reconcileUnlocked(
  options: SyncOptions = {},
  expected: ReadonlyMap<string, unknown> = new Map(),
  bounded?: { readonly plan: SyncScopePlan; readonly guard: () => Promise<void> },
): Promise<ResultEnvelope<SyncResult | null>> {
  let prepared: PreparedSync | undefined;
  let wrote = false;
  const applied: SyncChange[] = [];
  const mark = (completed?: SyncChange) => {
    wrote = true;
    if (completed) applied.push(completed);
  };
  try {
    prepared = await prepareSyncUnlocked(options, new Map(), expected);
    if (bounded) {
      await bounded.guard();
      const activationPlan = (plan: SyncScopePlan) => ({
        ...plan,
        changes: plan.changes.filter((item) => item.action !== "write-receipt"),
      });
      if (
        prepared.scopes.length !== 1 ||
        !prepared.scopes[0] ||
        JSON.stringify(activationPlan(prepared.scopes[0].plan)) !==
          JSON.stringify(activationPlan(bounded.plan))
      )
        refuse(
          prepared.scopes[0]?.plan.activationRoot ?? "",
          "Activation plan changed after the preservation preview.",
          "E_OWNERSHIP_CHANGED",
        );
    }
    for (const work of prepared.scopes) {
      if (work.recovery) {
        mark();
        await recover(work);
        mark(change(work.scope.scope, "recover", work.plan.activationRoot));
      }
    }
    if (applied.length) prepared = await prepareSyncUnlocked(options, new Map(), expected);
    const states = new Map(
      prepared.scopes.map((work) => [
        work,
        { snapshot: work.snapshot, data: work.data, directories: new Map(work.directories) },
      ]),
    );
    // No ordinary stale pruning starts until every selected scope has completed
    // its additions and replacements. A later-scope failure preserves old links.
    for (const phase of ["add", "remove"] as const) {
      for (const work of prepared.scopes) {
        const state = states.get(work);
        if (state && work.plan.changes.length)
          await executeScope(work, state, phase, mark, bounded?.guard);
      }
    }
    await bounded?.guard();
    checkCancelled(options);
    return makeResult(
      "sync",
      { ...prepared.plan, dryRun: false, applied },
      { findings: prepared.findings },
    );
  } catch (error) {
    if (!wrote || !prepared) return errorResult("sync", error);
    const underlying = errorResult("sync", error);
    return makeResult(
      "sync",
      { ...prepared.plan, dryRun: false, applied },
      {
        exit: underlying.exit === ExitCode.INTERRUPTED ? ExitCode.INTERRUPTED : ExitCode.PARTIAL,
        findings: [
          ...underlying.findings,
          {
            code: "E_SYNC_PARTIAL",
            severity: "error",
            message:
              "Activation changes started but did not finish; the receipt journal records published ownership where available.",
            fix: "Rerun sync after correcting the reported error. Recovery verifies exact recorded identities and re-reads current manifests; unjournaled temporary entries require inspection and are never adopted or deleted automatically.",
            detail: applied.map((item) => `${item.action} ${item.path}`),
          },
        ],
      },
    );
  }
}

/** Global downstream roots (pi, Antigravity) carry per-skill links into the canonical root. */
function globalRoot(plan: SyncPlan): string | undefined {
  return plan.scopes.find((scope) => scope.scope === "global")?.root;
}

async function withDownstream(
  plan: SyncPlan,
  findings: readonly Diagnostic[],
): Promise<{ plan: SyncPlan; findings: Diagnostic[] }> {
  const home = globalRoot(plan);
  const links = home ? await danglingDownstreamLinks(home) : [];
  return {
    plan: links.length
      ? { ...plan, changes: [...plan.changes, ...downstreamChanges(links)] }
      : plan,
    findings: [...findings, ...downstreamFindings(links)],
  };
}

async function pruneDownstream(plan: SyncPlan): Promise<SyncChange[]> {
  const home = globalRoot(plan);
  return home ? await pruneDownstreamLinks(home) : [];
}

export async function planSync(
  options: SyncOptions = {},
): Promise<ResultEnvelope<SyncPlan | null>> {
  try {
    const prepared = await prepareSyncUnlocked(options);
    const { plan, findings } = await withDownstream(prepared.plan, prepared.findings);
    return makeResult("sync plan", plan, {
      exit: options.exitCode && plan.changes.length ? ExitCode.DRIFT : ExitCode.SUCCESS,
      findings,
    });
  } catch (error) {
    return errorResult("sync plan", error);
  }
}

export async function sync(options: SyncOptions = {}): Promise<ResultEnvelope<SyncResult | null>> {
  try {
    checkCancelled(options);
    if (options.exitCode && !options.dryRun)
      fail("E_SYNC_OPTIONS", "--exit-code requires --dry-run when syncing.", {
        fix: "Use sync --dry-run --exit-code to check drift without writing.",
      });
    const initial = await prepareSyncUnlocked(options);
    if (options.dryRun) {
      const { plan, findings } = await withDownstream(initial.plan, initial.findings);
      return makeResult(
        "sync",
        { ...plan, dryRun: true, applied: [] },
        {
          exit: options.exitCode && plan.changes.length ? ExitCode.DRIFT : ExitCode.SUCCESS,
          findings,
        },
      );
    }
    if (!initial.plan.changes.length)
      return makeResult(
        "sync",
        {
          ...initial.plan,
          dryRun: false,
          applied: await pruneDownstream(initial.plan),
        },
        { findings: initial.findings },
      );
    let outcome: ResultEnvelope<SyncResult | null> | undefined;
    try {
      return await withLock(
        lockResource,
        async () => {
          outcome = await reconcileUnlocked(options);
          // Deselection is what strands downstream links, so prune only after it lands.
          if (outcome.ok && outcome.data) {
            const pruned = await pruneDownstream(outcome.data);
            if (pruned.length)
              outcome = {
                ...outcome,
                data: { ...outcome.data, applied: [...outcome.data.applied, ...pruned] },
              };
          }
          return outcome;
        },
        options,
      );
    } catch (error) {
      if (error instanceof SkillexError && error.exit === ExitCode.LOCK_BUSY)
        checkCancelled(options);
      if (!outcome?.data) throw error;
      return makeResult("sync", outcome.data, {
        exit: ExitCode.PARTIAL,
        findings: [...outcome.findings, ...errorResult("sync", error).findings],
      });
    }
  } catch (error) {
    return errorResult("sync", error);
  }
}
