import { dialog, ipcMain, type BrowserWindow } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { z } from 'zod';
import type { AppUiStateStore } from '@product/settings';
import { listDirectory, WorkspaceWatcher, type WorkspaceFsEvent } from '@product/file-operations';
import type { DirectoryListing } from '@product/workspace-model';

export type WorkspaceFsEventsListener = (workspaceRoot: string, events: WorkspaceFsEvent[]) => void;

export interface OpenWorkspaceResult {
  workspaceRoot: string;
  rootListing: DirectoryListing;
}

// 03_system_architecture.md §4 / 09_security_privacy_and_licensing.md §1: every IPC payload
// is schema-validated, not just type-checked at compile time (the renderer's TS types are
// erased at runtime and provide no protection by themselves).
const OpenPathSchema = z.string().min(1);
const RelativeDirPathSchema = z.string();

function parseIpcArg<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new Error(`Invalid IPC payload: ${result.error.message}`);
  }
  return result.data;
}

/** Owns the single open workspace, its file watcher, and the recent-workspaces list. */
export class WorkspaceController {
  private workspaceRoot: string | null = null;
  private watcher: WorkspaceWatcher | null = null;
  private readonly fsEventListeners = new Set<WorkspaceFsEventsListener>();

  constructor(
    private readonly uiStateStore: AppUiStateStore,
    private readonly getMainWindow: () => BrowserWindow | null
  ) {}

  /** GOAL 7: lets GraphController react to the same batched fs events that refresh the file tree. */
  onFsEvents(listener: WorkspaceFsEventsListener): () => void {
    this.fsEventListeners.add(listener);
    return () => this.fsEventListeners.delete(listener);
  }

  private async openPath(rawPath: string): Promise<OpenWorkspaceResult> {
    const resolved = path.resolve(rawPath);
    const stat = fs.statSync(resolved);
    if (!stat.isDirectory()) {
      throw new Error('Selected path is not a directory');
    }

    await this.watcher?.stop();
    this.workspaceRoot = resolved;
    this.uiStateStore.addRecentWorkspace(resolved);

    this.watcher = new WorkspaceWatcher(resolved, (events) => {
      this.getMainWindow()?.webContents.send('workspace/fsEvent', events);
      for (const listener of this.fsEventListeners) listener(resolved, events);
    });
    this.watcher.start();

    return { workspaceRoot: resolved, rootListing: listDirectory(resolved, '') };
  }

  registerIpcHandlers(sampleProjectPath: string): void {
    ipcMain.handle('workspace/open', (_event, targetPath: unknown) =>
      this.openPath(parseIpcArg(OpenPathSchema, targetPath))
    );

    ipcMain.handle('workspace/pickAndOpen', async () => {
      const window = this.getMainWindow();
      const result = window
        ? await dialog.showOpenDialog(window, { properties: ['openDirectory'] })
        : await dialog.showOpenDialog({ properties: ['openDirectory'] });
      if (result.canceled || result.filePaths.length === 0) return null;
      return this.openPath(result.filePaths[0]);
    });

    ipcMain.handle('workspace/listDirectory', (_event, relativeDirPath: unknown) => {
      if (!this.workspaceRoot) throw new Error('No workspace is open');
      return listDirectory(this.workspaceRoot, parseIpcArg(RelativeDirPathSchema, relativeDirPath));
    });

    ipcMain.handle('workspace/getRecents', () => this.uiStateStore.load().recentWorkspaces ?? []);

    // GOAL 12 onboarding/sample project: a first-time user can explore a real, working graph
    // without having their own codebase yet. `sampleProjectPath` is resolved once by the main
    // process entry point (dev vs packaged path differ — see main/index.ts) and passed in here.
    ipcMain.handle('workspace/openSample', () => {
      if (!fs.existsSync(sampleProjectPath)) {
        throw new Error('Sample project not found — it may be missing from this build');
      }
      return this.openPath(sampleProjectPath);
    });
  }

  getWorkspaceRoot(): string | null {
    return this.workspaceRoot;
  }

  async dispose(): Promise<void> {
    await this.watcher?.stop();
  }
}
