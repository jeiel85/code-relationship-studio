import { create } from 'zustand';

interface SelectedEdgeState {
  selectedEdgeId: string | null;
  selectEdge: (edgeId: string | null) => void;
}

/** GOAL 8 relation inspector: tracks which graph EDGE is selected, separate from
 * NavigationSelection (which is node-focused per 06_desktop_ui_ux.md §6). */
export const useSelectedEdge = create<SelectedEdgeState>((set) => ({
  selectedEdgeId: null,
  selectEdge: (edgeId) => set({ selectedEdgeId: edgeId }),
}));
