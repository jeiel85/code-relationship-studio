import { z } from 'zod';

// Source Range Schemas
export const SourcePositionSchema = z.object({
  line: z.number().int().nonnegative(),
  column: z.number().int().nonnegative(),
});

export const SourceRangeSchema = z.object({
  path: z.string(),
  start: SourcePositionSchema,
  end: SourcePositionSchema,
});

// Canonical Graph schemas matching the packages/graph-domain
export const CanonicalNodeKindSchema = z.enum([
  'workspace',
  'directory',
  'package',
  'namespace',
  'module',
  'file',
  'class',
  'interface',
  'struct',
  'enum',
  'typeAlias',
  'function',
  'method',
  'constructor',
  'property',
  'field',
  'variable',
  'constant',
  'parameter',
  'test',
  'externalPackage',
  'unknown',
]);

export const CanonicalEdgeKindSchema = z.enum([
  'contains',
  'imports',
  'typeImports',
  'calls',
  'references',
  'reads',
  'writes',
  'inherits',
  'implements',
  'overrides',
  'instantiates',
  'returns',
  'typeOf',
  'tests',
  'dependsOn',
  'aliases',
  'unresolved',
]);

export const ResolutionStatusSchema = z.enum([
  'exact',
  'inferred',
  'heuristic',
  'ambiguous',
  'unresolved',
]);

export const RelationConfidenceSchema = z.object({
  status: ResolutionStatusSchema,
  score: z.number().optional(),
  reasonCode: z.string(),
});

export const RelationEvidenceSchema = z.object({
  id: z.string(),
  analyzerId: z.string(),
  analyzerVersion: z.string().optional(),
  source: SourceRangeSchema,
  target: SourceRangeSchema.optional(),
  expression: z.string().optional(),
  resolutionReason: z.string(),
});

export const CanonicalGraphNodeSchema = z.object({
  id: z.string(),
  kind: CanonicalNodeKindSchema,
  name: z.string(),
  qualifiedName: z.string().optional(),
  language: z.string().optional(),
  location: SourceRangeSchema.optional(),
  parentId: z.string().optional(),
  sourceIds: z.array(
    z.object({
      provider: z.string(),
      id: z.string(),
    })
  ),
  metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

export const CanonicalGraphEdgeSchema = z.object({
  id: z.string(),
  kind: CanonicalEdgeKindSchema,
  sourceId: z.string(),
  targetId: z.string(),
  direction: z.enum(['directed', 'undirected']),
  confidence: RelationConfidenceSchema,
  evidence: z.array(RelationEvidenceSchema),
  rawKind: z.string().optional(),
  metadata: z.record(z.union([z.string(), z.number(), z.boolean(), z.null()])),
});

// Canonical Graph Snapshot Schema (matches packages/graph-domain CanonicalGraphSnapshot
// and schemas/graph-model.schema.json)
export const CanonicalGraphSnapshotSchema = z.object({
  schemaVersion: z.number().int(),
  workspaceId: z.string(),
  generatedAt: z.string(),
  engine: z.object({
    id: z.string(),
    version: z.string(),
  }),
  nodes: z.array(CanonicalGraphNodeSchema),
  edges: z.array(CanonicalGraphEdgeSchema),
});

export type CanonicalGraphSnapshot = z.infer<typeof CanonicalGraphSnapshotSchema>;

// Graph Patch Schema
export const GraphPatchSchema = z.object({
  baseVersion: z.string(),
  nextVersion: z.string(),
  addNodes: z.array(CanonicalGraphNodeSchema),
  updateNodes: z.array(CanonicalGraphNodeSchema),
  removeNodeIds: z.array(z.string()),
  addEdges: z.array(CanonicalGraphEdgeSchema),
  updateEdges: z.array(CanonicalGraphEdgeSchema),
  removeEdgeIds: z.array(z.string()),
});

export type GraphPatch = z.infer<typeof GraphPatchSchema>;

// IPC Envelopes
export const RequestEnvelopeSchema = z.object({
  protocolVersion: z.literal(1),
  requestId: z.string(),
  workspaceId: z.string().optional(),
  cancellationId: z.string().optional(),
  payload: z.any(),
});

export const ResponseEnvelopeSchema = z.object({
  protocolVersion: z.literal(1),
  requestId: z.string(),
  ok: z.boolean(),
  payload: z.any().optional(),
  error: z
    .object({
      code: z.string(),
      message: z.string(),
      retryable: z.boolean(),
    })
    .optional(),
});

// Discriminated Request payloads
export const WorkspaceOpenPayloadSchema = z.object({
  type: z.literal('workspace/open'),
  path: z.string(),
});

export const IndexStartPayloadSchema = z.object({
  type: z.literal('index/start'),
  workspaceId: z.string(),
  mode: z.enum(['full', 'incremental']),
});

export const GraphNeighborhoodPayloadSchema = z.object({
  type: z.literal('graph/neighborhood'),
  nodeId: z.string(),
  depth: z.number().int().positive(),
});

export const FileReadPayloadSchema = z.object({
  type: z.literal('file/read'),
  path: z.string(),
});

export const FileWritePayloadSchema = z.object({
  type: z.literal('file/write'),
  path: z.string(),
  expectedDiskVersion: z.object({
    size: z.number().int(),
    mtimeNs: z.string(),
    hash: z.string().optional(),
  }),
  content: z.string(),
  encoding: z.enum(['utf8', 'utf8-bom']),
  newline: z.enum(['lf', 'crlf']),
});

export const DesktopRequestPayloadSchema = z.discriminatedUnion('type', [
  WorkspaceOpenPayloadSchema,
  IndexStartPayloadSchema,
  GraphNeighborhoodPayloadSchema,
  FileReadPayloadSchema,
  FileWritePayloadSchema,
]);

export type DesktopRequestPayload = z.infer<typeof DesktopRequestPayloadSchema>;
