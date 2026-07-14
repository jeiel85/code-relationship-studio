import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { analyzeVb6Workspace, type Vb6WorkspaceFile } from '@product/plugin-host';
import type { PluginAnalysisResult, PluginHostRequest, PluginHostResponse } from '@product/plugin-contract';

type PluginAnalyzer = (files: Vb6WorkspaceFile[]) => PluginAnalysisResult;

/** Extensibility point (08_plugin_and_extension_model.md §6 "Product Plugin API"): a future
 * built-in plugin registers here by id; only VB6 exists today. */
const ANALYZERS: Readonly<Record<string, PluginAnalyzer>> = {
  'product.plugin.vb6': analyzeVb6Workspace,
};

/**
 * Entry point for the Plugin Host process (03_system_architecture.md §2 "Plugin Host" /
 * 08_plugin_and_extension_model.md §3), the sibling of the Analysis Utility Process
 * (analysisWorker.ts) for the SAME crash-isolation reason: a plugin that throws, hangs, or
 * segfaults must only take down this process, never the renderer or main.
 */
process.parentPort.on('message', (event: { data: PluginHostRequest }) => {
  const message = event.data;

  void (async () => {
    try {
      const analyze = ANALYZERS[message.pluginId];
      if (!analyze) throw new Error(`Unknown plugin id: ${message.pluginId}`);

      const files: Vb6WorkspaceFile[] = await Promise.all(
        message.filePaths.map(async (relativePath) => ({
          path: relativePath,
          content: await fs.readFile(path.join(message.workspaceRoot, relativePath), 'utf8'),
        }))
      );

      const result = analyze(files);
      const response: PluginHostResponse = { type: 'analyze/completed', jobId: message.jobId, result };
      process.parentPort.postMessage(response);
    } catch (error) {
      const response: PluginHostResponse = {
        type: 'analyze/failed',
        jobId: message.jobId,
        errorMessage: error instanceof Error ? error.message : String(error),
      };
      process.parentPort.postMessage(response);
    }
  })();
});
