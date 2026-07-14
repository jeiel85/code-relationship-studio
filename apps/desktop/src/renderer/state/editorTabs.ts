import { create } from 'zustand';
import type { TextEncoding, Newline, DiskVersion } from '@product/file-operations';

export interface EditorTab {
  path: string;
  content: string;
  savedContent: string;
  encoding: TextEncoding;
  newline: Newline;
  diskVersion: DiskVersion;
  /** Single-click preview tab (06_desktop_ui_ux.md §2) — replaced by the next preview open,
   * unless the user pins it (double-click) or edits it. */
  isPreview: boolean;
}

export interface RevealRequest {
  path: string;
  line: number;
  column: number;
  /** Bumped on every request so revealing the same position twice still scrolls/flashes. */
  token: number;
}

interface EditorTabsState {
  tabs: EditorTab[];
  activeTabPath: string | null;
  pendingReveal: RevealRequest | null;
  openFile: (tab: Omit<EditorTab, 'isPreview'>, options: { pinned: boolean }) => void;
  revealPosition: (path: string, line: number, column: number) => void;
  closeTab: (path: string) => void;
  setActiveTab: (path: string) => void;
  updateContent: (path: string, content: string) => void;
  markSaved: (path: string, diskVersion: DiskVersion) => void;
  pinTab: (path: string) => void;
}

let revealTokenCounter = 0;

export const useEditorTabs = create<EditorTabsState>((set, get) => ({
  tabs: [],
  activeTabPath: null,
  pendingReveal: null,

  openFile: (tab, options) => {
    const { tabs } = get();
    const existing = tabs.find((t) => t.path === tab.path);
    if (existing) {
      if (options.pinned && existing.isPreview) {
        set({ tabs: tabs.map((t) => (t.path === tab.path ? { ...t, isPreview: false } : t)) });
      }
      set({ activeTabPath: tab.path });
      return;
    }

    const newTab: EditorTab = { ...tab, isPreview: !options.pinned };
    const withoutStalePreview = options.pinned
      ? tabs
      : tabs.filter((t) => !(t.isPreview && t.path !== tab.path));

    set({ tabs: [...withoutStalePreview, newTab], activeTabPath: tab.path });
  },

  revealPosition: (path, line, column) => {
    set({ pendingReveal: { path, line, column, token: ++revealTokenCounter } });
  },

  closeTab: (path) => {
    const { tabs, activeTabPath } = get();
    const remaining = tabs.filter((t) => t.path !== path);
    set({
      tabs: remaining,
      activeTabPath: activeTabPath === path ? (remaining.at(-1)?.path ?? null) : activeTabPath,
    });
  },

  setActiveTab: (path) => set({ activeTabPath: path }),

  updateContent: (path, content) => {
    set({ tabs: get().tabs.map((t) => (t.path === path ? { ...t, content } : t)) });
  },

  markSaved: (path, diskVersion) => {
    set({
      tabs: get().tabs.map((t) => (t.path === path ? { ...t, savedContent: t.content, diskVersion } : t)),
    });
  },

  pinTab: (path) => {
    set({ tabs: get().tabs.map((t) => (t.path === path ? { ...t, isPreview: false } : t)) });
  },
}));

export function isTabDirty(tab: EditorTab): boolean {
  return tab.content !== tab.savedContent;
}
