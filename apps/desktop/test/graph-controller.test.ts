import { describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { truncateNeighborhood, mergeCanonicalGraph, buildPluginOnlySnapshot, GraphController } from '../src/main/graph';
import type { CanonicalGraphNode, CanonicalGraphEdge, CanonicalGraphSnapshot } from '@product/graph-domain';
import { ProjectionCacheStore } from '@product/graph-query';
import { computeWorkspaceId, ENGINE_VERSION } from '@product/codegraphy-adapter';
import type { AnalysisProcessController } from '../src/main/analysisProcess';
import type { PluginHostController } from '../src/main/pluginHost';
import type { BrowserWindow } from 'electron';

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

function makeSnapshot(workspaceRoot: string, nodeIds: string[]): CanonicalGraphSnapshot {
  return {
    schemaVersion: 1,
    workspaceId: computeWorkspaceId(workspaceRoot),
    generatedAt: new Date().toISOString(),
    engine: { id: '@codegraphy-dev/core', version: ENGINE_VERSION },
    nodes: nodeIds.map(node),
    edges: [],
  };
}

// GOAL 3/12-5: GraphController.indexWorkspace (the plain-method body behind the
// `graph/indexWorkspace` IPC handler, extracted specifically so it's callable here without
// an Electron runtime) wired to ProjectionCacheStore. `analysisProcess`/`pluginHost` are
// stubbed (their real classes only touch Electron's utilityProcess inside methods this test
// never calls); `indexVb6Plugin`'s ripgrep listing runs for real against an empty temp dir
// and resolves fast with zero files, same as every other test in this repo that accepts a
// real ripgrep subprocess rather than mocking it.
describe('GraphController.indexWorkspace projection cache (GOAL 3/12-5)', () => {
  it('cache miss: runs a full index once and persists the result to the cache', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-projection-cache-'));
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-projection-ws-'));
    try {
      const projectionCache = new ProjectionCacheStore(cacheDir);
      const indexWorkspaceSpy = vi.fn(async (root: string) => makeSnapshot(root, ['a']));
      const analysisProcess = { indexWorkspace: indexWorkspaceSpy } as unknown as AnalysisProcessController;
      const pluginHost = {} as unknown as PluginHostController;
      const controller = new GraphController(analysisProcess, pluginHost, () => null, undefined, projectionCache);

      const result = await controller.indexWorkspace(workspaceRoot);

      expect(indexWorkspaceSpy).toHaveBeenCalledTimes(1);
      expect(result.nodes.map((n) => n.id)).toEqual(['a']);

      const cached = projectionCache.load({ workspaceId: computeWorkspaceId(workspaceRoot), schemaVersion: 1, engineVersion: ENGINE_VERSION });
      expect(cached.status).toBe('hit');
      if (cached.status === 'hit') expect(cached.snapshot.nodes.map((n) => n.id)).toEqual(['a']);
    } finally {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  it('cache hit: returns the cached snapshot immediately, then reconciles in the background and pushes a graph/patch for what changed', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-projection-cache-'));
    const workspaceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-projection-ws-'));
    try {
      const projectionCache = new ProjectionCacheStore(cacheDir);
      projectionCache.save(makeSnapshot(workspaceRoot, ['cached-a']));

      let resolveBackground: (s: CanonicalGraphSnapshot) => void = () => {};
      const backgroundResult = new Promise<CanonicalGraphSnapshot>((resolve) => {
        resolveBackground = resolve;
      });
      const indexWorkspaceSpy = vi.fn(() => backgroundResult);
      const analysisProcess = { indexWorkspace: indexWorkspaceSpy } as unknown as AnalysisProcessController;
      const pluginHost = {} as unknown as PluginHostController;
      const sentPatches: Array<{ addNodes: CanonicalGraphNode[] }> = [];
      const getMainWindow = (): BrowserWindow | null =>
        ({ webContents: { send: (_channel: string, patch: { addNodes: CanonicalGraphNode[] }) => sentPatches.push(patch) } }) as unknown as BrowserWindow;
      const controller = new GraphController(analysisProcess, pluginHost, getMainWindow, undefined, projectionCache);

      const result = await controller.indexWorkspace(workspaceRoot);

      // The fast path must return the cached snapshot without waiting for the background
      // reconcile -- indexWorkspaceSpy's promise is still unresolved at this point.
      expect(result.nodes.map((n) => n.id)).toEqual(['cached-a']);
      expect(indexWorkspaceSpy).toHaveBeenCalledTimes(1);
      expect(sentPatches).toHaveLength(0);

      resolveBackground(makeSnapshot(workspaceRoot, ['cached-a', 'fresh-b']));
      await vi.waitFor(() => expect(sentPatches).toHaveLength(1));

      expect(sentPatches[0].addNodes.map((n) => n.id)).toEqual(['fresh-b']);

      // The reconciled snapshot also replaces what's in the cache.
      const recached = projectionCache.load({ workspaceId: computeWorkspaceId(workspaceRoot), schemaVersion: 1, engineVersion: ENGINE_VERSION });
      expect(recached.status).toBe('hit');
      if (recached.status === 'hit') expect(recached.snapshot.nodes.map((n) => n.id).sort()).toEqual(['cached-a', 'fresh-b']);
    } finally {
      fs.rmSync(cacheDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
