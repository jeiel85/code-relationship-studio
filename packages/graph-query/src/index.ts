import * as fs from 'node:fs';
import * as path from 'node:path';
import { CanonicalGraphSnapshotSchema, type GraphPatch } from '@product/analysis-contract';
import type {
  CanonicalGraphSnapshot,
  CanonicalGraphNode,
  CanonicalGraphEdge,
  CanonicalEdgeKind,
} from '@product/graph-domain';

export type GraphFilterOperator = 'equals' | 'includes' | 'startsWith' | 'endsWith' | 'matches';

export interface GraphFilter {
  field: string;
  op: GraphFilterOperator;
  value: unknown;
}

export type NeighborhoodDirection = 'in' | 'out' | 'both';

export interface NeighborhoodOptions {
  depth: number;
  direction?: NeighborhoodDirection;
  edgeKinds?: readonly CanonicalEdgeKind[];
}

export interface NeighborhoodResult {
  nodes: CanonicalGraphNode[];
  edges: CanonicalGraphEdge[];
}

export interface BoundedPathOptions {
  maxDepth: number;
  maxPaths: number;
  /** Wall-clock budget for the search (GOAL 8: "path node limit와 timeout 처리"). A branchy
   * graph with no path between the two nodes can force the DFS to explore many dead ends
   * even with maxDepth/maxPaths capping the *results* — this caps the *work*. */
  timeoutMs?: number;
}

export interface GraphPath {
  nodeIds: string[];
  edgeIds: string[];
}

export interface BoundedPathResult {
  paths: GraphPath[];
  timedOut: boolean;
}

function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function fieldValue(node: CanonicalGraphNode, field: string): unknown {
  if (field.startsWith('metadata.')) return node.metadata[field.slice('metadata.'.length)];
  switch (field) {
    case 'id':
      return node.id;
    case 'kind':
      return node.kind;
    case 'name':
      return node.name;
    case 'qualifiedName':
      return node.qualifiedName;
    case 'language':
      return node.language;
    default:
      return undefined;
  }
}

function matchesFilter(node: CanonicalGraphNode, filter: GraphFilter): boolean {
  const actual = fieldValue(node, filter.field);
  if (actual === undefined) return false;
  const actualStr = String(actual);
  const expectedStr = String(filter.value);
  switch (filter.op) {
    case 'equals':
      return actual === filter.value;
    case 'includes':
      return actualStr.includes(expectedStr);
    case 'startsWith':
      return actualStr.startsWith(expectedStr);
    case 'endsWith':
      return actualStr.endsWith(expectedStr);
    case 'matches':
      try {
        return new RegExp(expectedStr).test(actualStr);
      } catch {
        // Malformed user-supplied pattern (e.g. from a live search box) — no match, not a crash.
        return false;
      }
    default:
      return false;
  }
}

/**
 * In-memory query layer over a single `CanonicalGraphSnapshot`. Pure and deterministic:
 * every method returns node/edge arrays sorted by id so identical inputs always produce
 * identical output ordering (04_goal_implementation_plan.md GOAL 3 exit criterion).
 */
export class CanonicalGraphIndex {
  private readonly nodeById = new Map<string, CanonicalGraphNode>();
  private readonly edgeById = new Map<string, CanonicalGraphEdge>();
  private readonly outgoing = new Map<string, CanonicalGraphEdge[]>();
  private readonly incoming = new Map<string, CanonicalGraphEdge[]>();

  constructor(readonly snapshot: CanonicalGraphSnapshot) {
    for (const node of snapshot.nodes) {
      this.nodeById.set(node.id, node);
    }
    for (const edge of snapshot.edges) {
      this.edgeById.set(edge.id, edge);
      this.pushInto(this.outgoing, edge.sourceId, edge);
      this.pushInto(this.incoming, edge.targetId, edge);
      if (edge.direction === 'undirected') {
        this.pushInto(this.outgoing, edge.targetId, edge);
        this.pushInto(this.incoming, edge.sourceId, edge);
      }
    }
  }

  private pushInto(map: Map<string, CanonicalGraphEdge[]>, key: string, edge: CanonicalGraphEdge): void {
    const list = map.get(key);
    if (list) list.push(edge);
    else map.set(key, [edge]);
  }

  getNode(nodeId: string): CanonicalGraphNode | undefined {
    return this.nodeById.get(nodeId);
  }

  outgoingEdges(nodeId: string, edgeKinds?: readonly CanonicalEdgeKind[]): CanonicalGraphEdge[] {
    const edges = this.outgoing.get(nodeId) ?? [];
    const filtered = edgeKinds ? edges.filter((e) => edgeKinds.includes(e.kind)) : edges.slice();
    return filtered.sort(byId);
  }

  incomingEdges(nodeId: string, edgeKinds?: readonly CanonicalEdgeKind[]): CanonicalGraphEdge[] {
    const edges = this.incoming.get(nodeId) ?? [];
    const filtered = edgeKinds ? edges.filter((e) => edgeKinds.includes(e.kind)) : edges.slice();
    return filtered.sort(byId);
  }

  /** BFS up to `depth` hops. `depth: 1` returns direct neighbors only, `depth: 2` neighbors-of-neighbors, etc. */
  neighborhood(nodeId: string, options: NeighborhoodOptions): NeighborhoodResult {
    const direction = options.direction ?? 'both';
    const root = this.nodeById.get(nodeId);
    if (!root || options.depth < 1) return { nodes: [], edges: [] };

    const visitedNodeIds = new Set<string>([nodeId]);
    const visitedEdgeIds = new Set<string>();
    let frontier = [nodeId];

    for (let hop = 0; hop < options.depth && frontier.length > 0; hop++) {
      const next: string[] = [];
      for (const currentId of frontier) {
        const candidateEdges: CanonicalGraphEdge[] = [];
        if (direction === 'out' || direction === 'both') candidateEdges.push(...this.outgoingEdges(currentId, options.edgeKinds));
        if (direction === 'in' || direction === 'both') candidateEdges.push(...this.incomingEdges(currentId, options.edgeKinds));

        for (const edge of candidateEdges) {
          visitedEdgeIds.add(edge.id);
          const otherId = edge.sourceId === currentId ? edge.targetId : edge.sourceId;
          if (!visitedNodeIds.has(otherId) && this.nodeById.has(otherId)) {
            visitedNodeIds.add(otherId);
            next.push(otherId);
          }
        }
      }
      frontier = next;
    }

    visitedNodeIds.delete(nodeId);
    const nodes = [...visitedNodeIds].map((id) => this.nodeById.get(id)!).sort(byId);
    const edges = [...visitedEdgeIds].map((id) => this.edgeById.get(id)!).sort(byId);
    return { nodes, edges };
  }

  /** Enumerates simple paths (no repeated nodes) up to `maxDepth` edges, capped at `maxPaths`,
   * within `timeoutMs` wall-clock time. */
  boundedPath(fromId: string, toId: string, options: BoundedPathOptions): BoundedPathResult {
    if (!this.nodeById.has(fromId) || !this.nodeById.has(toId)) return { paths: [], timedOut: false };

    const deadline = Date.now() + (options.timeoutMs ?? 2000);
    const results: GraphPath[] = [];
    const visiting = new Set<string>([fromId]);
    let timedOut = false;
    let stepCount = 0;
    const TIME_CHECK_INTERVAL = 256;

    const walk = (currentId: string, nodeIds: string[], edgeIds: string[]): void => {
      if (timedOut || results.length >= options.maxPaths) return;
      if (++stepCount % TIME_CHECK_INTERVAL === 0 && Date.now() > deadline) {
        timedOut = true;
        return;
      }
      if (currentId === toId) {
        results.push({ nodeIds: [...nodeIds], edgeIds: [...edgeIds] });
        return;
      }
      if (nodeIds.length - 1 >= options.maxDepth) return;

      for (const edge of this.outgoingEdges(currentId)) {
        if (timedOut || results.length >= options.maxPaths) return;
        const nextId = edge.targetId;
        if (visiting.has(nextId)) continue;
        visiting.add(nextId);
        nodeIds.push(nextId);
        edgeIds.push(edge.id);
        walk(nextId, nodeIds, edgeIds);
        edgeIds.pop();
        nodeIds.pop();
        visiting.delete(nextId);
      }
    };

    walk(fromId, [fromId], []);
    const paths = results
      .slice()
      .sort((a, b) => a.nodeIds.length - b.nodeIds.length || a.nodeIds.join(',').localeCompare(b.nodeIds.join(',')))
      .slice(0, options.maxPaths);
    return { paths, timedOut };
  }

  filterNodes(filters: readonly GraphFilter[]): CanonicalGraphNode[] {
    return this.snapshot.nodes.filter((node) => filters.every((f) => matchesFilter(node, f))).sort(byId);
  }
}

/**
 * Computes a `GraphPatch` between two snapshots of the same workspace (GOAL 7:
 * "graph patch protocol", "stale relation removal"). A node/edge counts as "updated"
 * (not just re-added) when its id is unchanged but its serialized content differs —
 * canonical ids are content-derived (04_graph_domain_model.md §6), so this only fires on
 * genuine field changes (location, language, evidence, ...), not on incidental re-ordering
 * of the same facts, since our own mapping code produces field order deterministically.
 */
export function diffCanonicalGraphs(base: CanonicalGraphSnapshot, next: CanonicalGraphSnapshot): GraphPatch {
  const baseNodesById = new Map(base.nodes.map((n) => [n.id, n]));
  const nextNodesById = new Map(next.nodes.map((n) => [n.id, n]));
  const baseEdgesById = new Map(base.edges.map((e) => [e.id, e]));
  const nextEdgesById = new Map(next.edges.map((e) => [e.id, e]));

  const addNodes: CanonicalGraphNode[] = [];
  const updateNodes: CanonicalGraphNode[] = [];
  for (const [id, node] of nextNodesById) {
    const baseNode = baseNodesById.get(id);
    if (!baseNode) addNodes.push(node);
    else if (JSON.stringify(baseNode) !== JSON.stringify(node)) updateNodes.push(node);
  }
  const removeNodeIds = [...baseNodesById.keys()].filter((id) => !nextNodesById.has(id));

  const addEdges: CanonicalGraphEdge[] = [];
  const updateEdges: CanonicalGraphEdge[] = [];
  for (const [id, edge] of nextEdgesById) {
    const baseEdge = baseEdgesById.get(id);
    if (!baseEdge) addEdges.push(edge);
    else if (JSON.stringify(baseEdge) !== JSON.stringify(edge)) updateEdges.push(edge);
  }
  const removeEdgeIds = [...baseEdgesById.keys()].filter((id) => !nextEdgesById.has(id));

  return {
    baseVersion: base.generatedAt,
    nextVersion: next.generatedAt,
    addNodes: addNodes.sort(byId),
    updateNodes: updateNodes.sort(byId),
    removeNodeIds: removeNodeIds.sort(),
    addEdges: addEdges.sort(byId),
    updateEdges: updateEdges.sort(byId),
    removeEdgeIds: removeEdgeIds.sort(),
  };
}

export interface ProjectionCacheKey {
  workspaceId: string;
  schemaVersion: number;
  engineVersion: string;
}

export type ProjectionCacheLoadResult =
  | { status: 'hit'; snapshot: CanonicalGraphSnapshot }
  | { status: 'miss'; reason: string };

/**
 * Persists a `CanonicalGraphSnapshot` to a single JSON file per workspace. Any mismatch
 * (missing file, corrupt JSON, schema validation failure, schema/engine version drift)
 * is reported as a `miss` — never thrown — so callers can safely fall back to a full
 * re-index (03_system_architecture.md §6: "cache corruption: cache 격리 후 재인덱싱").
 */
export class ProjectionCacheStore {
  constructor(private readonly cacheDir: string) {}

  private cachePath(workspaceId: string): string {
    return path.join(this.cacheDir, `${workspaceId}.json`);
  }

  save(snapshot: CanonicalGraphSnapshot): void {
    fs.mkdirSync(this.cacheDir, { recursive: true });
    fs.writeFileSync(this.cachePath(snapshot.workspaceId), JSON.stringify(snapshot), 'utf8');
  }

  load(key: ProjectionCacheKey): ProjectionCacheLoadResult {
    let raw: string;
    try {
      raw = fs.readFileSync(this.cachePath(key.workspaceId), 'utf8');
    } catch {
      return { status: 'miss', reason: 'cache-file-missing' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: 'miss', reason: 'cache-file-corrupt-json' };
    }

    const result = CanonicalGraphSnapshotSchema.safeParse(parsed);
    if (!result.success) return { status: 'miss', reason: 'cache-file-schema-invalid' };

    const snapshot = result.data as CanonicalGraphSnapshot;
    if (snapshot.schemaVersion !== key.schemaVersion) return { status: 'miss', reason: 'schema-version-mismatch' };
    if (snapshot.engine.version !== key.engineVersion) return { status: 'miss', reason: 'engine-version-mismatch' };

    return { status: 'hit', snapshot };
  }

  clear(workspaceId: string): void {
    fs.rmSync(this.cachePath(workspaceId), { force: true });
  }
}
