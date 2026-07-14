import { app, BrowserWindow, dialog, ipcMain, session } from 'electron';
import * as path from 'node:path';
import { AppUiStateStore, type AppUiState } from '@product/settings';
import { DiagnosticsRecorder, CrashReportStore, buildDiagnosticsExport, writeDiagnosticsBundle } from '@product/diagnostics';
import { ProjectionCacheStore } from '@product/graph-query';
import { applySessionSecurityDefaults, applyWindowSecurityDefaults } from './security';
import { WorkspaceController } from './workspace';
import { AnalysisProcessController } from './analysisProcess';
import { PluginHostController } from './pluginHost';
import { GraphController } from './graph';
import { EditorController } from './editor';
import { SearchController } from './search';
import { CrashRecoveryController } from './crashRecovery';

const DEV_SERVER_URL = process.env.PRODUCT_RENDERER_URL;
// 03_system_architecture.md §7 "memory high-water mark": sampled periodically rather than only
// once, so a spike that happens between user actions isn't missed.
const MEMORY_SAMPLE_INTERVAL_MS = 30_000;

let mainWindow: BrowserWindow | null = null;

function createUiStateStore(): AppUiStateStore {
  return new AppUiStateStore(path.join(app.getPath('userData'), 'ui-state.json'));
}

function createCrashReportStore(): CrashReportStore {
  return new CrashReportStore(path.join(app.getPath('userData'), 'diagnostics', 'crashes.jsonl'));
}

// GOAL 3/12-5: "Product Projection Cache" (03_system_architecture.md §5.2) -- separate from
// and unrelated to upstream's own `<workspace>/.codegraphy` cache (quarantined independently
// by `quarantineCorruptedCache`).
function createProjectionCacheStore(): ProjectionCacheStore {
  return new ProjectionCacheStore(path.join(app.getPath('userData'), 'projection-cache'));
}

/** GOAL 12 sample project: bundled via electron-builder's `extraResources` (see
 * apps/desktop/electron-builder.yml) at `resources/sample-project` in a packaged build; in dev
 * it's just the sibling source directory (compiled main process runs from dist/main/). */
function resolveSampleProjectPath(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'sample-project') : path.join(__dirname, '../../sample-project');
}

function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      preload: path.join(__dirname, '../preload/index.js'),
    },
  });

  applyWindowSecurityDefaults(window);
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  if (DEV_SERVER_URL) {
    void window.loadURL(DEV_SERVER_URL);
  } else {
    void window.loadFile(path.join(__dirname, '../renderer/index.html'));
  }

  return window;
}

function registerUiIpcHandlers(uiStateStore: AppUiStateStore): void {
  ipcMain.handle('ui/getState', () => uiStateStore.load());

  ipcMain.handle('ui/savePanelSizes', (_event, panelSizes: AppUiState['panelSizes']) => {
    const current = uiStateStore.load();
    uiStateStore.save({ ...current, panelSizes });
  });

  // GOAL 11 accessibility (01_product_requirements.md §접근성): persist theme/uiScale the same
  // way panel sizes are persisted, so the choice survives across workspaces and app restarts.
  ipcMain.handle('ui/saveAccessibility', (_event, accessibility: AppUiState['accessibility']) => {
    const current = uiStateStore.load();
    uiStateStore.save({ ...current, accessibility });
  });

  // GOAL 12 onboarding: one-way flag, never reset from the renderer.
  ipcMain.handle('ui/dismissOnboarding', () => {
    const current = uiStateStore.load();
    uiStateStore.save({ ...current, onboardingDismissed: true });
  });
}

/**
 * 03_system_architecture.md §7 "사용자가 직접 export할 때만 파일 생성": the save dialog itself is
 * the explicit user action that authorizes writing a file — nothing here runs until the user
 * has already chosen a destination path.
 */
function registerDiagnosticsIpcHandlers(recorder: DiagnosticsRecorder, crashes: CrashReportStore): void {
  ipcMain.handle('diagnostics/export', async (_event, options: { redactPaths: boolean }) => {
    const window = mainWindow;
    const result = window
      ? await dialog.showSaveDialog(window, { defaultPath: 'code-relationship-studio-diagnostics.jsonl' })
      : await dialog.showSaveDialog({ defaultPath: 'code-relationship-studio-diagnostics.jsonl' });
    if (result.canceled || !result.filePath) return { cancelled: true };

    const bundle = buildDiagnosticsExport(recorder, crashes, {
      redactPaths: options.redactPaths,
      appVersion: app.getVersion(),
      platform: process.platform,
    });
    writeDiagnosticsBundle(bundle, result.filePath);
    return { cancelled: false, filePath: result.filePath };
  });
}

app.whenReady().then(() => {
  applySessionSecurityDefaults(session.defaultSession);

  const uiStateStore = createUiStateStore();
  registerUiIpcHandlers(uiStateStore);

  const diagnosticsRecorder = new DiagnosticsRecorder();
  const crashReportStore = createCrashReportStore();
  registerDiagnosticsIpcHandlers(diagnosticsRecorder, crashReportStore);

  // 03_system_architecture.md §7 "crash report 로컬 저장": these two Electron-level events
  // cover every child/renderer process this app spawns (Analysis Utility Process, Plugin Host,
  // the renderer itself) from one place, rather than instrumenting each controller separately.
  app.on('render-process-gone', (_event, _webContents, details) => {
    crashReportStore.recordCrash({ processName: 'renderer', message: `render process gone: ${details.reason}` });
  });
  app.on('child-process-gone', (_event, details) => {
    crashReportStore.recordCrash({
      processName: details.type,
      message: `child process gone: ${details.reason} (exitCode ${details.exitCode})`,
    });
  });
  const memorySampleInterval = setInterval(() => diagnosticsRecorder.sampleMemory(), MEMORY_SAMPLE_INTERVAL_MS);

  const workspaceController = new WorkspaceController(uiStateStore, () => mainWindow);
  workspaceController.registerIpcHandlers(resolveSampleProjectPath());

  const analysisProcess = new AnalysisProcessController();
  const pluginHost = new PluginHostController();
  const projectionCacheStore = createProjectionCacheStore();
  const graphController = new GraphController(analysisProcess, pluginHost, () => mainWindow, diagnosticsRecorder, projectionCacheStore);
  graphController.registerIpcHandlers();
  workspaceController.onFsEvents((workspaceRoot, events) => graphController.handleFsEvents(workspaceRoot, events));

  const editorController = new EditorController(() => workspaceController.getWorkspaceRoot());
  editorController.registerIpcHandlers();

  const searchController = new SearchController(() => workspaceController.getWorkspaceRoot());
  searchController.registerIpcHandlers();

  const crashRecoveryController = new CrashRecoveryController();
  crashRecoveryController.registerIpcHandlers();

  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });

  app.on('before-quit', () => {
    clearInterval(memorySampleInterval);
    void workspaceController.dispose();
    analysisProcess.dispose();
    pluginHost.dispose();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
