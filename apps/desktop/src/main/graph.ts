import { ipcMain, type BrowserWindow } from 'electron';
import * as path from 'node:path';
import { z } from 'zod';
import { CanonicalGraphIndex, diffCanonicalGraphs, ProjectionCacheStore, type NeighborhoodResult, type BoundedPathResult } from '@product/graph-query';
import type { CanonicalGraphSnapshot, CanonicalGraphNode } from '@product/graph-domain';
import type { WorkspaceFsEvent } from '@product/file-operations';
import { computeWorkspaceId, ENGINE_VERSION } from '@product/codegraphy-adapter';
import { mapPluginResultToCanonicalGraph, type MappedPluginGraph } from '@product/plugin-host';
import { VB6_FILE_EXTENSIONS, VB6_PLUGIN_MANIFEST } from '@product/plugin-contract';
import { RipgrepSearch } from '@product/search';
import type { DiagnosticsRecorder } from '@product/diagnostics';
import type { AnalysisProcessController } from './analysisProcess';
import type { PluginHostController } from './pluginHost';

const WorkspaceRootSchema = z.string().min(1);
const NeighborhoodArgsSchema = z.object({
  nodeId: z.string(),
  depth: z.number().int().min(1).max(10),
  direction: z.enum(['in', 'out', 'both']).optional(),
  // GOAL 8 "impact mode" node limit: caps how many neighborhood nodes are returned so a
  // highly-connected focus node doesn't dump thousands of nodes on the canvas at once.
  limit: z.number().int().min(1).max(2000).optional(),
});
const BoundedPathArgsSchema = z.object({
  fromId: z.string(),
  toId: z.string(),
  maxDepth: z.number().int().min(1).max(30),
  maxPaths: z.number().int().min(1).max(100),
});

// GOAL 8 "path node limit와 timeout 처리": a hard ceiling independent of what the caller
// requests, so a malformed/adversarial IPC payload can't force an unbounded search.
const MAX_PATH_TIMEOUT_MS = 3000;

function parseIpcArg<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Invalid IPC payload: ${result.error.message}`);
  return result.data;
}

export interface FocusNeighborhood {
  focusNode: CanonicalGraphNode;
  neighborhood: NeighborhoodResult;
}

// GOAL 7 "branch change handling": a batch this large (e.g. a git checkout/branch switch)
// won't benefit from per-file incremental analysis — a full re-index is more predictable.
const BRANCH_CHANGE_FILE_COUNT_THRESHOLD = 50;

/** GOAL 10: appends a Plugin Host result (e.g. the VB6 analyzer's mapped graph) onto the main
 * engine's snapshot. No id collision handling is needed — plugin node/edge ids are hashed with
 * the plugin's own id in the input (see `@product/plugin-host`'s `mapPluginResultToCanonicalGraph`),
 * so they occupy a disjoint id space from anything `@product/codegraphy-adapter` produces. */
export function mergeCanonicalGraph(base: CanonicalGraphSnapshot, extra: MappedPluginGraph | null): CanonicalGraphSnapshot {
  if (!extra || extra.nodes.length === 0) return base;
  return { ...base, nodes: [...base.nodes, ...extra.nodes], edges: [...base.edges, ...extra.edges] };
}

/** GOAL 10: when the main engine fails entirely but a plugin still produced a graph, build a
 * standalone snapshot from the plugin's output alone instead of surfacing a hard error — the
 * Plugin Host is architecturally independent of the Analysis Utility Process precisely so a
 * VB6-only workspace can still show something even if the main engine can't run at all. */
export function buildPluginOnlySnapshot(workspaceId: string, extra: MappedPluginGraph): CanonicalGraphSnapshot {
  return {
    schemaVersion: 1,
    workspaceId,
    generatedAt: new Date().toISOString(),
    engine: { id: VB6_PLUGIN_MANIFEST.id, version: VB6_PLUGIN_MANIFEST.version },
    nodes: extra.nodes,
    edges: extra.edges,
  };
}

/** GOAL 8 "impact mode" node limit: keeps only the first `limit` neighborhood nodes (by id,
 * same deterministic order CanonicalGraphIndex.neighborhood already sorts by) and drops any
 * edge that would dangle — i.e. reference a node no longer in the truncated set. */
export function truncateNeighborhood(focusNodeId: string, neighborhood: NeighborhoodResult, limit: number): NeighborhoodResult {
  if (neighborhood.nodes.length <= limit) return neighborhood;
  const nodes = neighborhood.nodes.slice(0, limit);
  const survivingIds = new Set([focusNodeId, ...nodes.map((n) => n.id)]);
  const edges = neighborhood.edges.filter((e) => survivingIds.has(e.sourceId) && survivingIds.has(e.targetId));
  return { nodes, edges };
}

/** Owns the current CanonicalGraphSnapshot, answers neighborhood queries, and keeps the
 * graph in sync with the open workspace's file watcher via incremental patches. */
export class GraphController {
  private index: CanonicalGraphIndex | null = null;
  private currentSnapshot: CanonicalGraphSnapshot | null = null;
  private currentWorkspaceRoot: string | null = null;
  private refreshChain: Promise<void> = Promise.resolve();

  private readonly ripgrep = new RipgrepSearch();

  constructor(
    private readonly analysisProcess: AnalysisProcessController,
    private readonly pluginHost: PluginHostController,
    private readonly getMainWindow: () => BrowserWindow | null,
    // 03_system_architecture.md §7 "index phase별 시간" / "node/edge 수": optional so existing
    // callers/tests that don't care about diagnostics don't need to construct one.
    private readonly diagnosticsRecorder?: DiagnosticsRecorder,
    // GOAL 3/12-5: optional so existing callers/tests that don't care about the projection
    // cache don't need to construct one -- same pattern as diagnosticsRecorder above.
    private readonly projectionCache?: ProjectionCacheStore
  ) {}

  private setSnapshot(workspaceRoot: string, snapshot: CanonicalGraphSnapshot): void {
    this.currentWorkspaceRoot = workspaceRoot;
    this.currentSnapshot = snapshot;
    this.index = new CanonicalGraphIndex(snapshot);
  }

  /** Body of the `graph/indexWorkspace` IPC handler, pulled out to a plain method so the
   * cache/reconcile logic can be unit-tested in vitest without an Electron runtime --
   * `registerIpcHandlers` below just wires this to `ipcMain`. */
  async indexWorkspace(root: string): Promise<CanonicalGraphSnapshot> {
    const startedAt = Date.now();

    // GOAL 3/12-5 projection cache: a hit lets a reopened workspace show its last-known
    // graph immediately instead of waiting on a full Analysis Utility Process boot + scan.
    // The cache key has no content fingerprint (03_system_architecture.md §5.2's "workspace
    // settings fingerprint"/"plugin set fingerprint" are a known, documented gap — see
    // PROGRESS.md GOAL 3), so a hit alone can't prove the workspace is unchanged since the
    // cache was written. `reconcileInBackground` closes that gap by running the same full
    // index afterward and pushing a `graph/patch` for whatever actually changed, reusing the
    // exact GOAL 7 diff/patch machinery below.
    const cached = this.projectionCache?.load({ workspaceId: computeWorkspaceId(root), schemaVersion: 1, engineVersion: ENGINE_VERSION });
    if (cached?.status === 'hit') {
      this.setSnapshot(root, cached.snapshot);
      this.diagnosticsRecorder?.recordPhaseTiming('index-workspace-cache-hit', Date.now() - startedAt);
      this.diagnosticsRecorder?.recordGraphSize(cached.snapshot.nodes.length, cached.snapshot.edges.length);
      this.reconcileInBackground(root, cached.snapshot);
      return cached.snapshot satisfies CanonicalGraphSnapshot;
    }

    const snapshot = await this.indexFresh(root);
    this.setSnapshot(root, snapshot);
    this.diagnosticsRecorder?.recordPhaseTiming('index-workspace', Date.now() - startedAt);
    this.diagnosticsRecorder?.recordGraphSize(snapshot.nodes.length, snapshot.edges.length);
    return snapshot satisfies CanonicalGraphSnapshot;
  }

  registerIpcHandlers(): void {
    ipcMain.handle('graph/indexWorkspace', async (_event, workspaceRoot: unknown) => this.indexWorkspace(parseIpcArg(WorkspaceRootSchema, workspaceRoot)));

    ipcMain.handle('graph/neighborhood', (_event, args: unknown): FocusNeighborhood => {
      const { nodeId, depth, direction, limit } = parseIpcArg(NeighborhoodArgsSchema, args);
      if (!this.index) throw new Error('No graph has been indexed yet');
      const focusNode = this.index.getNode(nodeId);
      if (!focusNode) throw new Error(`Unknown node id: ${nodeId}`);
      const neighborhood = this.index.neighborhood(nodeId, { depth, direction });
      return { focusNode, neighborhood: limit ? truncateNeighborhood(nodeId, neighborhood, limit) : neighborhood };
    });

    ipcMain.handle('graph/boundedPath', (_event, args: unknown): BoundedPathResult => {
      const { fromId, toId, maxDepth, maxPaths } = parseIpcArg(BoundedPathArgsSchema, args);
      if (!this.index) throw new Error('No graph has been indexed yet');
      return this.index.boundedPath(fromId, toId, { maxDepth, maxPaths, timeoutMs: MAX_PATH_TIMEOUT_MS });
    });
  }

  /** Runs the main engine and the VB6 plugin, merges whatever succeeded into a single
   * snapshot, and persists it to the projection cache. Only fails (throws) when neither
   * produced anything — GOAL 10's plugin-independent-of-main-engine architecture. Shared by
   * the cache-miss path in `graph/indexWorkspace` and by `reconcileInBackground`, so a fresh
   * index is always computed the same way regardless of whether it started from a cache hit. */
  private async indexFresh(root: string): Promise<CanonicalGraphSnapshot> {
    const [mainResult, pluginResult] = await Promise.allSettled([this.analysisProcess.indexWorkspace(root), this.indexVb6Plugin(root)]);

    if (mainResult.status === 'fulfilled') {
      const snapshot = mergeCanonicalGraph(mainResult.value, pluginResult.status === 'fulfilled' ? pluginResult.value : null);
      this.projectionCache?.save(snapshot);
      return snapshot;
    }

    this.diagnosticsRecorder?.recordAnalyzerError('main-analysis-engine');
    if (pluginResult.status === 'fulfilled' && pluginResult.value.nodes.length > 0) {
      console.error('[GraphController] main analysis engine failed; showing the plugin-only graph instead:', mainResult.reason);
      // Deliberately not cached: its `engine` field is the VB6 plugin's, not
      // ENGINE_VERSION, so a later cache lookup keyed on ENGINE_VERSION would miss anyway
      // and always retry the main engine -- the correct default (prefer a real result).
      return buildPluginOnlySnapshot(computeWorkspaceId(root), pluginResult.value);
    }

    throw mainResult.reason;
  }

  /** GOAL 10: finds any `@product/plugin-contract` `VB6_FILE_EXTENSIONS` files in the
   * workspace and, only if there are any, sends them to the Plugin Host for analysis. Returns
   * an empty graph (not a rejection) when there's nothing VB6-shaped to analyze, so callers
   * never need to special-case "no VB6 files" as an error. */
  private async indexVb6Plugin(workspaceRoot: string): Promise<MappedPluginGraph> {
    const allFiles = await this.ripgrep.listFiles(workspaceRoot, { timeoutMs: 5000 });
    const vb6Files = allFiles.filter((filePath) => VB6_FILE_EXTENSIONS.some((ext) => filePath.toLowerCase().endsWith(ext)));
    if (vb6Files.length === 0) return { nodes: [], edges: [] };

    const result = await this.pluginHost.analyze(VB6_PLUGIN_MANIFEST.id, workspaceRoot, vb6Files);
    return mapPluginResultToCanonicalGraph(computeWorkspaceId(workspaceRoot), VB6_PLUGIN_MANIFEST.id, result);
  }

  /** GOAL 7: hook this up to WorkspaceController.onFsEvents so a save triggers a targeted
   * re-analysis instead of a full re-index, and the renderer gets a diff, not a replace. */
  handleFsEvents(workspaceRoot: string, events: WorkspaceFsEvent[]): void {
    if (workspaceRoot !== this.currentWorkspaceRoot || !this.currentSnapshot) return;
    // Runs are chained (not fired in parallel) so a burst of saves can't race two
    // `applyChangedFiles` calls against the same engine handle at once.
    this.refreshChain = this.refreshChain.then(() => this.refreshFromEvents(workspaceRoot, events));
  }

  /** Follows up a projection-cache hit with a real full index, so a workspace that changed
   * while the app was closed (the cache key has no content fingerprint -- see the comment at
   * the `graph/indexWorkspace` cache lookup) converges to the true state instead of silently
   * staying stale until the next file save. Chained on `refreshChain` -- the same queue
   * `handleFsEvents` uses -- so this can't race a live save into the same engine handle. */
  private reconcileInBackground(root: string, baseSnapshot: CanonicalGraphSnapshot): void {
    this.refreshChain = this.refreshChain.then(async () => {
      try {
        const freshSnapshot = await this.indexFresh(root);
        // The user may have closed this workspace and opened another one while the
        // reconcile was in flight -- don't clobber whatever is now on screen.
        if (root !== this.currentWorkspaceRoot) return;
        const patch = diffCanonicalGraphs(baseSnapshot, freshSnapshot);
        this.setSnapshot(root, freshSnapshot);
        this.getMainWindow()?.webContents.send('graph/patch', patch);
      } catch (error) {
        // The cache hit already showed something on screen; a failed reconcile just means
        // we keep serving that cached snapshot -- same graceful-degradation posture as
        // refreshFromEvents below.
        console.error('[GraphController] background cache reconcile failed:', error);
      }
    });
  }

  private async refreshFromEvents(workspaceRoot: string, events: WorkspaceFsEvent[]): Promise<void> {
    const fileEvents = events.filter((e) => e.type !== 'addDir' && e.type !== 'unlinkDir');
    const baseSnapshot = this.currentSnapshot;
    if (fileEvents.length === 0 || !baseSnapshot) return;

    try {
      const nextSnapshot =
        fileEvents.length > BRANCH_CHANGE_FILE_COUNT_THRESHOLD
          ? await this.analysisProcess.indexWorkspace(workspaceRoot)
          : await this.analysisProcess.refreshWorkspace(
              workspaceRoot,
              fileEvents.map((e) => path.join(workspaceRoot, e.path))
            );

      const patch = diffCanonicalGraphs(baseSnapshot, nextSnapshot);
      this.setSnapshot(workspaceRoot, nextSnapshot);
      this.getMainWindow()?.webContents.send('graph/patch', patch);
    } catch (error) {
      // A failed/crashed refresh must not corrupt the graph currently on screen — keep
      // serving the last good snapshot and surface the failure for diagnostics only.
      console.error('[GraphController] incremental refresh failed:', error);
    }
  }
}
