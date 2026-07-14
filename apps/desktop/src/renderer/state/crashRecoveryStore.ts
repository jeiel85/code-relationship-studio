import { create } from 'zustand';
import type { JournalEntry } from '../../preload/index';

interface CrashRecoveryState {
  /** Non-empty only right after a workspace with leftover journal entries is opened —
   * 03_system_architecture.md §6 "renderer crash: dirty buffer 복구 journal 사용". */
  entries: JournalEntry[];
  setEntries: (entries: JournalEntry[]) => void;
  dismiss: (path: string) => void;
  dismissAll: () => void;
}

export const useCrashRecovery = create<CrashRecoveryState>((set, get) => ({
  entries: [],
  setEntries: (entries) => set({ entries }),
  dismiss: (path) => set({ entries: get().entries.filter((e) => e.path !== path) }),
  dismissAll: () => set({ entries: [] }),
}));
