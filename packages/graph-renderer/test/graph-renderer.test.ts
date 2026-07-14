import { describe, expect, it } from 'vitest';
import { CanonicalGraphIndex } from '@product/graph-query';
import type { CanonicalGraphSnapshot, CanonicalGraphNode, CanonicalGraphEdge } from '@product/graph-domain';
import {
  toRenderableGraph,
  toRenderableNeighborhood,
  toOverviewGraph,
  toRenderablePaths,
  zoomBandForScale,
  isLabelVisible,
  nodeColor,
  nodeShape,
  linkDash,
} from '../src/index';

function node(id: string, kind: CanonicalGraphNode['kind'], name = id): CanonicalGraphNode {
  return { id, kind, name, sourceIds: [], metadata: {} };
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
    workspaceId: 'ws',
    generatedAt: new Date(0).toISOString(),
    engine: { id: 'test', version: '0.0.0' },
    nodes,
    edges,
  };
}

describe('toRenderableGraph', () => {
  it('maps every node/edge and applies persisted layout positions', () => {
    const snap = snapshot([node('a', 'file'), node('b', 'function')], [edge('e1', 'a', 'b', 'contains')]);
    const graph = toRenderableGraph(snap, { a: { x: 10, y: 20 } });

    expect(graph.nodes).toHaveLength(2);
    expect(graph.nodes.find((n) => n.id === 'a')).toMatchObject({ x: 10, y: 20 });
    expect(graph.nodes.find((n) => n.id === 'b')?.x).toBeUndefined();
    expect(graph.links).toEqual([{ id: 'e1', source: 'a', target: 'b', kind: 'contains' }]);
  });
});

describe('toOverviewGraph', () => {
  it('keeps only file/directory/package nodes and drops edges that touch a symbol', () => {
    const snap = snapshot(
      [node('src', 'directory'), node('src/a.ts', 'file'), node('src/a.ts#f', 'function')],
      [edge('e1', 'src', 'src/a.ts', 'contains'), edge('e2', 'src/a.ts', 'src/a.ts#f', 'contains')]
    );

    const overview = toOverviewGraph(snap);
    expect(overview.nodes.map((n) => n.id).sort()).toEqual(['src', 'src/a.ts']);
    expect(overview.links).toEqual([{ id: 'e1', source: 'src', target: 'src/a.ts', kind: 'contains' }]);
  });
});

describe('toRenderableNeighborhood', () => {
  it('renders only the focus node plus its N-hop neighborhood, not the full graph', () => {
    // A -> B -> C -> D, plus an unrelated E with no connection to A
    const snap = snapshot(
      [node('A', 'function'), node('B', 'function'), node('C', 'function'), node('D', 'function'), node('E', 'function')],
      [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'C', 'D')]
    );
    const index = new CanonicalGraphIndex(snap);
    const focusNode = index.getNode('A')!;

    const projection = toRenderableNeighborhood(focusNode, index.neighborhood('A', { depth: 1 }));
    expect(projection.nodes.map((n) => n.id).sort()).toEqual(['A', 'B']);

    const deeper = toRenderableNeighborhood(focusNode, index.neighborhood('A', { depth: 2 }));
    expect(deeper.nodes.map((n) => n.id).sort()).toEqual(['A', 'B', 'C']);
    expect(deeper.nodes.some((n) => n.id === 'E')).toBe(false);
  });
});

describe('toRenderablePaths', () => {
  it('renders only the union of nodes/edges across the given paths, deduped', () => {
    const snap = snapshot(
      [node('A', 'function'), node('B', 'function'), node('C', 'function'), node('D', 'function'), node('E', 'function')],
      [edge('e1', 'A', 'B'), edge('e2', 'B', 'C'), edge('e3', 'A', 'D'), edge('e4', 'D', 'C'), edge('e5', 'C', 'E')]
    );

    const graph = toRenderablePaths(snap, [
      { nodeIds: ['A', 'B', 'C'], edgeIds: ['e1', 'e2'] },
      { nodeIds: ['A', 'D', 'C'], edgeIds: ['e3', 'e4'] },
    ]);

    expect(graph.nodes.map((n) => n.id).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(graph.links.map((l) => l.id).sort()).toEqual(['e1', 'e2', 'e3', 'e4']);
    expect(graph.nodes.some((n) => n.id === 'E')).toBe(false);
  });

  it('renders an empty graph when given no paths', () => {
    const snap = snapshot([node('A', 'function')], []);
    expect(toRenderablePaths(snap, [])).toEqual({ nodes: [], links: [] });
  });
});

describe('zoom level of detail', () => {
  it('classifies scale into the documented zoom bands', () => {
    expect(zoomBandForScale(0.05)).toBe('far');
    expect(zoomBandForScale(0.2)).toBe('midFar');
    expect(zoomBandForScale(0.6)).toBe('mid');
    expect(zoomBandForScale(1.5)).toBe('near');
    expect(zoomBandForScale(3)).toBe('veryNear');
  });

  it('always shows file/folder/package labels, even zoomed far out', () => {
    expect(isLabelVisible('file', 'far')).toBe(true);
    expect(isLabelVisible('directory', 'far')).toBe(true);
    expect(isLabelVisible('function', 'far')).toBe(false);
  });

  it('only shows leaf symbols (variables/parameters) once zoomed in close', () => {
    expect(isLabelVisible('variable', 'mid')).toBe(false);
    expect(isLabelVisible('variable', 'near')).toBe(true);
    expect(isLabelVisible('parameter', 'midFar')).toBe(false);
    expect(isLabelVisible('parameter', 'veryNear')).toBe(true);
  });
});

describe('nodeColor', () => {
  it('returns a distinct color per kind and a fallback for unmapped kinds', () => {
    expect(nodeColor('class')).not.toBe(nodeColor('file'));
    expect(typeof nodeColor('unknown')).toBe('string');
  });

  it('returns a different palette in high-contrast mode', () => {
    expect(nodeColor('class', true)).not.toBe(nodeColor('class', false));
  });
});

describe('nodeShape (GOAL 11 accessibility: kind not encoded by color alone)', () => {
  it('gives structural, type, and callable kinds visibly different shapes', () => {
    expect(nodeShape('file')).toBe('square');
    expect(nodeShape('class')).toBe('triangle');
    expect(nodeShape('function')).toBe('hexagon');
    expect(nodeShape('package')).toBe('diamond');
    expect(nodeShape('variable')).toBe('circle');
    expect(nodeShape('unknown')).toBe('circle');
  });
});

describe('linkDash (GOAL 11 accessibility: relation kind not encoded by color alone)', () => {
  it('renders structural containment as solid and other relation kinds with distinct dash patterns', () => {
    expect(linkDash('contains')).toBeUndefined();
    expect(linkDash('calls')).toEqual([6, 3]);
    expect(linkDash('implements')).toEqual([8, 3, 2, 3]);
    expect(linkDash('calls')).not.toEqual(linkDash('implements'));
    expect(linkDash('imports')).not.toEqual(linkDash('calls'));
  });
});
