import { describe, expect, it } from 'vitest';
import type { CanonicalGraphSnapshot, CanonicalGraphNode, CanonicalGraphEdge } from '@product/graph-domain';
import { diffCanonicalGraphs } from '../src/index';

function node(id: string, overrides: Partial<CanonicalGraphNode> = {}): CanonicalGraphNode {
  return { id, kind: 'function', name: id, sourceIds: [], metadata: {}, ...overrides };
}

function edge(id: string, sourceId: string, targetId: string, overrides: Partial<CanonicalGraphEdge> = {}): CanonicalGraphEdge {
  return {
    id,
    kind: 'calls',
    sourceId,
    targetId,
    direction: 'directed',
    confidence: { status: 'inferred', reasonCode: 'TEST' },
    evidence: [],
    metadata: {},
    ...overrides,
  };
}

function snapshot(generatedAt: string, nodes: CanonicalGraphNode[], edges: CanonicalGraphEdge[]): CanonicalGraphSnapshot {
  return {
    schemaVersion: 1,
    workspaceId: 'ws-test',
    generatedAt,
    engine: { id: 'test-engine', version: '0.0.0' },
    nodes,
    edges,
  };
}

describe('diffCanonicalGraphs', () => {
  it('reports newly added nodes and edges', () => {
    const base = snapshot('t0', [node('A')], []);
    const next = snapshot('t1', [node('A'), node('B')], [edge('e1', 'A', 'B')]);

    const patch = diffCanonicalGraphs(base, next);
    expect(patch.baseVersion).toBe('t0');
    expect(patch.nextVersion).toBe('t1');
    expect(patch.addNodes.map((n) => n.id)).toEqual(['B']);
    expect(patch.addEdges.map((e) => e.id)).toEqual(['e1']);
    expect(patch.updateNodes).toEqual([]);
    expect(patch.removeNodeIds).toEqual([]);
  });

  it('reports removed nodes and edges so stale relations never linger', () => {
    const base = snapshot('t0', [node('A'), node('B')], [edge('e1', 'A', 'B')]);
    const next = snapshot('t1', [node('A')], []);

    const patch = diffCanonicalGraphs(base, next);
    expect(patch.removeNodeIds).toEqual(['B']);
    expect(patch.removeEdgeIds).toEqual(['e1']);
    expect(patch.addNodes).toEqual([]);
    expect(patch.addEdges).toEqual([]);
  });

  it('reports a node as updated (not add+remove) when its id is unchanged but content differs', () => {
    const base = snapshot('t0', [node('A', { name: 'oldName' })], []);
    const next = snapshot('t1', [node('A', { name: 'newName' })], []);

    const patch = diffCanonicalGraphs(base, next);
    expect(patch.updateNodes.map((n) => n.name)).toEqual(['newName']);
    expect(patch.addNodes).toEqual([]);
    expect(patch.removeNodeIds).toEqual([]);
  });

  it('reports nothing when the two snapshots are identical apart from timestamps', () => {
    const nodes = [node('A'), node('B')];
    const edges = [edge('e1', 'A', 'B')];
    const base = snapshot('t0', nodes, edges);
    const next = snapshot('t1', nodes, edges);

    const patch = diffCanonicalGraphs(base, next);
    expect(patch.addNodes).toEqual([]);
    expect(patch.updateNodes).toEqual([]);
    expect(patch.removeNodeIds).toEqual([]);
    expect(patch.addEdges).toEqual([]);
    expect(patch.updateEdges).toEqual([]);
    expect(patch.removeEdgeIds).toEqual([]);
  });
});
