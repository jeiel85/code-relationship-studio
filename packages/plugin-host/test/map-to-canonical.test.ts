import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { analyzeVb6Workspace, type Vb6WorkspaceFile } from '../src/vb6/analyze';
import { mapPluginResultToCanonicalGraph } from '../src/mapToCanonical';
import { VB6_PLUGIN_MANIFEST } from '@product/plugin-contract';

const FIXTURES = path.join(__dirname, 'fixtures');
const FIXTURE_FILE_NAMES = ['Project1.vbp', 'Module1.bas', 'Shape.cls', 'Circle.cls', 'Form1.frm'];

function loadFixtureWorkspace(): Vb6WorkspaceFile[] {
  return FIXTURE_FILE_NAMES.map((name) => ({ path: name, content: fs.readFileSync(path.join(FIXTURES, name), 'utf8') }));
}

describe('mapPluginResultToCanonicalGraph', () => {
  it('produces real CanonicalGraphNode/Edge objects with hashed ids, not the plugin-local ids', () => {
    const result = analyzeVb6Workspace(loadFixtureWorkspace());
    const graph = mapPluginResultToCanonicalGraph('ws-1', VB6_PLUGIN_MANIFEST.id, result);

    expect(graph.nodes.length).toBe(result.symbols.length);
    for (const node of graph.nodes) {
      expect(node.id).toMatch(/^[0-9a-f]{24}$/);
      expect(node.sourceIds).toEqual([{ provider: VB6_PLUGIN_MANIFEST.id, id: node.qualifiedName }]);
    }

    const circleNode = graph.nodes.find((n) => n.name === 'Circle')!;
    const shapeNode = graph.nodes.find((n) => n.name === 'Shape' && n.kind === 'class')!;
    const implementsEdge = graph.edges.find((e) => e.kind === 'implements' && e.sourceId === circleNode.id && e.targetId === shapeNode.id);
    expect(implementsEdge?.confidence.status).toBe('inferred');
  });

  it('gives each container node a parentId equal to its project node id when a .vbp references it', () => {
    const result = analyzeVb6Workspace(loadFixtureWorkspace());
    const graph = mapPluginResultToCanonicalGraph('ws-1', VB6_PLUGIN_MANIFEST.id, result);

    const project = graph.nodes.find((n) => n.name === 'Project1')!;
    const module1 = graph.nodes.find((n) => n.name === 'Module1')!;
    expect(module1.parentId).toBe(project.id);
  });

  it('gives each member node a parentId equal to its container node id', () => {
    const result = analyzeVb6Workspace(loadFixtureWorkspace());
    const graph = mapPluginResultToCanonicalGraph('ws-1', VB6_PLUGIN_MANIFEST.id, result);

    const module1 = graph.nodes.find((n) => n.name === 'Module1')!;
    const mainSub = graph.nodes.find((n) => n.name === 'Main')!;
    expect(mainSub.parentId).toBe(module1.id);
  });

  it('drops a relation whose target never resolved to a real symbol (documented scope limit)', () => {
    const files = loadFixtureWorkspace().filter((f) => f.path !== 'Shape.cls');
    const result = analyzeVb6Workspace(files);
    const graph = mapPluginResultToCanonicalGraph('ws-1', VB6_PLUGIN_MANIFEST.id, result);

    const project = graph.nodes.find((n) => n.name === 'Project1')!;
    // The unresolved dependsOn relation (Project1 -> missing Shape.cls) must not become a
    // dangling edge with a fabricated target.
    expect(graph.edges.some((e) => e.sourceId === project.id && e.kind === 'dependsOn' && !graph.nodes.some((n) => n.id === e.targetId))).toBe(false);
  });

  it('produces a schema-valid CanonicalGraphSnapshot when embedded in one', async () => {
    const { CanonicalGraphSnapshotSchema } = await import('@product/analysis-contract');
    const result = analyzeVb6Workspace(loadFixtureWorkspace());
    const graph = mapPluginResultToCanonicalGraph('ws-1', VB6_PLUGIN_MANIFEST.id, result);

    const snapshot = {
      schemaVersion: 1,
      workspaceId: 'ws-1',
      generatedAt: new Date(0).toISOString(),
      engine: { id: VB6_PLUGIN_MANIFEST.id, version: VB6_PLUGIN_MANIFEST.version },
      nodes: graph.nodes,
      edges: graph.edges,
    };
    const parsed = CanonicalGraphSnapshotSchema.safeParse(snapshot);
    expect(parsed.success, JSON.stringify((parsed as { error?: unknown }).error, null, 2)).toBe(true);
  });
});
