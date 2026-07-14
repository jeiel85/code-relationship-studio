import type {
  IGraphData,
  IGraphNode,
  IGraphEdge,
  IndexCodeGraphyWorkspaceOptions,
  IndexCodeGraphyWorkspaceResult,
  IGraphEdgeSource,
} from '@codegraphy-dev/core';
import * as crypto from 'node:crypto';
import * as path from 'node:path';
import * as fs from 'node:fs';
import type {
  CanonicalGraphSnapshot,
  CanonicalGraphNode,
  CanonicalGraphEdge,
  CanonicalNodeKind,
  CanonicalEdgeKind,
  RelationEvidence,
  SourceRange,
  WorkspaceIndexStatus,
} from '@product/graph-domain';

// Exported (not just used internally) so apps/desktop's GraphController can build a
// ProjectionCacheStore cache key without having to run the engine first.
export const ENGINE_ID = '@codegraphy-dev/core';
export const ENGINE_VERSION = '1.7.2';

/**
 * GOAL 10: exported (not just used internally) so `apps/desktop`'s GraphController can derive
 * the SAME workspaceId for a Plugin Host result (e.g. the VB6 analyzer) that it would get from
 * this adapter for the same workspace root, whether or not the main `@codegraphy-dev/core`
 * engine actually ran — keeps node ids stable across app restarts either way.
 */
export function computeWorkspaceId(workspaceRoot: string): string {
  return crypto
    .createHash('sha256')
    .update(process.platform === 'win32' ? workspaceRoot.toLowerCase() : workspaceRoot)
    .digest('hex')
    .slice(0, 16);
}

export interface CacheQuarantineResult {
  quarantined: boolean;
  quarantinePath?: string;
  reason?: string;
}

/**
 * GOAL 11 (03_system_architecture.md §6 "cache corruption: cache 격리 후 재인덱싱" /
 * 13_acceptance_criteria.md E "cache corruption을 감지하고 복구한다"). `@codegraphy-dev/core`
 * keeps its own on-disk cache at `<workspaceRoot>/.codegraphy/` (`meta.json`, `settings.json`,
 * `graph.lbug`) — confirmed by direct inspection, not documented by upstream. This is a
 * PROACTIVE check run before indexing (not a reactive parse of upstream's error messages,
 * which are opaque and could mean anything): if `meta.json` or `settings.json` exists but
 * isn't valid JSON — the shape a partially-written file from a killed process would have —
 * the whole `.codegraphy` directory is renamed aside (quarantined) so upstream starts a
 * completely fresh index instead of reading a half-written file. Quarantined directories are
 * left on disk (not deleted) in case they're useful for diagnosing what went wrong.
 */
export function quarantineCorruptedCache(workspaceRoot: string): CacheQuarantineResult {
  const cacheDir = path.join(workspaceRoot, '.codegraphy');
  if (!fs.existsSync(cacheDir)) return { quarantined: false };

  for (const fileName of ['meta.json', 'settings.json']) {
    const filePath = path.join(cacheDir, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch (error) {
      const quarantinePath = `${cacheDir}.corrupted-${Date.now()}`;
      fs.renameSync(cacheDir, quarantinePath);
      return { quarantined: true, quarantinePath, reason: `${fileName} is not valid JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  return { quarantined: false };
}

/**
 * `@codegraphy-dev/core` is ESM-only (`"type": "module"`). This package compiles to
 * CommonJS (Electron's main/utility processes run on Electron 31's bundled Node 20.18.0,
 * confirmed empirically to NOT support synchronous `require()` of ESM — it throws
 * ERR_REQUIRE_ESM). A dynamic `import()` works from CommonJS on every Node version, so the
 * whole module is loaded lazily through this cached promise instead of a static import.
 */
let coreModulePromise: Promise<typeof import('@codegraphy-dev/core')> | null = null;
function loadCore(): Promise<typeof import('@codegraphy-dev/core')> {
  if (!coreModulePromise) {
    coreModulePromise = import('@codegraphy-dev/core');
  }
  return coreModulePromise;
}

/**
 * `IGraphNode.symbol.range` / `IAnalysisRange` are 1-based (tree-sitter row/col + 1,
 * see @codegraphy-dev/core dist/index.js `createRange`). The product's SourceRange
 * contract is 0-based, so every conversion must subtract 1.
 */
function toSourceRange(filePath: string, range: {
  startLine: number;
  startColumn?: number;
  endLine: number;
  endColumn?: number;
}): SourceRange {
  return {
    path: filePath,
    start: { line: range.startLine - 1, column: (range.startColumn ?? 1) - 1 },
    end: { line: range.endLine - 1, column: (range.endColumn ?? 1) - 1 },
  };
}

// A plain object literal with a `constructor` key widens that entry's value type to
// `string` (collides with `Object.prototype.constructor`) — use a Map instead.
const NODE_KIND_BY_SYMBOL_KIND: ReadonlyMap<string, CanonicalNodeKind> = new Map([
  ['class', 'class'],
  ['interface', 'interface'],
  ['struct', 'struct'],
  ['enum', 'enum'],
  ['type', 'typeAlias'],
  ['typealias', 'typeAlias'],
  ['function', 'function'],
  ['method', 'method'],
  ['constructor', 'constructor'],
  ['property', 'property'],
  ['field', 'field'],
  ['variable', 'variable'],
  ['local', 'variable'],
  ['global', 'variable'],
  ['constant', 'constant'],
  ['parameter', 'parameter'],
  ['namespace', 'namespace'],
  ['module', 'module'],
  ['package', 'package'],
  ['test', 'test'],
]);

const EDGE_KIND_MAP: Partial<Record<string, CanonicalEdgeKind>> = {
  contains: 'contains',
  nests: 'contains',
  import: 'imports',
  include: 'imports',
  using: 'imports',
  'type-import': 'typeImports',
  type: 'typeOf',
  call: 'calls',
  inherit: 'inherits',
  implements: 'implements',
  overrides: 'overrides',
  reference: 'references',
  event: 'references',
  load: 'dependsOn',
};

/** GOAL 9: node kinds that declare a type rather than something invocable — see the
 * "call resolved to a type, not a member" remapping in `mapEdge`. */
const TYPE_NODE_KINDS: ReadonlySet<CanonicalNodeKind> = new Set(['class', 'interface', 'struct', 'enum', 'typeAlias']);

interface CanonicalNodeFields {
  kind: CanonicalNodeKind;
  name: string;
  qualifiedName: string;
  language: string | undefined;
  filePath: string | undefined;
  signature: string | undefined;
  range: { startLine: number; startColumn?: number; endLine: number; endColumn?: number } | undefined;
}

/** Wraps `@codegraphy-dev/core` and maps its output into the product's CanonicalGraph model. No upstream type leaves this module. */
export class CodegraphyAdapter {
  /**
   * `indexCodeGraphyWorkspace` alone only returns file/folder-level nodes with zero
   * edges — it does not project the symbol graph (confirmed by running it against a
   * fixture: base `result.graph` came back as file nodes only, no edges). The public,
   * version-stable way to get the full symbol graph is to feed the per-file analysis
   * cache into `buildSymbolNodesAndEdges` (symbol/variable nodes + contains/call/import
   * edges) and `buildWorkspaceGraphData` (file/folder structure + non-symbol relations),
   * then merge both. `buildWorkspaceGraphDataFromAnalysis`'s `nodeVisibility` gate would
   * do this in one call, but its node-type ids (e.g. `'symbol:function'`) are internal
   * to `graphControls/defaults` and are not exported from the package — depending on
   * them would silently break on an upstream update we can't type-check against.
   */
  async indexWorkspace(
    workspacePath: string,
    options?: Pick<IndexCodeGraphyWorkspaceOptions, 'signal' | 'onProgress' | 'maxFiles' | 'include' | 'filterPatterns' | 'disabledPlugins'>
  ): Promise<CanonicalGraphSnapshot> {
    const workspaceRoot = path.resolve(workspacePath);
    const workspaceId = this.makeWorkspaceId(workspaceRoot);
    const disabledPlugins = new Set<string>(options?.disabledPlugins ?? []);
    quarantineCorruptedCache(workspaceRoot);
    const core = await loadCore();

    const result = await core.indexCodeGraphyWorkspace({
      workspaceRoot,
      includeCorePlugins: true,
      respectGitignore: true,
      ...options,
    });

    return this.mapIndexResult(core, workspaceId, workspaceRoot, result, disabledPlugins);
  }

  /**
   * GOAL 7: `indexWorkspace` re-discovers and re-analyzes every file on each call — fine for
   * the first index, wasteful for "one file changed". `createCodeGraphyWorkspaceEngine`
   * keeps discovery/analysis state in memory so `applyChangedFiles` only re-analyzes the
   * given paths; both it and the initial `.index()` return the same
   * `IndexCodeGraphyWorkspaceResult` shape, so they share the same mapping path.
   * The caller (apps/desktop's Analysis Utility Process) owns the engine's lifetime — one
   * per open workspace, created via this method and reused across refreshes.
   */
  async openWorkspaceEngine(
    workspacePath: string,
    options?: Pick<IndexCodeGraphyWorkspaceOptions, 'filterPatterns' | 'disabledPlugins'>
  ): Promise<CodegraphyWorkspaceEngineHandle> {
    const workspaceRoot = path.resolve(workspacePath);
    const workspaceId = this.makeWorkspaceId(workspaceRoot);
    const disabledPlugins = new Set<string>(options?.disabledPlugins ?? []);
    quarantineCorruptedCache(workspaceRoot);
    const core = await loadCore();

    const engine = core.createCodeGraphyWorkspaceEngine({
      workspaceRoot,
      includeCorePlugins: true,
      respectGitignore: true,
      ...options,
    });

    return new CodegraphyWorkspaceEngineHandle(engine, (result) =>
      this.mapIndexResult(core, workspaceId, workspaceRoot, result, disabledPlugins)
    );
  }

  private mapIndexResult(
    core: Awaited<ReturnType<typeof loadCore>>,
    workspaceId: string,
    workspaceRoot: string,
    result: IndexCodeGraphyWorkspaceResult,
    disabledPlugins: Set<string>
  ): CanonicalGraphSnapshot {
    const fileAnalysis = new Map(
      Object.keys(result.cache.files).map((filePath) => [filePath, result.cache.files[filePath].analysis] as const)
    );
    const cacheFiles: Record<string, { size?: number }> = {};
    for (const filePath of Object.keys(result.cache.files)) {
      cacheFiles[filePath] = { size: result.cache.files[filePath].size };
    }

    const fileConnections = core.projectFileAnalysisConnections(fileAnalysis, workspaceRoot, {
      includeSymbolEndpointRelations: true,
    });
    const fileGraph = core.buildWorkspaceGraphData({
      cacheFiles,
      directoryPaths: result.directories,
      disabledPlugins,
      fileConnections,
      gitIgnoredPaths: result.gitIgnoredPaths ?? [],
      showOrphans: true,
      churnCounts: {},
      workspaceRoot,
      getPluginForFile: () => undefined,
    });
    const symbolGraph = core.buildSymbolNodesAndEdges(fileAnalysis, workspaceRoot, { cacheFiles });

    const combined: IGraphData = {
      nodes: [...fileGraph.nodes, ...symbolGraph.nodes],
      edges: [...fileGraph.edges, ...symbolGraph.edges],
    };

    // GOAL 9: `core.isExternalPackageNodeId` is upstream's own, public way to recognize the
    // synthetic package node it creates for an unresolved import specifier (confirmed by
    // direct probing: `buildWorkspaceGraphData` already emits a `pkg:<specifier>` node + a
    // file->pkg edge for an import that can't resolve — it is NOT silently dropped, unlike
    // `buildSymbolNodesAndEdges`, which has no symbol to attach an unresolved call to and
    // omits the relation entirely). Computed here (not inside `mapGraph`) because it needs
    // the loaded `core` module, which `mapGraph` deliberately doesn't require so tests can
    // call it synchronously with a hand-built `IGraphData`.
    const externalPackageRawIds = new Set<string>(
      combined.nodes.filter((n: IGraphNode) => core.isExternalPackageNodeId(n.id)).map((n: IGraphNode) => n.id)
    );

    return this.mapGraph(workspaceId, combined, externalPackageRawIds);
  }

  async status(workspaceRoot: string): Promise<WorkspaceIndexStatus> {
    const core = await loadCore();
    const upstream = core.readCodeGraphyWorkspaceStatus(path.resolve(workspaceRoot));
    return {
      workspaceRoot: upstream.workspaceRoot,
      state: upstream.state,
      hasCache: upstream.hasGraphCache,
      staleReasons: upstream.staleReasons,
      detail: upstream.detail,
    };
  }

  /**
   * Exposed separately so GOAL 3's query layer and tests can map a raw `IGraphData` without
   * re-indexing. `externalPackageRawIds` defaults to empty (a hand-built test fixture with a
   * `'package'`-typed node is treated as an ordinary local package, same as before GOAL 9)
   * since recognizing a real unresolved-external node requires the loaded `core` module
   * (see `mapIndexResult`).
   */
  mapGraph(workspaceId: string, graph: IGraphData, externalPackageRawIds: ReadonlySet<string> = new Set()): CanonicalGraphSnapshot {
    const fieldsByRawId = new Map<string, CanonicalNodeFields>();
    const canonicalIdByRawId = new Map<string, string>();
    for (const cgNode of graph.nodes) {
      const fields = this.computeCanonicalNodeFields(cgNode, externalPackageRawIds);
      fieldsByRawId.set(cgNode.id, fields);
      canonicalIdByRawId.set(cgNode.id, this.makeNodeId(workspaceId, fields));
    }

    const parentRawIdByRawId = new Map<string, string>();
    for (const cgEdge of graph.edges) {
      if (cgEdge.kind === 'contains' || cgEdge.kind === 'nests') {
        parentRawIdByRawId.set(cgEdge.to, cgEdge.from);
      }
    }

    const nodes: CanonicalGraphNode[] = [];
    for (const cgNode of graph.nodes) {
      const canonical = this.mapNode(cgNode, fieldsByRawId, canonicalIdByRawId, parentRawIdByRawId);
      if (canonical) nodes.push(canonical);
    }

    const edges: CanonicalGraphEdge[] = [];
    for (const cgEdge of graph.edges) {
      if (cgEdge.kind === 'contains' || cgEdge.kind === 'nests') continue;
      const canonical = this.mapEdge(cgEdge, workspaceId, canonicalIdByRawId, graph, externalPackageRawIds);
      if (canonical) edges.push(canonical);
    }

    return {
      schemaVersion: 1,
      workspaceId,
      generatedAt: new Date().toISOString(),
      engine: { id: ENGINE_ID, version: ENGINE_VERSION },
      nodes,
      edges,
    };
  }

  /**
   * Canonical fields, computed once per raw node so both the id hash (04_graph_domain_model.md
   * §6: `sha256(workspaceId + language + repo-relative-path + kind + qualifiedName + signature)`)
   * and the mapped CanonicalGraphNode are derived from the exact same values.
   */
  private computeCanonicalNodeFields(cgNode: IGraphNode, externalPackageRawIds: ReadonlySet<string>): CanonicalNodeFields {
    const kind = this.mapNodeKind(cgNode, externalPackageRawIds);
    const filePath = cgNode.symbol?.filePath ?? (kind === 'file' || kind === 'directory' || kind === 'package' ? cgNode.id : undefined);
    return {
      kind,
      name: cgNode.symbol?.name ?? cgNode.label,
      qualifiedName: cgNode.id,
      language: cgNode.symbol?.language,
      filePath,
      signature: cgNode.symbol?.signature,
      range: cgNode.symbol?.range,
    };
  }

  private mapNode(
    cgNode: IGraphNode,
    fieldsByRawId: Map<string, CanonicalNodeFields>,
    canonicalIdByRawId: Map<string, string>,
    parentRawIdByRawId: Map<string, string>
  ): CanonicalGraphNode | null {
    try {
      const fields = fieldsByRawId.get(cgNode.id);
      if (!fields) return null;
      const parentRawId = parentRawIdByRawId.get(cgNode.id);

      return {
        id: canonicalIdByRawId.get(cgNode.id)!,
        kind: fields.kind,
        name: fields.name,
        qualifiedName: fields.qualifiedName,
        language: fields.language,
        location:
          fields.range && fields.filePath ? toSourceRange(fields.filePath, fields.range) : undefined,
        parentId: parentRawId ? canonicalIdByRawId.get(parentRawId) : undefined,
        sourceIds: [{ provider: ENGINE_ID, id: cgNode.id }],
        metadata: {},
      };
    } catch {
      return null;
    }
  }

  private mapEdge(
    cgEdge: IGraphEdge,
    workspaceId: string,
    canonicalIdByRawId: Map<string, string>,
    graph: IGraphData,
    externalPackageRawIds: ReadonlySet<string>
  ): CanonicalGraphEdge | null {
    try {
      const sourceId = canonicalIdByRawId.get(cgEdge.from);
      const targetId = canonicalIdByRawId.get(cgEdge.to);
      if (!sourceId || !targetId) return null;

      const kind = this.mapEdgeKind(cgEdge.kind);
      // GOAL 9: upstream's `IAnalysisRelation`/`IGraphEdge` carry no confidence grading beyond
      // "did this resolve to a real target" (see 05_indexing_and_language_analysis.md §6 /
      // PROGRESS.md's GOAL 9 notes) — an edge pointing at a recognized external-package node
      // IS the one case we can honestly call out; everything else stays 'inferred' rather
      // than overclaiming 'exact', since upstream never confirms disambiguation confidence.
      const isUnresolved = externalPackageRawIds.has(cgEdge.to);
      const edgeId = crypto
        .createHash('sha256')
        .update(`${workspaceId}:${cgEdge.id}`)
        .digest('hex')
        .slice(0, 16);

      const fromNode = graph.nodes.find((n: IGraphNode) => n.id === cgEdge.from);
      const toNode = graph.nodes.find((n: IGraphNode) => n.id === cgEdge.to);

      // GOAL 9 finding: calling a method through an interface/base-class-typed reference (e.g.
      // `shape.area()` where `shape: Shape`) can resolve upstream to the TYPE itself rather
      // than any specific member — empirically confirmed against a real C# fixture. A 'calls'
      // edge pointing at a class/interface/struct/enum isn't a call to anything invocable, so
      // it's remapped to 'references' (a relation kind that already exists for exactly this:
      // "this code depends on this type") with an honest 'ambiguous' status, rather than
      // silently overclaiming a specific, resolved method call.
      const targetKind = toNode ? this.mapNodeKind(toNode, externalPackageRawIds) : undefined;
      const isCallToTypeNotMember = kind === 'calls' && targetKind !== undefined && TYPE_NODE_KINDS.has(targetKind);
      const finalKind = isCallToTypeNotMember ? 'references' : kind;
      const evidence: RelationEvidence[] = cgEdge.sources.map((source: IGraphEdgeSource, index: number) => ({
        id: `${edgeId}:${index}`,
        analyzerId: source.pluginId,
        source:
          fromNode?.symbol?.range && fromNode.symbol.filePath
            ? toSourceRange(fromNode.symbol.filePath, fromNode.symbol.range)
            : { path: fromNode?.symbol?.filePath ?? cgEdge.from, start: { line: 0, column: 0 }, end: { line: 0, column: 0 } },
        target:
          toNode?.symbol?.range && toNode.symbol.filePath
            ? toSourceRange(toNode.symbol.filePath, toNode.symbol.range)
            : undefined,
        expression: source.label,
        resolutionReason: `CODEGRAPHY_${cgEdge.kind.toUpperCase()}`,
      }));

      return {
        id: edgeId,
        kind: finalKind,
        sourceId,
        targetId,
        direction: 'directed',
        confidence: isUnresolved
          ? { status: 'unresolved', reasonCode: 'CODEGRAPHY_UNRESOLVED_EXTERNAL' }
          : isCallToTypeNotMember
            ? { status: 'ambiguous', reasonCode: 'CODEGRAPHY_CALL_RESOLVED_TO_TYPE' }
            : { status: 'inferred', reasonCode: `CODEGRAPHY_${cgEdge.kind.toUpperCase()}` },
        evidence,
        rawKind: cgEdge.kind,
        metadata: {},
      };
    } catch {
      return null;
    }
  }

  private mapNodeKind(cgNode: IGraphNode, externalPackageRawIds: ReadonlySet<string>): CanonicalNodeKind {
    // File nodes omit `nodeType` entirely upstream (it defaults to "file" there too,
    // see @codegraphy-dev/core's own `getNodeType(node) { return node.nodeType ?? "file" }`).
    const nodeType = cgNode.nodeType ?? 'file';
    if (nodeType === 'file') return 'file';
    if (nodeType === 'folder') return 'directory';
    // GOAL 9: upstream represents an unresolved import's target as a 'package'-typed node
    // whose id it recognizes via `isExternalPackageNodeId` — distinguish it from a real
    // local package so the UI (and precision/recall scoring) can tell "we don't know what
    // this is" apart from "this is a real workspace package".
    if (nodeType === 'package') return externalPackageRawIds.has(cgNode.id) ? 'externalPackage' : 'package';
    if (cgNode.symbol?.kind) {
      return NODE_KIND_BY_SYMBOL_KIND.get(cgNode.symbol.kind.toLowerCase()) ?? 'unknown';
    }
    if (nodeType === 'variable') return 'variable';
    return 'unknown';
  }

  private mapEdgeKind(cgKind: string): CanonicalEdgeKind {
    return EDGE_KIND_MAP[cgKind] ?? 'unresolved';
  }

  private makeWorkspaceId(workspaceRoot: string): string {
    return computeWorkspaceId(workspaceRoot);
  }

  /** 04_graph_domain_model.md §6: sha256(workspaceId + language + repo-relative-path + kind + qualifiedName + signature). */
  private makeNodeId(workspaceId: string, fields: CanonicalNodeFields): string {
    return crypto
      .createHash('sha256')
      .update(
        `${workspaceId}:${fields.language ?? ''}:${fields.filePath ?? ''}:${fields.kind}:${fields.qualifiedName}:${fields.signature ?? ''}`
      )
      .digest('hex')
      .slice(0, 24);
  }
}

/**
 * Stateful handle for one open workspace's incremental indexing session. Holds the
 * upstream `CodeGraphyWorkspaceEngine` privately — its type never appears in this class's
 * public method signatures, only `CanonicalGraphSnapshot` does.
 */
export class CodegraphyWorkspaceEngineHandle {
  constructor(
    private readonly engine: { index(): Promise<IndexCodeGraphyWorkspaceResult>; applyChangedFiles(filePaths: readonly string[]): Promise<IndexCodeGraphyWorkspaceResult> },
    private readonly mapResult: (result: IndexCodeGraphyWorkspaceResult) => CanonicalGraphSnapshot
  ) {}

  async index(): Promise<CanonicalGraphSnapshot> {
    return this.mapResult(await this.engine.index());
  }

  async applyChangedFiles(filePaths: readonly string[]): Promise<CanonicalGraphSnapshot> {
    return this.mapResult(await this.engine.applyChangedFiles(filePaths));
  }
}
