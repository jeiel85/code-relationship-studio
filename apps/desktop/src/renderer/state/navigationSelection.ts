import { create } from 'zustand';
import type { NavigationSelection } from '@product/workspace-model';

interface NavigationSelectionStore extends NavigationSelection {
  select: (input: Omit<NavigationSelection, 'navigationTransactionId'>) => void;
}

let transactionCounter = 0;

/**
 * 06_desktop_ui_ux.md §6: the single source of truth for selection shared by the file
 * tree, graph canvas, and editor. Panels never call each other directly — they all read
 * and write through this store, and `navigationTransactionId` lets a panel recognize (and
 * ignore) a selection change it just caused itself, preventing an update cycle.
 */
export const useNavigationSelection = create<NavigationSelectionStore>((set) => ({
  workspaceId: '',
  nodeIds: [],
  primaryNodeId: undefined,
  source: 'tree',
  revealMode: 'none',
  navigationTransactionId: '',
  // A plain `set({...input, ...})` merge, but listing every NavigationSelection field
  // explicitly (in particular `targetPosition: input.targetPosition`, not just spreading
  // `input`): a shallow merge only overwrites keys present in the partial, so if a caller
  // omits `targetPosition` it would otherwise linger from an earlier search-result selection.
  // (A full-replace `set(x, true)` would "fix" that too, but it also wipes out `select`
  // itself from the store's state — every call after the first would then throw "select is
  // not a function".)
  // A plain `set({...input, ...})` merge, but listing every NavigationSelection field
  // explicitly (in particular `targetPosition: input.targetPosition`, not just spreading
  // `input`): a shallow merge only overwrites keys present in the partial, so if a caller
  // omits `targetPosition` it would otherwise linger from an earlier search-result selection.
  // (A full-replace `set(x, true)` would "fix" that too, but it also wipes out `select`
  // itself from the store's state — every call after the first would then throw "select is
  // not a function".)
  select: (input) =>
    set({
      workspaceId: input.workspaceId,
      nodeIds: input.nodeIds,
      primaryNodeId: input.primaryNodeId,
      source: input.source,
      revealMode: input.revealMode,
      targetPosition: input.targetPosition,
      navigationTransactionId: String(++transactionCounter),
    }),
}));
