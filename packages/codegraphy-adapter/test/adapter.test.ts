import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CodegraphyAdapter, quarantineCorruptedCache } from '../src/index';
import { CanonicalGraphSnapshotSchema } from '@product/analysis-contract';
import type { IGraphData } from '@codegraphy-dev/core';

const workspaceDirs: string[] = [];

function makeFixtureWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codegraphy-adapter-fixture-'));
  workspaceDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'src', 'math.ts'),
    'export function add(a: number, b: number): number {\n  return a + b;\n}\n'
  );
  fs.writeFileSync(
    dir + '/src/app.ts',
    "import { add } from './math';\n\nexport class Calculator {\n  compute(x: number, y: number): number {\n    return add(x, y);\n  }\n}\n"
  );
  return dir;
}

function makeLargeFixtureWorkspace(fileCount: number): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codegraphy-adapter-large-fixture-'));
  workspaceDirs.push(dir);
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  for (let i = 0; i < fileCount; i++) {
    fs.writeFileSync(
      path.join(dir, 'src', `module-${i}.ts`),
      `export function fn${i}(a: number): number {\n  return a + ${i};\n}\n`
    );
  }
  return dir;
}

afterEach(() => {
  while (workspaceDirs.length > 0) {
    const dir = workspaceDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('CodegraphyAdapter', () => {
  it('indexes a fixture workspace into a schema-valid CanonicalGraphSnapshot', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const snapshot = await adapter.indexWorkspace(workspaceRoot);

    const parsed = CanonicalGraphSnapshotSchema.safeParse(snapshot);
    expect(parsed.success).toBe(true);
  });

  it('produces exactly the expected node kinds with 0-based source ranges', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const snapshot = await adapter.indexWorkspace(workspaceRoot);

    const byName = new Map(snapshot.nodes.map((n) => [n.name, n]));

    const fileNodes = snapshot.nodes.filter((n) => n.kind === 'file');
    expect(fileNodes).toHaveLength(2);
    expect(fileNodes.map((n) => n.name).sort()).toEqual(['app.ts', 'math.ts']);

    const calculatorClass = byName.get('Calculator');
    expect(calculatorClass?.kind).toBe('class');
    // source: `export class Calculator {` is line 3 (1-based) -> 0-based line 2
    expect(calculatorClass?.location).toMatchObject({
      start: { line: 2 },
    });

    const addFunction = byName.get('add');
    expect(addFunction?.kind).toBe('function');
    // source: `export function add(...)` is line 1 (1-based) -> 0-based line 0
    expect(addFunction?.location).toMatchObject({
      start: { line: 0 },
    });
  });

  it('links parentId from file to symbol, and edges reference existing node ids', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const snapshot = await adapter.indexWorkspace(workspaceRoot);
    const nodeIds = new Set(snapshot.nodes.map((n) => n.id));
    const byName = new Map(snapshot.nodes.map((n) => [n.name, n]));

    const appFile = byName.get('app.ts');
    const calculatorClass = byName.get('Calculator');
    expect(calculatorClass?.parentId).toBe(appFile?.id);

    for (const edge of snapshot.edges) {
      expect(nodeIds.has(edge.sourceId)).toBe(true);
      expect(nodeIds.has(edge.targetId)).toBe(true);
      // upstream's raw 'contains'/'nests' edges are folded into parentId, never surfaced as edges
      expect(edge.kind).not.toBe('contains');
    }

    const callEdge = snapshot.edges.find((e) => e.kind === 'calls');
    expect(callEdge).toBeDefined();
    expect(callEdge?.sourceId).toBe(byName.get('compute')?.id);
    expect(callEdge?.targetId).toBe(byName.get('add')?.id);
  });

  it('GOAL 9: an unresolved external import becomes an externalPackage node with status "unresolved", not silently dropped', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codegraphy-adapter-external-'));
    workspaceDirs.push(dir);
    fs.writeFileSync(
      path.join(dir, 'app.ts'),
      "import { doesNotExistExternally } from 'totally-unresolvable-package-xyz';\n\nexport class LocalThing {\n  run(): void {\n    doesNotExistExternally();\n  }\n}\n"
    );
    const adapter = new CodegraphyAdapter();

    const snapshot = await adapter.indexWorkspace(dir);

    const externalNode = snapshot.nodes.find((n) => n.kind === 'externalPackage');
    expect(externalNode).toBeDefined();
    expect(externalNode?.name).toBe('totally-unresolvable-package-xyz');

    const unresolvedEdges = snapshot.edges.filter((e) => e.targetId === externalNode?.id);
    expect(unresolvedEdges.length).toBeGreaterThan(0);
    for (const edge of unresolvedEdges) {
      expect(edge.confidence.status).toBe('unresolved');
    }
  });

  it('GOAL 9: a "calls" edge resolved to a type (not a member) is remapped to references/ambiguous', () => {
    // Empirically confirmed against a real C# fixture: calling a method through an
    // interface-typed parameter (`shape.Area()` where `shape: IShape`) can resolve the call
    // edge to the IShape type itself rather than to any specific method — reproduced here via
    // `mapGraph` directly with a hand-built raw graph so the test doesn't depend on that
    // language-specific parser quirk.
    const adapter = new CodegraphyAdapter();
    const raw: IGraphData = {
      nodes: [
        { id: 'app.ts', label: 'app.ts', color: '#000' },
        {
          id: 'app.ts#IShape:interface',
          label: 'IShape',
          color: '#000',
          nodeType: 'symbol',
          symbol: { id: 'app.ts#IShape:interface', name: 'IShape', kind: 'interface', filePath: 'app.ts' },
        },
        {
          id: 'app.ts#Describe:method',
          label: 'Describe',
          color: '#000',
          nodeType: 'symbol',
          symbol: { id: 'app.ts#Describe:method', name: 'Describe', kind: 'method', filePath: 'app.ts' },
        },
      ],
      edges: [
        {
          id: 'app.ts#Describe:method->app.ts#IShape:interface#call',
          from: 'app.ts#Describe:method',
          to: 'app.ts#IShape:interface',
          kind: 'call',
          sources: [],
        },
      ],
    };

    const snapshot = adapter.mapGraph('ws', raw);

    expect(snapshot.edges).toHaveLength(1);
    expect(snapshot.edges[0].kind).toBe('references');
    expect(snapshot.edges[0].confidence.status).toBe('ambiguous');
    expect(snapshot.edges[0].rawKind).toBe('call');
  });

  it('reports workspace status without leaking upstream status shape', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const beforeIndex = await adapter.status(workspaceRoot);
    expect(beforeIndex.state).toBe('missing');
    expect(beforeIndex.hasCache).toBe(false);

    await adapter.indexWorkspace(workspaceRoot);

    const afterIndex = await adapter.status(workspaceRoot);
    expect(afterIndex.state).toBe('fresh');
    expect(afterIndex.hasCache).toBe(true);
    // Only the product's own WorkspaceIndexStatus fields should be present.
    expect(Object.keys(afterIndex).sort()).toEqual(
      ['detail', 'hasCache', 'staleReasons', 'state', 'workspaceRoot'].sort()
    );
  });

  it('is deterministic across repeated indexing of the same fixture', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const first = await adapter.indexWorkspace(workspaceRoot);
    const second = await adapter.indexWorkspace(workspaceRoot);

    const normalize = (s: typeof first) => ({
      nodes: [...s.nodes].sort((a, b) => a.id.localeCompare(b.id)),
      edges: [...s.edges].sort((a, b) => a.id.localeCompare(b.id)),
    });
    expect(normalize(first)).toEqual(normalize(second));
  });
});

describe('CodegraphyAdapter.openWorkspaceEngine (GOAL 7 incremental refresh)', () => {
  it('index() on a freshly opened engine matches a plain indexWorkspace() call', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();

    const engine = await adapter.openWorkspaceEngine(workspaceRoot);
    const viaEngine = await engine.index();
    const viaPlainIndex = await adapter.indexWorkspace(workspaceRoot);

    const names = (s: typeof viaEngine) => s.nodes.map((n) => n.name).sort();
    expect(names(viaEngine)).toEqual(names(viaPlainIndex));
  });

  it('applyChangedFiles adds a new symbol without re-discovering the whole workspace', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();
    const engine = await adapter.openWorkspaceEngine(workspaceRoot);
    await engine.index();

    const mathPath = path.join(workspaceRoot, 'src', 'math.ts');
    fs.writeFileSync(
      mathPath,
      'export function add(a: number, b: number): number {\n  return a + b;\n}\n\nexport function subtract(a: number, b: number): number {\n  return a - b;\n}\n'
    );

    const patched = await engine.applyChangedFiles([mathPath]);
    expect(patched.nodes.some((n) => n.name === 'subtract')).toBe(true);
    expect(patched.nodes.some((n) => n.name === 'add')).toBe(true);
    // untouched file's symbols must still be present
    expect(patched.nodes.some((n) => n.name === 'Calculator')).toBe(true);
  });

  it('applyChangedFiles removes a deleted symbol\'s node — no stale symbols/edges linger', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();
    const engine = await adapter.openWorkspaceEngine(workspaceRoot);
    const before = await engine.index();
    expect(before.nodes.some((n) => n.name === 'add')).toBe(true);

    const appPath = path.join(workspaceRoot, 'src', 'app.ts');
    const mathPath = path.join(workspaceRoot, 'src', 'math.ts');
    // remove the only caller of `add` and the `add` function itself
    fs.writeFileSync(
      appPath,
      'export class Calculator {\n  compute(x: number, y: number): number {\n    return x + y;\n  }\n}\n'
    );
    fs.writeFileSync(mathPath, '');

    const after = await engine.applyChangedFiles([appPath, mathPath]);
    expect(after.nodes.some((n) => n.name === 'add')).toBe(false);
    expect(after.edges.some((e) => e.kind === 'calls')).toBe(false);
  });

  it('applyChangedFiles handles an actually-deleted file path (not just emptied content)', async () => {
    // The real fs watcher (packages/file-operations WorkspaceWatcher) reports an 'unlink'
    // event with the file already gone from disk — the path passed to applyChangedFiles
    // must not need to exist.
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();
    const engine = await adapter.openWorkspaceEngine(workspaceRoot);
    const before = await engine.index();
    expect(before.nodes.some((n) => n.name === 'add')).toBe(true);

    const mathPath = path.join(workspaceRoot, 'src', 'math.ts');
    fs.unlinkSync(mathPath);

    const after = await engine.applyChangedFiles([mathPath]);
    expect(after.nodes.some((n) => n.name === 'add')).toBe(false);
    expect(after.nodes.some((n) => n.name === 'math.ts')).toBe(false);
  });

  it('single-file applyChangedFiles is meaningfully faster than a full re-index on a larger workspace', async () => {
    // 11_goal_implementation_plan.md GOAL 7 names "단일 파일 갱신 목표 시간" without a numeric
    // target — this budget and the relative-speedup check are our own engineering gate.
    const SINGLE_FILE_UPDATE_BUDGET_MS = 3000;
    const workspaceRoot = makeLargeFixtureWorkspace(60);
    const adapter = new CodegraphyAdapter();
    const engine = await adapter.openWorkspaceEngine(workspaceRoot);
    await engine.index();

    const changedPath = path.join(workspaceRoot, 'src', 'module-0.ts');
    fs.writeFileSync(changedPath, 'export function fn0(a: number): number {\n  return a + 999;\n}\n');

    const incrementalStart = performance.now();
    await engine.applyChangedFiles([changedPath]);
    const incrementalElapsed = performance.now() - incrementalStart;

    const fullReindexStart = performance.now();
    await adapter.indexWorkspace(workspaceRoot);
    const fullReindexElapsed = performance.now() - fullReindexStart;

    expect(incrementalElapsed).toBeLessThan(SINGLE_FILE_UPDATE_BUDGET_MS);
    expect(incrementalElapsed).toBeLessThan(fullReindexElapsed);
  });
});

describe('quarantineCorruptedCache (GOAL 11 cache repair)', () => {
  it('does nothing when there is no .codegraphy cache yet', () => {
    const workspaceRoot = makeFixtureWorkspace();
    expect(quarantineCorruptedCache(workspaceRoot)).toEqual({ quarantined: false });
  });

  it('leaves a real, freshly-indexed cache alone', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    await new CodegraphyAdapter().indexWorkspace(workspaceRoot);

    expect(quarantineCorruptedCache(workspaceRoot)).toEqual({ quarantined: false });
    expect(fs.existsSync(path.join(workspaceRoot, '.codegraphy', 'meta.json'))).toBe(true);
  });

  it('quarantines a cache with a truncated/corrupted meta.json and lets a fresh index succeed afterwards', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const adapter = new CodegraphyAdapter();
    await adapter.indexWorkspace(workspaceRoot);

    const cacheDir = path.join(workspaceRoot, '.codegraphy');
    // Simulate exactly what a killed process mid-write would leave behind: a truncated,
    // non-JSON-parseable meta.json (real corruption, not a synthetic marker file).
    fs.writeFileSync(path.join(cacheDir, 'meta.json'), '{"version": 1, "lastIndexedAt": "2026-0');

    const result = quarantineCorruptedCache(workspaceRoot);

    expect(result.quarantined).toBe(true);
    expect(result.quarantinePath).toBeDefined();
    expect(fs.existsSync(cacheDir)).toBe(false); // moved aside, not left in place
    expect(fs.existsSync(result.quarantinePath!)).toBe(true); // but not deleted either
    expect(fs.existsSync(path.join(result.quarantinePath!, 'meta.json'))).toBe(true);

    // The whole point: indexing the SAME workspace again must succeed cleanly afterwards,
    // starting from a fresh cache, rather than tripping over the corrupted one.
    const snapshot = await adapter.indexWorkspace(workspaceRoot);
    expect(snapshot.nodes.some((n) => n.name === 'Calculator')).toBe(true);
  });

  it('quarantines a cache with a corrupted settings.json too', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    await new CodegraphyAdapter().indexWorkspace(workspaceRoot);
    const cacheDir = path.join(workspaceRoot, '.codegraphy');
    fs.writeFileSync(path.join(cacheDir, 'settings.json'), 'not json at all');

    const result = quarantineCorruptedCache(workspaceRoot);
    expect(result.quarantined).toBe(true);
    expect(fs.existsSync(cacheDir)).toBe(false);
  });
});

describe('cache version migration (GOAL 12)', () => {
  it('safely re-indexes when .codegraphy/meta.json is valid JSON but has an incompatible/unknown-version shape', async () => {
    const workspaceRoot = makeFixtureWorkspace();
    const cacheDir = path.join(workspaceRoot, '.codegraphy');
    fs.mkdirSync(cacheDir, { recursive: true });
    // Simulates a `.codegraphy` cache directory left behind by a different (older or
    // hypothetical future) engine version: syntactically VALID JSON, but a shape this
    // adapter/engine has never seen — NOT the truncated/malformed JSON the corruption
    // tests above cover. `quarantineCorruptedCache` is deliberately format-agnostic (it
    // only checks JSON-parseability, never an internal version field), so this must NOT
    // be treated as corruption; the real question is whether indexing itself tolerates it.
    fs.writeFileSync(
      path.join(cacheDir, 'meta.json'),
      JSON.stringify({ formatVersion: '0.0.1-hypothetical-old', someFieldThatDoesNotExistAnymore: true })
    );
    fs.writeFileSync(
      path.join(cacheDir, 'settings.json'),
      JSON.stringify({ formatVersion: '0.0.1-hypothetical-old', legacyPluginTable: { foo: 'bar' } })
    );

    // Confirms quarantineCorruptedCache stays format-agnostic: valid-but-alien JSON is left
    // in place, not quarantined (only truncated/malformed JSON triggers quarantine).
    expect(quarantineCorruptedCache(workspaceRoot)).toEqual({ quarantined: false });
    expect(fs.existsSync(cacheDir)).toBe(true);

    const adapter = new CodegraphyAdapter();
    // Real observed behavior (confirmed by running this test): the upstream engine's own
    // meta.json/settings.json readers each wrap JSON.parse+normalization in try/catch and
    // fall back to defaults on any failure, and `indexCodeGraphyWorkspace` always starts
    // from a fresh in-memory analysis cache regardless of on-disk cache contents — so an
    // incompatible-but-parseable cache never crashes or hangs; it just gets silently
    // ignored and the workspace is re-indexed from scratch, exactly like a first-ever index.
    const snapshot = await adapter.indexWorkspace(workspaceRoot);

    const parsed = CanonicalGraphSnapshotSchema.safeParse(snapshot);
    expect(parsed.success).toBe(true);
    expect(snapshot.nodes.some((n) => n.name === 'Calculator')).toBe(true);
    expect(snapshot.nodes.some((n) => n.name === 'add')).toBe(true);

    // The engine persists fresh metadata as part of a normal successful index (proof nothing
    // was left in a broken/stuck state) — real observed behavior: it merges the new fields
    // into the previously-read object rather than discarding unrecognized ones, so the alien
    // `formatVersion` field is carried forward untouched alongside the newly-written ones.
    const rewrittenMeta = JSON.parse(fs.readFileSync(path.join(cacheDir, 'meta.json'), 'utf8'));
    expect(typeof rewrittenMeta.lastIndexedAt).toBe('string');
    expect(rewrittenMeta.formatVersion).toBe('0.0.1-hypothetical-old');
  });
});
