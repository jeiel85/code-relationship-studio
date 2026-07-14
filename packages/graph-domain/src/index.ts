export type CanonicalNodeKind =
  | 'workspace'
  | 'directory'
  | 'package'
  | 'namespace'
  | 'module'
  | 'file'
  | 'class'
  | 'interface'
  | 'struct'
  | 'enum'
  | 'typeAlias'
  | 'function'
  | 'method'
  | 'constructor'
  | 'property'
  | 'field'
  | 'variable'
  | 'constant'
  | 'parameter'
  | 'test'
  | 'externalPackage'
  | 'unknown';

export type CanonicalEdgeKind =
  | 'contains'
  | 'imports'
  | 'typeImports'
  | 'calls'
  | 'references'
  | 'reads'
  | 'writes'
  | 'inherits'
  | 'implements'
  | 'overrides'
  | 'instantiates'
  | 'returns'
  | 'typeOf'
  | 'tests'
  | 'dependsOn'
  | 'aliases'
  | 'unresolved';

export type ResolutionStatus =
  | 'exact'
  | 'inferred'
  | 'heuristic'
  | 'ambiguous'
  | 'unresolved';

export interface RelationConfidence {
  status: ResolutionStatus;
  score?: number;
  reasonCode: string;
}

export interface SourcePosition {
  line: number; // 0-based
  column: number; // 0-based
}

export interface SourceRange {
  path: string;
  start: SourcePosition;
  end: SourcePosition;
}

export interface RelationEvidence {
  id: string;
  analyzerId: string;
  analyzerVersion?: string;
  source: SourceRange;
  target?: SourceRange;
  expression?: string;
  resolutionReason: string;
}

export interface CanonicalGraphNode {
  id: string;
  kind: CanonicalNodeKind;
  name: string;
  qualifiedName?: string;
  language?: string;
  location?: SourceRange;
  parentId?: string;
  sourceIds: Array<{ provider: string; id: string }>;
  metadata: Record<string, string | number | boolean | null>;
}

export interface CanonicalGraphEdge {
  id: string;
  kind: CanonicalEdgeKind;
  sourceId: string;
  targetId: string;
  direction: 'directed' | 'undirected';
  confidence: RelationConfidence;
  evidence: RelationEvidence[];
  rawKind?: string;
  metadata: Record<string, string | number | boolean | null>;
}

export interface CanonicalGraphSnapshot {
  schemaVersion: number;
  workspaceId: string;
  generatedAt: string;
  engine: { id: string; version: string };
  nodes: CanonicalGraphNode[];
  edges: CanonicalGraphEdge[];
}

export type WorkspaceIndexState = 'fresh' | 'stale' | 'missing';

export interface WorkspaceIndexStatus {
  workspaceRoot: string;
  state: WorkspaceIndexState;
  hasCache: boolean;
  staleReasons: string[];
  detail: string;
}
