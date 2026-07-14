import { CodegraphyAdapter, type CodegraphyWorkspaceEngineHandle } from '@product/codegraphy-adapter';

interface IndexStartMessage {
  type: 'index/start';
  jobId: string;
  workspaceRoot: string;
}

interface IndexRefreshMessage {
  type: 'index/refresh';
  jobId: string;
  workspaceRoot: string;
  changedPaths: string[];
}

type WorkerMessage = IndexStartMessage | IndexRefreshMessage;

const adapter = new CodegraphyAdapter();
let currentEngine: { workspaceRoot: string; handle: CodegraphyWorkspaceEngineHandle } | null = null;

async function getEngine(workspaceRoot: string): Promise<CodegraphyWorkspaceEngineHandle> {
  if (currentEngine && currentEngine.workspaceRoot === workspaceRoot) return currentEngine.handle;
  const handle = await adapter.openWorkspaceEngine(workspaceRoot);
  currentEngine = { workspaceRoot, handle };
  return handle;
}

/**
 * Entry point for the Analysis Utility Process (03_system_architecture.md §2). Runs the
 * CodeGraphy adapter off the main thread so a slow or crashing analysis never freezes or
 * takes down the renderer — only this process dies, and the main process observes that
 * via `UtilityProcess`'s `exit` event (see analysisProcess.ts). Keeps one
 * `CodegraphyWorkspaceEngineHandle` alive across messages (module-level state, this process
 * lives for the app session) so GOAL 7's `index/refresh` can call `applyChangedFiles`
 * instead of re-discovering and re-analyzing the whole workspace on every save.
 */
process.parentPort.on('message', (event: { data: WorkerMessage }) => {
  const message = event.data;

  void (async () => {
    try {
      const engine = await getEngine(message.workspaceRoot);
      const snapshot =
        message.type === 'index/start' ? await engine.index() : await engine.applyChangedFiles(message.changedPaths);
      process.parentPort.postMessage({ type: 'index/completed', jobId: message.jobId, snapshot });
    } catch (error) {
      process.parentPort.postMessage({
        type: 'index/failed',
        jobId: message.jobId,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
    }
  })();
});
