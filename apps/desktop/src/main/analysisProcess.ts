import { utilityProcess, type UtilityProcess } from 'electron';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type { CanonicalGraphSnapshot } from '@product/graph-domain';

interface PendingJob {
  resolve: (snapshot: CanonicalGraphSnapshot) => void;
  reject: (error: Error) => void;
}

/**
 * Owns the single Analysis Utility Process and the in-flight indexing job. If the child
 * crashes (e.g. a native-module fault deep inside `@codegraphy-dev/core`'s dependencies —
 * see PROGRESS.md for a confirmed case of this in a build environment without the matching
 * Electron ABI's native rebuild), the pending job is rejected with a clear message instead
 * of hanging forever, and the next `indexWorkspace` call spawns a fresh process
 * (03_system_architecture.md §6: "분석 프로세스 crash: UI는 파일 탐색과 편집을 유지").
 */
export class AnalysisProcessController {
  private child: UtilityProcess | null = null;
  private pendingJobs = new Map<string, PendingJob>();

  private getOrCreateChild(): UtilityProcess {
    if (this.child) return this.child;

    const workerPath = path.join(__dirname, 'analysisWorker.js');
    const child = utilityProcess.fork(workerPath, [], { stdio: 'pipe' });

    child.on('message', (message: { type: string; jobId: string; snapshot?: CanonicalGraphSnapshot; errorMessage?: string }) => {
      const job = this.pendingJobs.get(message.jobId);
      if (!job) return;
      this.pendingJobs.delete(message.jobId);

      if (message.type === 'index/completed' && message.snapshot) {
        job.resolve(message.snapshot);
      } else {
        job.reject(new Error(message.errorMessage ?? 'Analysis failed'));
      }
    });

    child.on('exit', (code) => {
      this.child = null;
      if (this.pendingJobs.size === 0) return;
      const error = new Error(`Analysis engine crashed (exit code ${code})`);
      for (const job of this.pendingJobs.values()) job.reject(error);
      this.pendingJobs.clear();
    });

    this.child = child;
    return child;
  }

  indexWorkspace(workspaceRoot: string): Promise<CanonicalGraphSnapshot> {
    return this.runJob({ type: 'index/start', workspaceRoot });
  }

  /** GOAL 7: re-analyzes only `changedPaths` via the worker's persisted engine handle. */
  refreshWorkspace(workspaceRoot: string, changedPaths: string[]): Promise<CanonicalGraphSnapshot> {
    return this.runJob({ type: 'index/refresh', workspaceRoot, changedPaths });
  }

  private runJob(message: { type: 'index/start' | 'index/refresh'; workspaceRoot: string; changedPaths?: string[] }): Promise<CanonicalGraphSnapshot> {
    const jobId = crypto.randomUUID();
    const child = this.getOrCreateChild();

    return new Promise<CanonicalGraphSnapshot>((resolve, reject) => {
      this.pendingJobs.set(jobId, { resolve, reject });
      child.postMessage({ ...message, jobId });
    });
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
  }
}
