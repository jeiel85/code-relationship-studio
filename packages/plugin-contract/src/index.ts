import { z } from 'zod';
import { CanonicalNodeKindSchema, CanonicalEdgeKindSchema, ResolutionStatusSchema, SourceRangeSchema } from '@product/analysis-contract';

/** 08_plugin_and_extension_model.md §4 — declared, not enforced by a real OS sandbox (a plain
 * Node process can't guarantee one); used for transparency and policy checks only. */
export const PLUGIN_CAPABILITIES = ['workspace.readSource', 'graph.emitSymbols', 'graph.emitRelations'] as const;
export type PluginCapability = (typeof PLUGIN_CAPABILITIES)[number];

export const PluginManifestSchema = z.object({
  id: z.string().min(1),
  version: z.string().min(1),
  capabilities: z.array(z.enum(PLUGIN_CAPABILITIES)),
  network: z.boolean(),
  exec: z.boolean(),
  writeWorkspace: z.boolean(),
});
export type PluginManifest = z.infer<typeof PluginManifestSchema>;

/**
 * Product Plugin API (08_plugin_and_extension_model.md §6): what an Analyzer Plugin emits.
 * Deliberately simpler than `CanonicalGraphNode`/`CanonicalGraphEdge` — a plugin references
 * its own symbols by a *plugin-local* id (unique only within one analysis run, e.g.
 * `"<filePath>#<name>:<kind>"`), not a content hash. `@product/plugin-host`'s adapter computes
 * the real canonical id, mirroring how `@product/codegraphy-adapter` hashes upstream's raw
 * ids (04_graph_domain_model.md §6) — this keeps id-hashing in one place instead of asking
 * every plugin author to reimplement it.
 */
export const PluginEmittedSymbolSchema = z.object({
  id: z.string().min(1),
  kind: CanonicalNodeKindSchema,
  name: z.string().min(1),
  filePath: z.string().min(1),
  language: z.string().optional(),
  location: SourceRangeSchema.optional(),
  /** Plugin-local id of the containing symbol (module/class/form/...), if any. */
  parentId: z.string().optional(),
  /** Free-form provenance, e.g. the original VB6 construct name ("Form", "UserControl",
   * "Declare") when the closest CanonicalNodeKind loses that detail. */
  metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type PluginEmittedSymbol = z.infer<typeof PluginEmittedSymbolSchema>;

export const PluginEmittedRelationSchema = z.object({
  kind: CanonicalEdgeKindSchema,
  fromId: z.string().min(1),
  /** Absent when the plugin could not resolve the target at all (e.g. an unrecognized
   * identifier) — the adapter maps this to `unresolved` regardless of `status`. */
  toId: z.string().optional(),
  status: ResolutionStatusSchema,
  reasonCode: z.string().min(1),
  source: SourceRangeSchema.optional(),
  expression: z.string().optional(),
});
export type PluginEmittedRelation = z.infer<typeof PluginEmittedRelationSchema>;

export const PluginAnalysisResultSchema = z.object({
  symbols: z.array(PluginEmittedSymbolSchema),
  relations: z.array(PluginEmittedRelationSchema),
});
export type PluginAnalysisResult = z.infer<typeof PluginAnalysisResultSchema>;

/** Plugin Host process IPC (03_system_architecture.md §4: discriminated union, request id,
 * schema-validated both sides) — mirrors the Analysis Utility Process message shape. */
export const PluginHostRequestSchema = z.object({
  type: z.literal('analyze'),
  jobId: z.string().min(1),
  pluginId: z.string().min(1),
  workspaceRoot: z.string().min(1),
  /** Workspace-relative, posix-separated paths the plugin should analyze. */
  filePaths: z.array(z.string()),
});
export type PluginHostRequest = z.infer<typeof PluginHostRequestSchema>;

export const PluginHostResponseSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('analyze/completed'), jobId: z.string(), result: PluginAnalysisResultSchema }),
  z.object({ type: z.literal('analyze/failed'), jobId: z.string(), errorMessage: z.string() }),
]);
export type PluginHostResponse = z.infer<typeof PluginHostResponseSchema>;

/** 08_plugin_and_extension_model.md §7 — the file extensions the built-in VB6 analyzer plugin
 * recognizes. Exported here (not just in plugin-host) so the main process can decide which
 * files are worth sending to the plugin host without depending on plugin-host's parsing logic. */
export const VB6_FILE_EXTENSIONS = ['.vbp', '.vbw', '.bas', '.cls', '.frm', '.ctl'] as const;

export const VB6_PLUGIN_MANIFEST: PluginManifest = {
  id: 'product.plugin.vb6',
  version: '1.0.0',
  capabilities: ['workspace.readSource', 'graph.emitSymbols', 'graph.emitRelations'],
  network: false,
  exec: false,
  writeWorkspace: false,
};
