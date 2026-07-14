import { create } from 'zustand';
import type { WorkspaceEntry, DirectoryListing } from '@product/workspace-model';
import type { WorkspaceFsEvent } from '@product/file-operations';

export interface FlattenedRow {
  entry: WorkspaceEntry;
  depth: number;
  isExpanded: boolean;
}

interface WorkspaceTreeState {
  workspaceRoot: string | null;
  listingsByDir: Record<string, WorkspaceEntry[]>;
  expandedDirs: Record<string, boolean>;
  loadingDirs: Record<string, boolean>;
  openWorkspace: (workspaceRoot: string, rootListing: DirectoryListing) => void;
  toggleExpand: (dirPath: string) => Promise<void>;
  applyFsEvents: (events: WorkspaceFsEvent[]) => Promise<void>;
}

function dirnameOf(entryPath: string): string {
  const lastSlash = entryPath.lastIndexOf('/');
  return lastSlash === -1 ? '' : entryPath.slice(0, lastSlash);
}

export const useWorkspaceTree = create<WorkspaceTreeState>((set, get) => ({
  workspaceRoot: null,
  listingsByDir: {},
  expandedDirs: {},
  loadingDirs: {},

  openWorkspace: (workspaceRoot, rootListing) => {
    set({
      workspaceRoot,
      listingsByDir: { '': rootListing.entries },
      expandedDirs: {},
      loadingDirs: {},
    });
  },

  toggleExpand: async (dirPath) => {
    const { expandedDirs, listingsByDir, loadingDirs } = get();
    const isExpanded = Boolean(expandedDirs[dirPath]);

    if (isExpanded) {
      set({ expandedDirs: { ...expandedDirs, [dirPath]: false } });
      return;
    }

    if (!listingsByDir[dirPath] && !loadingDirs[dirPath]) {
      set({ loadingDirs: { ...get().loadingDirs, [dirPath]: true } });
      const listing = await window.product.workspace.listDirectory(dirPath);
      set((state) => {
        const { [dirPath]: _removed, ...restLoading } = state.loadingDirs;
        return {
          listingsByDir: { ...state.listingsByDir, [dirPath]: listing.entries },
          loadingDirs: restLoading,
        };
      });
    }

    set((state) => ({ expandedDirs: { ...state.expandedDirs, [dirPath]: true } }));
  },

  applyFsEvents: async (events) => {
    const { listingsByDir, workspaceRoot } = get();
    if (!workspaceRoot) return;

    const affectedDirs = new Set<string>();
    for (const event of events) {
      if (event.type === 'change') continue;
      affectedDirs.add(dirnameOf(event.path));
    }

    const dirsToRefresh = [...affectedDirs].filter((dir) => dir in listingsByDir);
    if (dirsToRefresh.length === 0) return;

    const refreshed = await Promise.all(
      dirsToRefresh.map(async (dir) => [dir, (await window.product.workspace.listDirectory(dir)).entries] as const)
    );

    set((state) => ({
      listingsByDir: { ...state.listingsByDir, ...Object.fromEntries(refreshed) },
    }));
  },
}));

export function flattenVisibleRows(
  listingsByDir: Record<string, WorkspaceEntry[]>,
  expandedDirs: Record<string, boolean>,
  dirPath = '',
  depth = 0
): FlattenedRow[] {
  const entries = listingsByDir[dirPath] ?? [];
  const rows: FlattenedRow[] = [];

  for (const entry of entries) {
    const isExpanded = entry.kind === 'directory' && Boolean(expandedDirs[entry.path]);
    rows.push({ entry, depth, isExpanded });
    if (isExpanded) {
      rows.push(...flattenVisibleRows(listingsByDir, expandedDirs, entry.path, depth + 1));
    }
  }

  return rows;
}
