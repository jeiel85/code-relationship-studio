# IPC Contract Draft

## Envelope

```ts
interface RequestEnvelope<T> {
  protocolVersion: 1;
  requestId: string;
  workspaceId?: string;
  cancellationId?: string;
  payload: T;
}

interface ResponseEnvelope<T> {
  protocolVersion: 1;
  requestId: string;
  ok: boolean;
  payload?: T;
  error?: { code: string; message: string; retryable: boolean };
}
```

## Analysis Events

```ts
type AnalysisEvent =
  | { type: 'index/started'; jobId: string; mode: 'full' | 'incremental' }
  | { type: 'index/progress'; jobId: string; completed: number; total?: number; phase: string }
  | { type: 'index/patch'; jobId: string; patch: GraphPatch }
  | { type: 'index/completed'; jobId: string; snapshotVersion: string }
  | { type: 'index/failed'; jobId: string; errorCode: string };
```

## Graph Patch

```ts
interface GraphPatch {
  baseVersion: string;
  nextVersion: string;
  addNodes: CanonicalGraphNode[];
  updateNodes: CanonicalGraphNode[];
  removeNodeIds: string[];
  addEdges: CanonicalGraphEdge[];
  updateEdges: CanonicalGraphEdge[];
  removeEdgeIds: string[];
}
```
