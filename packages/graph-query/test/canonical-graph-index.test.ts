import { describe, expect, it } from 'vitest';
import type { CanonicalGraphSnapshot, CanonicalGraphNode, CanonicalGraphEdge } from '@product/graph-domain';
import { CanonicalGraphIndex } from '../src/index';

function node(id: string, kind: CanonicalGraphNode['kind'] = 'function'): CanonicalGraphNode {
  return { id, kind, name: id, sourceIds: [], metadata: {} };
}

function edge(id: string, sourceId: string, targetId: string, kind: CanonicalGraphEdge['kind'] = 'calls'): CanonicalGraphEdge {
  return {
    id,
    kind,
    sourceId,
    targetId,
    direction: 'directed',
    confidence: { status: 'inferred', reasonCode: 'TEST' },
    evidence: [],
    metadata: {},
  };
}

function snapshot(nodes: CanonicalGraphNode[], edges: CanonicalGraphEdge[]): CanonicalGraphSnapshot {
  return {
    schemaVersion: 1,
    workspaceId: 'ws-test',
    generatedAt: new Date(0).toISOString(),
    engine: { id: 'test-engine', version: '0.0.0' },
    nodes,
    edges,
  };
}

// A -> B -> C -> D (chain), plus a side branch A -> E
const CHAIN_SNAPSHOT = snapshot(
  [node('A'), node('B'), node('C'), node('D'), node('E')],
  [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'D'), edge('e4', 'A', 'E')]
);

describe('CanonicalGraphIndex neighborhood', () => {
  it('1-hop neighborhood returns only direct neighbors', () => {
    const index = new CanonicalGraphIndex(CHAIN_SNAPSHOT);
    const result = index.neighborhood('A', { depth: 1, direction: 'out' });
    expect(result.nodes.map((n) => n.id)).toEqual(['B', 'E']);
    expect(result.edges.map((e) => e.id)).toEqual(['e1', 'e4']);
  });

  it('2-hop neighborhood includes neighbors-of-neighbors', () => {
    const index = new CanonicalGraphIndex(CHAIN_SNAPSHOT);
    const result = index.neighborhood('A', { depth: 2, direction: 'out' });
    expect(result.nodes.map((n) => n.id)).toEqual(['B', 'C', 'E']);
  });

  it('incoming/outgoing edges are direction-correct', () => {
    const index = new CanonicalGraphIndex(CHAIN_SNAPSHOT);
    expect(index.outgoingEdges('A').map((e) => e.id)).toEqual(['e1', 'e4']);
    expect(index.incomingEdges('B').map((e) => e.id)).toEqual(['e1']);
    expect(index.incomingEdges('A')).toEqual([]);
  });

  it('boundedPath finds the chain path within maxDepth and respects maxPaths', () => {
    const index = new CanonicalGraphIndex(CHAIN_SNAPSHOT);
    const result = index.boundedPath('A', 'D', { maxDepth: 5, maxPaths: 10 });
    expect(result.timedOut).toBe(false);
    expect(result.paths).toHaveLength(1);
    expect(result.paths[0].nodeIds).toEqual(['A', 'B', 'C', 'D']);

    const tooShort = index.boundedPath('A', 'D', { maxDepth: 2, maxPaths: 10 });
    expect(tooShort.paths).toHaveLength(0);
  });

  it('boundedPath reports timedOut instead of hanging when the time budget is exceeded', () => {
    // A dense graph with no path to an unreachable target forces the DFS to explore many
    // dead ends — maxDepth/maxPaths cap results, not exploration work, so a wall-clock
    // budget is the only thing that reliably bounds the search itself.
    const denseNodes = Array.from({ length: 12 }, (_, i) => node(`d${i}`));
    const denseEdges: CanonicalGraphEdge[] = [];
    for (let i = 0; i < denseNodes.length; i++) {
      for (let j = 0; j < denseNodes.length; j++) {
        if (i !== j) denseEdges.push(edge(`d${i}-d${j}`, `d${i}`, `d${j}`));
      }
    }
    denseNodes.push(node('unreachable'));
    const denseSnapshot = snapshot(denseNodes, denseEdges);
    const index = new CanonicalGraphIndex(denseSnapshot);

    const result = index.boundedPath('d0', 'unreachable', { maxDepth: 11, maxPaths: 1000, timeoutMs: 1 });
    expect(result.timedOut).toBe(true);
    expect(result.paths).toEqual([]);
  });

  it('filterNodes matches by kind and name', () => {
    const mixed = snapshot(
      [node('f1', 'function'), node('c1', 'class'), node('f2', 'function')],
      []
    );
    const index = new CanonicalGraphIndex(mixed);
    const functions = index.filterNodes([{ field: 'kind', op: 'equals', value: 'function' }]);
    expect(functions.map((n) => n.id)).toEqual(['f1', 'f2']);
  });

  it('is deterministic: repeated queries on the same snapshot return identical results', () => {
    const index = new CanonicalGraphIndex(CHAIN_SNAPSHOT);
    const first = index.neighborhood('A', { depth: 2 });
    const second = index.neighborhood('A', { depth: 2 });
    expect(first).toEqual(second);

    const path1 = index.boundedPath('A', 'D', { maxDepth: 5, maxPaths: 10 });
    const path2 = index.boundedPath('A', 'D', { maxDepth: 5, maxPaths: 10 });
    expect(path1).toEqual(path2);
  });
});

describe('CanonicalGraphIndex performance (10,000 node synthetic graph)', () => {
  function buildSyntheticSnapshot(nodeCount: number): CanonicalGraphSnapshot {
    const nodes: CanonicalGraphNode[] = [];
    const edges: CanonicalGraphEdge[] = [];
    for (let i = 0; i < nodeCount; i++) {
      nodes.push(node(`n${i}`));
      if (i > 0) edges.push(edge(`chain-${i}`, `n${i - 1}`, `n${i}`));
      // add branching edges so neighborhoods aren't a trivial single-file line
      if (i > 3) edges.push(edge(`branch-${i}`, `n${i - 3}`, `n${i}`));
    }
    return snapshot(nodes, edges);
  }

  it('answers a 2-hop neighborhood query on 10,000 nodes within budget', () => {
    // No numeric threshold is specified in 11_goal_implementation_plan.md GOAL 3 — this
    // budget is our own engineering gate for an in-memory, adjacency-indexed BFS.
    const BUDGET_MS = 200;
    const large = buildSyntheticSnapshot(10_000);
    const index = new CanonicalGraphIndex(large);

    const start = performance.now();
    const result = index.neighborhood('n5000', { depth: 2 });
    const elapsed = performance.now() - start;

    expect(result.nodes.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });

  it('answers a bounded path query on 10,000 nodes within budget', () => {
    const BUDGET_MS = 500;
    const large = buildSyntheticSnapshot(10_000);
    const index = new CanonicalGraphIndex(large);

    const start = performance.now();
    const result = index.boundedPath('n0', 'n20', { maxDepth: 25, maxPaths: 5 });
    const elapsed = performance.now() - start;

    expect(result.paths.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
