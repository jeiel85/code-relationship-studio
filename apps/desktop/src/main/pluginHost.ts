import { utilityProcess, type UtilityProcess } from 'electron';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type { PluginAnalysisResult, PluginHostRequest, PluginHostResponse } from '@product/plugin-contract';

interface PendingJob {
  pluginId: string;
  resolve: (result: PluginAnalysisResult) => void;
  reject: (error: Error) => void;
  timeoutHandle: ReturnType<typeof setTimeout>;
}

/** 08_plugin_and_extension_model.md §3 "request timeout". */
const REQUEST_TIMEOUT_MS = 10_000;
/** §3 "동일 plugin 연속 crash 시 자동 disable". */
const MAX_CONSECUTIVE_CRASHES = 3;

/**
 * Owns the Plugin Host process — the sibling of `AnalysisProcessController` (same
 * `utilityProcess.fork` crash-isolation pattern), with two capabilities that process doesn't
 * need: a per-request timeout (a plugin can hang without ever exiting, so exit-code detection
 * alone isn't enough), and auto-disabling a plugin after repeated consecutive *crashes*
 * specifically — a plugin that reports a normal `analyze/failed` (it caught its own error,
 * the process is still alive) is a soft failure and does NOT count toward disabling; only a
 * process exit or a timeout (the host had to be killed) counts as a crash.
 */
export class PluginHostController {
  private child: UtilityProcess | null = null;
  private pendingJobs = new Map<string, PendingJob>();
  private consecutiveCrashesByPlugin = new Map<string, number>();
  private disabledPlugins = new Set<string>();

  private getOrCreateChild(): UtilityProcess {
    if (this.child) return this.child;

    const workerPath = path.join(__dirname, 'pluginHostWorker.js');
    const child = utilityProcess.fork(workerPath, [], { stdio: 'pipe' });

    // §3 "plugin stdout/stderr capture" — no dedicated diagnostics UI yet (see PROGRESS.md
    // GOAL 10 notes), surfaced to the main process's own log for now.
    child.stdout?.on('data', (chunk: Buffer) => {
      console.log(`[plugin-host stdout] ${chunk.toString('utf8').trimEnd()}`);
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      console.error(`[plugin-host stderr] ${chunk.toString('utf8').trimEnd()}`);
    });

    child.on('message', (message: PluginHostResponse) => {
      const job = this.pendingJobs.get(message.jobId);
      if (!job) return;
      this.pendingJobs.delete(message.jobId);
      clearTimeout(job.timeoutHandle);

      if (message.type === 'analyze/completed') {
        this.recordSuccess(job.pluginId);
        job.resolve(message.result);
      } else {
        // A graceful failure response: the plugin process is still alive and well-behaved,
        // so this is NOT counted as a crash.
        job.reject(new Error(message.errorMessage));
      }
    });

    child.on('exit', (code) => {
      this.child = null;
      if (this.pendingJobs.size === 0) return;
      const error = new Error(`Plugin host crashed (exit code ${code})`);
      for (const [, job] of this.pendingJobs) {
        clearTimeout(job.timeoutHandle);
        this.recordCrash(job.pluginId);
        job.reject(error);
      }
      this.pendingJobs.clear();
    });

    this.child = child;
    return child;
  }

  private recordCrash(pluginId: string): void {
    const crashes = (this.consecutiveCrashesByPlugin.get(pluginId) ?? 0) + 1;
    this.consecutiveCrashesByPlugin.set(pluginId, crashes);
    if (crashes >= MAX_CONSECUTIVE_CRASHES) {
      this.disabledPlugins.add(pluginId);
      console.error(`[PluginHostController] disabling plugin "${pluginId}" after ${crashes} consecutive crashes`);
    }
  }

  private recordSuccess(pluginId: string): void {
    this.consecutiveCrashesByPlugin.set(pluginId, 0);
  }

  isDisabled(pluginId: string): boolean {
    return this.disabledPlugins.has(pluginId);
  }

  async analyze(pluginId: string, workspaceRoot: string, filePaths: string[]): Promise<PluginAnalysisResult> {
    if (this.disabledPlugins.has(pluginId)) {
      throw new Error(`Plugin "${pluginId}" is disabled after ${MAX_CONSECUTIVE_CRASHES} consecutive crashes`);
    }

    const jobId = crypto.randomUUID();
    const child = this.getOrCreateChild();

    return new Promise<PluginAnalysisResult>((resolve, reject) => {
      const timeoutHandle = setTimeout(() => {
        if (!this.pendingJobs.delete(jobId)) return;
        this.recordCrash(pluginId);
        // A hung plugin can't be reasoned with from here — kill the whole host so the NEXT
        // request gets a fresh process instead of queuing behind a wedged one forever.
        this.child?.kill();
        reject(new Error(`Plugin "${pluginId}" timed out after ${REQUEST_TIMEOUT_MS}ms`));
      }, REQUEST_TIMEOUT_MS);

      this.pendingJobs.set(jobId, { pluginId, resolve, reject, timeoutHandle });
      const request: PluginHostRequest = { type: 'analyze', jobId, pluginId, workspaceRoot, filePaths };
      child.postMessage(request);
    });
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
  }
}
