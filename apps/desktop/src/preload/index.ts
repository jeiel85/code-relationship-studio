import { contextBridge, ipcRenderer } from 'electron';
import type { AppUiState } from '@product/settings';
import type { DirectoryListing } from '@product/workspace-model';
import type { WorkspaceFsEvent, FileReadResult, DiskVersion, TextEncoding, Newline } from '@product/file-operations';
import type { CanonicalGraphSnapshot, CanonicalGraphNode } from '@product/graph-domain';
import type { NeighborhoodResult, NeighborhoodDirection, BoundedPathResult } from '@product/graph-query';
import type { GraphPatch } from '@product/analysis-contract';
import type { TextMatch } from '@product/search';

export interface OpenWorkspaceResult {
  workspaceRoot: string;
  rootListing: DirectoryListing;
}

export interface FocusNeighborhood {
  focusNode: CanonicalGraphNode;
  neighborhood: NeighborhoodResult;
}

export interface SearchTextResult {
  matches: TextMatch[];
  timedOut: boolean;
}

export interface SaveFileRequest {
  path: string;
  content: string;
  encoding: TextEncoding;
  newline: Newline;
  expectedDiskVersion: DiskVersion;
}

/** GOAL 11 crash recovery — see apps/desktop/src/main/crashRecovery.ts. */
export interface JournalEntryInput {
  path: string;
  content: string;
  encoding: TextEncoding;
  newline: Newline;
}
export interface JournalEntry extends JournalEntryInput {
  savedAt: string;
}

/** GOAL 12 diagnostics export — see apps/desktop/src/main/index.ts's registerDiagnosticsIpcHandlers. */
export interface DiagnosticsExportResult {
  cancelled: boolean;
  filePath?: string;
}

/**
 * The only surface the renderer can reach. `ipcRenderer` itself is never exposed, so the
 * renderer cannot invoke an arbitrary IPC channel — only these named methods
 * (03_system_architecture.md §4: "renderer에서 임의 채널명 전송 금지").
 */
const productApi = {
  ui: {
    getState: (): Promise<AppUiState> => ipcRenderer.invoke('ui/getState'),
    savePanelSizes: (panelSizes: NonNullable<AppUiState['panelSizes']>): Promise<void> =>
      ipcRenderer.invoke('ui/savePanelSizes', panelSizes),
    saveAccessibility: (accessibility: NonNullable<AppUiState['accessibility']>): Promise<void> =>
      ipcRenderer.invoke('ui/saveAccessibility', accessibility),
    dismissOnboarding: (): Promise<void> => ipcRenderer.invoke('ui/dismissOnboarding'),
  },
  workspace: {
    pickAndOpen: (): Promise<OpenWorkspaceResult | null> => ipcRenderer.invoke('workspace/pickAndOpen'),
    open: (path: string): Promise<OpenWorkspaceResult> => ipcRenderer.invoke('workspace/open', path),
    openSample: (): Promise<OpenWorkspaceResult> => ipcRenderer.invoke('workspace/openSample'),
    listDirectory: (relativeDirPath: string): Promise<DirectoryListing> =>
      ipcRenderer.invoke('workspace/listDirectory', relativeDirPath),
    getRecents: (): Promise<string[]> => ipcRenderer.invoke('workspace/getRecents'),
    onFsEvent: (callback: (events: WorkspaceFsEvent[]) => void): (() => void) => {
      const listener = (_event: unknown, events: WorkspaceFsEvent[]) => callback(events);
      ipcRenderer.on('workspace/fsEvent', listener);
      return () => ipcRenderer.removeListener('workspace/fsEvent', listener);
    },
  },
  graph: {
    indexWorkspace: (workspaceRoot: string): Promise<CanonicalGraphSnapshot> =>
      ipcRenderer.invoke('graph/indexWorkspace', workspaceRoot),
    neighborhood: (
      nodeId: string,
      depth: number,
      options?: { direction?: NeighborhoodDirection; limit?: number }
    ): Promise<FocusNeighborhood> =>
      ipcRenderer.invoke('graph/neighborhood', { nodeId, depth, direction: options?.direction, limit: options?.limit }),
    onPatch: (callback: (patch: GraphPatch) => void): (() => void) => {
      const listener = (_event: unknown, patch: GraphPatch) => callback(patch);
      ipcRenderer.on('graph/patch', listener);
      return () => ipcRenderer.removeListener('graph/patch', listener);
    },
    boundedPath: (fromId: string, toId: string, maxDepth: number, maxPaths: number): Promise<BoundedPathResult> =>
      ipcRenderer.invoke('graph/boundedPath', { fromId, toId, maxDepth, maxPaths }),
  },
  editor: {
    readFile: (relativeFilePath: string): Promise<FileReadResult> => ipcRenderer.invoke('editor/readFile', relativeFilePath),
    saveFile: (request: SaveFileRequest): Promise<DiskVersion> => ipcRenderer.invoke('editor/saveFile', request),
    journalSave: (workspaceRoot: string, entry: JournalEntryInput): Promise<void> =>
      ipcRenderer.invoke('editor/journal/save', { workspaceRoot, entry }),
    journalClear: (workspaceRoot: string, path: string): Promise<void> => ipcRenderer.invoke('editor/journal/clear', { workspaceRoot, path }),
    journalList: (workspaceRoot: string): Promise<JournalEntry[]> => ipcRenderer.invoke('editor/journal/list', { workspaceRoot }),
  },
  search: {
    listFiles: (maxResults?: number): Promise<string[]> => ipcRenderer.invoke('search/listFiles', { maxResults }),
    text: async (
      pattern: string,
      options?: { caseSensitive?: boolean; regex?: boolean; maxResults?: number }
    ): Promise<SearchTextResult> => {
      const result = await ipcRenderer.invoke('search/text', { pattern, ...options });
      return Array.isArray(result) ? { matches: result, timedOut: false } : { matches: [], timedOut: true };
    },
  },
  diagnostics: {
    export: (options: { redactPaths: boolean }): Promise<DiagnosticsExportResult> => ipcRenderer.invoke('diagnostics/export', options),
  },
};

export type ProductApi = typeof productApi;

contextBridge.exposeInMainWorld('product', productApi);
