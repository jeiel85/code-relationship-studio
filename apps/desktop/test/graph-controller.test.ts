import { describe, expect, it } from 'vitest';
import { truncateNeighborhood, mergeCanonicalGraph, buildPluginOnlySnapshot } from '../src/main/graph';
import type { CanonicalGraphNode, CanonicalGraphEdge, CanonicalGraphSnapshot } from '@product/graph-domain';

function node(id: string): CanonicalGraphNode {
  return { id, kind: 'function', name: id, sourceIds: [], metadata: {} };
}
function edge(id: string, sourceId: string, targetId: string): CanonicalGraphEdge {
  return {
    id,
    kind: 'calls',
    sourceId,
    targetId,
    direction: 'directed',
    confidence: { status: 'inferred', reasonCode: 'TEST' },
    evidence: [],
    metadata: {},
  };
}

describe('truncateNeighborhood (GOAL 8 impact mode node limit)', () => {
  it('passes a neighborhood through unchanged when it is within the limit', () => {
    const neighborhood = { nodes: [node('a'), node('b')], edges: [edge('e1', 'focus', 'a')] };
    expect(truncateNeighborhood('focus', neighborhood, 5)).toEqual(neighborhood);
  });

  it('truncates nodes to the limit and drops edges that would dangle', () => {
    const neighborhood = {
      nodes: [node('a'), node('b'), node('c')],
      edges: [edge('e1', 'focus', 'a'), edge('e2', 'a', 'b'), edge('e3', 'b', 'c')],
    };

    const truncated = truncateNeighborhood('focus', neighborhood, 2);

    expect(truncated.nodes.map((n) => n.id)).toEqual(['a', 'b']);
    // e3 touches 'c', which was truncated away — it must not dangle in the result.
    expect(truncated.edges.map((e) => e.id).sort()).toEqual(['e1', 'e2']);
  });

  it('keeps edges between the focus node and surviving nodes', () => {
    const neighborhood = { nodes: [node('a')], edges: [edge('e1', 'focus', 'a')] };
    const truncated = truncateNeighborhood('focus', neighborhood, 1);
    expect(truncated.edges).toHaveLength(1);
  });
});

function snapshot(nodes: CanonicalGraphNode[], edges: CanonicalGraphEdge[]): CanonicalGraphSnapshot {
  return { schemaVersion: 1, workspaceId: 'ws', generatedAt: new Date(0).toISOString(), engine: { id: 'test', version: '0.0.0' }, nodes, edges };
}

describe('mergeCanonicalGraph (GOAL 10 Plugin Host merge)', () => {
  it('appends a non-empty plugin graph onto the main snapshot', () => {
    const base = snapshot([node('a')], []);
    const merged = mergeCanonicalGraph(base, { nodes: [node('vb6-1')], edges: [edge('e1', 'a', 'vb6-1')] });

    expect(merged.nodes.map((n) => n.id).sort()).toEqual(['a', 'vb6-1']);
    expect(merged.edges).toHaveLength(1);
    // everything else about the base snapshot (workspaceId, engine, generatedAt) is untouched
    expect(merged.workspaceId).toBe(base.workspaceId);
  });

  it('returns the base snapshot unchanged when there is no plugin graph at all', () => {
    const base = snapshot([node('a')], []);
    expect(mergeCanonicalGraph(base, null)).toEqual(base);
  });

  it('returns the base snapshot unchanged when the plugin graph is empty (no VB6 files found)', () => {
    const base = snapshot([node('a')], []);
    expect(mergeCanonicalGraph(base, { nodes: [], edges: [] })).toEqual(base);
  });
});

describe('buildPluginOnlySnapshot (GOAL 10: main engine failed, plugin still produced a graph)', () => {
  it('builds a standalone, schema-valid-shaped snapshot from just the plugin graph', () => {
    const pluginGraph = { nodes: [node('vb6-1')], edges: [] };
    const result = buildPluginOnlySnapshot('ws-1', pluginGraph);

    expect(result.workspaceId).toBe('ws-1');
    expect(result.nodes).toEqual(pluginGraph.nodes);
    expect(result.engine.id).toBe('product.plugin.vb6');
  });
});
