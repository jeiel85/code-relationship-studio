import { create } from 'zustand';
import type { CanonicalGraphSnapshot } from '@product/graph-domain';
import type { GraphPatch } from '@product/analysis-contract';
import { useNavigationSelection } from './navigationSelection';

export type GraphStatus = 'idle' | 'indexing' | 'ready' | 'error';

interface GraphState {
  status: GraphStatus;
  errorMessage: string | null;
  snapshot: CanonicalGraphSnapshot | null;
  indexWorkspace: (workspaceRoot: string) => Promise<void>;
  setSnapshot: (snapshot: CanonicalGraphSnapshot) => void;
  applyPatch: (patch: GraphPatch) => void;
}

export const useGraphStore = create<GraphState>((set, get) => ({
  status: 'idle',
  errorMessage: null,
  snapshot: null,

  indexWorkspace: async (workspaceRoot) => {
    set({ status: 'indexing', errorMessage: null });
    try {
      const snapshot = await window.product.graph.indexWorkspace(workspaceRoot);
      set({ status: 'ready', snapshot });
    } catch (error) {
      set({ status: 'error', errorMessage: error instanceof Error ? error.message : String(error) });
    }
  },

  // Exercised directly by e2e tests (see e2e/graph-canvas.spec.ts) to render a known graph
  // without depending on a real `@codegraphy-dev/core` index — see PROGRESS.md for why real
  // indexing can't run in every build environment.
  setSnapshot: (snapshot) => set({ status: 'ready', errorMessage: null, snapshot }),

  /**
   * GOAL 7 "graph patch protocol" / "stale relation removal": merges an incremental patch
   * into the current snapshot instead of replacing it wholesale. Node objects for
   * unchanged ids are left untouched so react-force-graph-2d's own id-keyed force
   * simulation keeps their x/y ("stable layout update" — 04_graph_domain_model.md §9).
   * If the currently-selected node was removed, falls back to its parent (typically the
   * containing file) per 06_desktop_ui_ux.md §9's "가장 가까운 file node" rule, or clears
   * the selection if no parent survived either.
   */
  applyPatch: (patch) => {
    const current = get().snapshot;
    if (!current) return;

    const removedNodeIds = new Set(patch.removeNodeIds);
    const nodeById = new Map(current.nodes.map((n) => [n.id, n]));
    for (const id of patch.removeNodeIds) nodeById.delete(id);
    for (const node of [...patch.addNodes, ...patch.updateNodes]) nodeById.set(node.id, node);

    const edgeById = new Map(current.edges.map((e) => [e.id, e]));
    for (const id of patch.removeEdgeIds) edgeById.delete(id);
    for (const edge of [...patch.addEdges, ...patch.updateEdges]) edgeById.set(edge.id, edge);

    set({
      snapshot: {
        ...current,
        generatedAt: patch.nextVersion,
        nodes: [...nodeById.values()],
        edges: [...edgeById.values()],
      },
    });

    const selection = useNavigationSelection.getState();
    const selectedId = selection.primaryNodeId;
    if (!selectedId || !removedNodeIds.has(selectedId)) return;

    const removedNode = current.nodes.find((n) => n.id === selectedId);
    const fallbackId = removedNode?.parentId && nodeById.has(removedNode.parentId) ? removedNode.parentId : undefined;
    selection.select({
      workspaceId: selection.workspaceId,
      nodeIds: fallbackId ? [fallbackId] : [],
      primaryNodeId: fallbackId,
      source: 'graph',
      revealMode: fallbackId ? 'preview' : 'none',
    });
  },
}));
