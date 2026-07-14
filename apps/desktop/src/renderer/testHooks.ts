import { useGraphStore } from './state/graphStore';
import { useNavigationSelection } from './state/navigationSelection';
import { useSelectedEdge } from './state/selectedEdgeStore';
import { getActiveEditorPosition } from './state/activeEditorHandle';

/**
 * Exposes a couple of store setters for Playwright e2e tests to seed state that would
 * otherwise require a real `@codegraphy-dev/core` index run (not reliable in every build
 * environment — see PROGRESS.md), or a real canvas pixel click on a force-graph node
 * (not reliably targetable by Playwright). Read-only from a security standpoint: it only
 * lets a script already running inside our own renderer (which CSP/sandbox already prevents
 * any remote or injected content from doing) set UI state, the same as any other React
 * state setter already reachable from this process's own JS context.
 */
export function installTestHooks(): void {
  (window as unknown as { __productTestHooks__: unknown }).__productTestHooks__ = {
    setGraphSnapshot: useGraphStore.getState().setSnapshot,
    applyGraphPatch: useGraphStore.getState().applyPatch,
    selectGraphNode: (nodeId: string) =>
      useNavigationSelection.getState().select({
        workspaceId: useGraphStore.getState().snapshot?.workspaceId ?? '',
        nodeIds: [nodeId],
        primaryNodeId: nodeId,
        source: 'graph',
        revealMode: 'preview',
      }),
    // GOAL 8: a real canvas link click is as unreliable a Playwright target as a node click
    // (see the class comment above) — tests drive RelationInspector via this instead.
    selectEdge: useSelectedEdge.getState().selectEdge,
    getEditorPosition: getActiveEditorPosition,
  };
}
