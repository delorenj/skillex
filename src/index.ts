export {
  type ReceiptDocument,
  type ReceiptOptions,
  type ReceiptSnapshot,
  readActivationReceipt,
  validateActivationStateLocation,
  writeActivationReceipt,
} from "./core/activation-state.js";
export {
  aliasPaths,
  GLOBAL_CLI_ALIASES,
  NEVER_TOUCH,
  PROJECT_CLI_ALIASES,
} from "./core/aliases.js";
export { freezeBmadPack } from "./core/bmad-freeze.js";
export { materializeBmadProject, verifySpecificationDigest } from "./core/bmad-materialize.js";
export type {
  BmadClientSelection,
  BmadCompositionPin,
  BmadMaterializeData,
  BmadMaterializeOptions,
  BmadMaterialNode,
  BmadMaterialPlan,
  BmadProjectConfig,
  BmadRuntimeDependency,
  BmadRuntimeSupportSource,
  BmadSpecBuildData,
  BmadSpecBuildOptions,
  BmadSpecification,
  BmadSpecificationSources,
} from "./core/bmad-materialize-types.js";
export { buildBmadSpecification } from "./core/bmad-spec.js";
export { explainBmadSkill, inspectBmadStatus } from "./core/bmad-status.js";
export type {
  BmadCanonicalStatus,
  BmadCommandClient,
  BmadCommandFile,
  BmadCommandInventory,
  BmadExplainData,
  BmadExplainOptions,
  BmadForeignSkill,
  BmadFreezeChange,
  BmadFreezeData,
  BmadFreezeOptions,
  BmadProvenance,
  BmadReference,
  BmadSkillExplanation,
  BmadSkillInventory,
  BmadSkillManifestEntry,
  BmadSourceInstallation,
  BmadSourceModule,
  BmadStatusData,
  BmadStatusOptions,
} from "./core/bmad-types.js";
export { listSkills, showSkill } from "./core/catalog.js";
export type {
  ListSkillsOptions,
  SkillDetails,
  SkillListData,
  SkillMetadata,
  SkillOwner,
  SkillReference,
  SkillShowData,
} from "./core/catalog-types.js";
export {
  type CatalogChange,
  type CatalogWriteOptions,
  type CatalogWriteResult,
  type CreateSkillOptions,
  createSkill,
  importSkill,
} from "./core/catalog-write.js";
export {
  ClientIsolationCommand,
  type ClientIsolationOptions,
  type ClientIsolationPlan,
  type ClientIsolationResult,
  type ClientVerification,
  type ClientVerifyOptions,
  isolateClient,
  type OpenCodeRequest,
  unisolateClient,
  verifyClientIsolation,
} from "./core/client-isolation.js";
export type {
  ClientName,
  ClientParityCandidate,
  ClientParityObservation,
  ClientParityOptions,
  ClientParityResult,
  KimiDialect,
} from "./core/client-parity.js";
export { inspectClientParity } from "./core/client-parity.js";
export type {
  CompositionChange,
  CompositionDetails,
  CompositionMutationData,
  CompositionOptions,
  PackListData,
  PackShowData,
  SetListData,
  SetShowData,
} from "./core/composition-types.js";
export type {
  DerivationInputs,
  DerivationOwner,
  DerivationPreview,
} from "./core/derivation.js";
export {
  derivedState,
  desiredDerivedMembers,
  materializeDerivedSet,
  ownedDerivedName,
  planDerivedSet,
  retireDerivedSet,
} from "./core/derivation.js";
export { explainSkill, inspectStatus } from "./core/diagnostics.js";
export type {
  AliasObservation,
  DiagnosticOptions,
  ExplainResult,
  PathObservation,
  ReceiptObservation,
  SkillExplanation,
  SkillObservation,
  StatusResult,
  StatusScope,
} from "./core/diagnostics-types.js";
export { discoverRegistry, discoverScopes } from "./core/discovery.js";
export { doctor } from "./core/doctor.js";
export type {
  ConfiguredLegacyWriter,
  DoctorOptions,
  DoctorResult,
  DoctorSourceInspection,
  DoctorWriterInspection,
  RunningLegacyWriter,
} from "./core/doctor-types.js";
export {
  type DanglingDownstreamLink,
  danglingDownstreamLinks,
  GLOBAL_DOWNSTREAM_ROOTS,
  pruneDownstreamLinks,
} from "./core/downstream.js";
export type { EffectiveBinding, EffectiveSelection } from "./core/effective-selection.js";
export { resolveEffectiveSelection } from "./core/effective-selection.js";
export { SkillexError } from "./core/error.js";
export {
  type HostIdentitySources,
  hostIdentity,
  localHostIdentities,
  resolveHostIdentity,
} from "./core/host-identity.js";
export {
  type GenerateHubCommandsOptions,
  generateHubCommands,
  renderHubCommands,
} from "./core/hub-commands.js";
export {
  HUB_SIZE_LIMIT,
  type HubLintData,
  type HubLintOptions,
  type HubLintReport,
  type HubLintTarget,
  hubLintExit,
  knownSkillIn,
  type LintSkillOptions,
  linkTargets,
  lintHub,
  lintOwnedSkill,
  lintSkill,
  localTarget,
  markdownLines,
} from "./core/hub-lint.js";
export type {
  ExecutedImport,
  ImportExecution,
  PendingImport,
  PlannedSources,
  SourceEntry,
  SourceInventory,
  SourceOptions,
  SourceProvenance,
} from "./core/import-sources.js";
export {
  executeImports,
  inventorySkillRoot,
  inventorySource,
  membersFromInventories,
  planSourceMembers,
  provenanceFrom,
  releaseInventory,
} from "./core/import-sources.js";
export { type LockOptions, withLock } from "./core/lock.js";
export { isSkillName, isVersionComponent, parseManifest, readManifest } from "./core/manifest.js";
export { migrate } from "./core/migration.js";
export type {
  MigrationItem,
  MigrationMapping,
  MigrationOptions,
  MigrationResult,
} from "./core/migration-types.js";
export { type NormalizeOptions, normalizeScope } from "./core/normalization.js";
export {
  type OwnedDeclarations,
  type OwnedSkill,
  ownedDeclarations,
  ownedSkill,
  ownedSkills,
} from "./core/owned-sources.js";
export {
  addPackSkills,
  type CreatePackOptions,
  createPack,
  listPacks,
  removePackSkills,
  showPack,
  verifyPack,
} from "./core/packs.js";
export type {
  HermesRootSelection,
  ProfileCandidate,
  ProfileChange,
  ProfileListResult,
  ProfileLocalEntry,
  ProfileLocation,
  ProfileOptions,
  ProfileShowResult,
  ProfileSummary,
  ProfileSyncOptions,
  ProfileSyncResult,
} from "./core/profile-types.js";
export { listProfiles, showProfile, syncProfile } from "./core/profiles.js";
export {
  listReceipts,
  type ReceiptListOptions,
  type ReceiptListResult,
  type ReceiptNamespace,
  type ReceiptRecord,
  type ReceiptRetireEntry,
  type ReceiptRetireOptions,
  type ReceiptRetireResult,
  type ReceiptState,
  retireReceipts,
} from "./core/receipt-retire.js";
export { planSync, sync } from "./core/reconciliation.js";
export type {
  SyncChange,
  SyncOptions,
  SyncPlan,
  SyncResult,
  SyncScopePlan,
} from "./core/reconciliation-types.js";
export { resolveSelection } from "./core/resolution.js";
export {
  type Diagnostic,
  ExitCode,
  JSON_SCHEMA_VERSION,
  makeResult,
  type ResultEnvelope,
  type ResultOptions,
} from "./core/result.js";
export {
  type RetiredMiseChange,
  type RetiredMiseResult,
  type RetireMiseOptions,
  RetireMiseSkillTasksCommand,
  retireMiseSkillTasks,
  retireMiseText,
} from "./core/retired-mise.js";
export {
  adoptRoot,
  type RootAdoptEntry,
  type RootAdoptOptions,
  type RootAdoptResult,
} from "./core/root-cutover.js";
export type {
  DiscoveryOptions,
  ExcludedBinding,
  PackSelection,
  RegistryOptions,
  RegistrySelection,
  Resolution,
  ResolvedBinding,
  ResolvedPack,
  ResolvedScope,
  ResolveOptions,
  ScopeDiscovery,
  ScopeLocation,
  ScopeName,
  SkillOrigin,
  SkillSelection,
  SkillsManifest,
  WriteScope,
} from "./core/selection.js";
export type {
  SelectionChange,
  SelectionKind,
  SelectionOptions,
  SelectionResult,
} from "./core/selection-command-types.js";
export {
  disableSelection,
  enableSelection,
  initScope,
  setInheritance,
} from "./core/selection-commands.js";
export {
  readSelectionManifest,
  type SelectionManifestSnapshot,
  SelectionManifestWriteError,
  writeSelectionManifest,
} from "./core/selection-manifest.js";
export {
  type DerivedSetDeclaration,
  derivedSetName,
  readSetOrigin,
  SET_ORIGIN_FILE,
  type SetOrigin,
} from "./core/set-origin.js";
export {
  addSetSkills,
  type CreateSetOptions,
  createSet,
  listSets,
  removeSetSkills,
  showSet,
} from "./core/sets.js";
export {
  type AcquiredSkillSource,
  type AcquisitionSourceInfo,
  acquireSkillSource,
  addSkillFromSource,
  type GitRunner,
  type GitRunnerCall,
  importSkillFromSource,
  parseSourceLocation,
  provisionalSkillName,
  releaseAcquired,
  resolveTreeLocation,
  type SkillAcquisitionOptions,
  type SkillActivationSummary,
  type SkillAddData,
  type SkillAddOptions,
  type SkillImportData,
  type SourceLocation,
  type TreeResolution,
} from "./core/skill-acquisition.js";
export {
  graphHealth,
  type SkillContextEntry,
  type SkillContextState,
  type SkillContextStatus,
  type SkillGraphContextInfo,
  type SkillGraphContextKind,
  type SkillGraphData,
  type SkillGraphEdge,
  type SkillGraphEdgeKind,
  type SkillGraphFocus,
  type SkillGraphHealth,
  type SkillGraphNode,
  type SkillGraphNodeKind,
  type SkillGraphOptions,
  type SkillGraphSummary,
  skillGraph,
} from "./core/skill-graph.js";
export {
  contextSkillGraph,
  focusGraph,
  listGraphContexts,
  parseContextSpec,
  type SkillGraphContextOptions,
} from "./core/skill-graph-context.js";
export { renderSkillGraphHtml, type SkillGraphHtmlOptions } from "./core/skill-graph-html.js";
export {
  type SkillGraphServeOptions,
  startSkillGraphServer,
} from "./core/skill-graph-serve.js";
export {
  linkSourceIndexPath,
  type RefreshLint,
  type RefreshReason,
  type RefreshRecord,
  type RefreshState,
  refreshSources,
  type SourceRefreshOptions,
  type SourceRefreshResult,
  type SubmoduleDrift,
} from "./core/source-refresh.js";
export { inspectVendorStatus, listVendorSources, showVendorSource } from "./core/vendor-inspect.js";
export { syncVendorSources } from "./core/vendor-sync.js";
export type {
  VendorChange,
  VendorCheckout,
  VendorOptions,
  VendorProvenance,
  VendorProvenanceInput,
  VendorSkillStatus,
  VendorSource,
  VendorSourceListResult,
  VendorSourceResolution,
  VendorSourceShowResult,
  VendorSourceSkill,
  VendorSourcesManifest,
  VendorStatusResult,
  VendorSyncOptions,
  VendorSyncResult,
} from "./core/vendor-types.js";
export {
  resolveVolumeUuid,
  setVolumeResolver,
  type VolumeSources,
  volumeUuid,
} from "./core/volume-identity.js";
export { VERSION } from "./version.js";
