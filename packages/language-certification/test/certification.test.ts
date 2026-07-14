import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  buildDottedNameIndex,
  evaluateLanguageAccuracy,
  decideCertification,
  TIER1_QUALITY_GATE,
  type GroundTruth,
} from '../src/index';
import type { CanonicalGraphSnapshot, CanonicalGraphNode, CanonicalGraphEdge } from '@product/graph-domain';

function node(partial: Partial<CanonicalGraphNode> & Pick<CanonicalGraphNode, 'id' | 'kind' | 'name'>): CanonicalGraphNode {
  return { sourceIds: [], metadata: {}, ...partial };
}
function edge(partial: Partial<CanonicalGraphEdge> & Pick<CanonicalGraphEdge, 'id' | 'kind' | 'sourceId' | 'targetId'>): CanonicalGraphEdge {
  return {
    direction: 'directed',
    confidence: { status: 'inferred', reasonCode: 'TEST' },
    evidence: [],
    metadata: {},
    ...partial,
  };
}
function snapshot(nodes: CanonicalGraphNode[], edges: CanonicalGraphEdge[]): CanonicalGraphSnapshot {
  return { schemaVersion: 1, workspaceId: 'ws', generatedAt: new Date(0).toISOString(), engine: { id: 'test', version: '0.0.0' }, nodes, edges };
}

describe('buildDottedNameIndex', () => {
  it('joins a symbol to its containing class/namespace, but not to its containing file', () => {
    const snap = snapshot(
      [
        node({ id: 'file', kind: 'file', name: 'app.ts' }),
        node({ id: 'cls', kind: 'class', name: 'Calculator', parentId: 'file' }),
        node({ id: 'method', kind: 'method', name: 'compute', parentId: 'cls' }),
        node({ id: 'fn', kind: 'function', name: 'add', parentId: 'file' }),
      ],
      []
    );
    const dotted = buildDottedNameIndex(snap);
    expect(dotted.get('method')).toBe('Calculator.compute');
    expect(dotted.get('fn')).toBe('add');
    expect(dotted.get('cls')).toBe('Calculator');
  });
});

function makeFixtureRoot(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lang-cert-fixture-'));
  for (const [relPath, content] of Object.entries(files)) {
    const abs = path.join(dir, relPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return dir;
}

describe('evaluateLanguageAccuracy', () => {
  it('counts a matched ground-truth relation as a true positive contributing to precision and recall', () => {
    const root = makeFixtureRoot({ 'app.ts': 'class Calculator {\n  compute() {}\n}\nfunction add() {}\n' });
    const snap = snapshot(
      [
        node({ id: 'cls', kind: 'class', name: 'Calculator', location: { path: 'app.ts', start: { line: 0, column: 6 }, end: { line: 2, column: 1 } } }),
        node({ id: 'method', kind: 'method', name: 'compute', parentId: 'cls', location: { path: 'app.ts', start: { line: 1, column: 2 }, end: { line: 1, column: 11 } } }),
        node({ id: 'fn', kind: 'function', name: 'add', location: { path: 'app.ts', start: { line: 3, column: 9 }, end: { line: 3, column: 12 } } }),
      ],
      [edge({ id: 'e1', kind: 'calls', sourceId: 'method', targetId: 'fn' })]
    );
    const groundTruth: GroundTruth = {
      language: 'test',
      relations: [{ source: 'Calculator.compute', kind: 'calls', target: 'add', expectedStatus: 'inferred' }],
    };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    const callsAccuracy = report.byKind.find((k) => k.kind === 'calls');
    expect(callsAccuracy).toMatchObject({ truePositive: 1, falsePositive: 0, falseNegative: 0, precision: 1, recall: 1 });
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('counts a ground-truth relation missing from the snapshot as a false negative', () => {
    const root = makeFixtureRoot({ 'app.ts': 'function a() {}\nfunction b() {}\n' });
    const snap = snapshot(
      [
        node({ id: 'a', kind: 'function', name: 'a', location: { path: 'app.ts', start: { line: 0, column: 9 }, end: { line: 0, column: 10 } } }),
        node({ id: 'b', kind: 'function', name: 'b', location: { path: 'app.ts', start: { line: 1, column: 9 }, end: { line: 1, column: 10 } } }),
      ],
      [] // adapter failed to detect the call
    );
    const groundTruth: GroundTruth = { language: 'test', relations: [{ source: 'a', kind: 'calls', target: 'b', expectedStatus: 'inferred' }] };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    expect(report.byKind.find((k) => k.kind === 'calls')).toMatchObject({ truePositive: 0, falseNegative: 1, recall: 0 });
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('counts an unclaimed edge between two known fixture symbols as a false positive, hurting precision', () => {
    const root = makeFixtureRoot({ 'app.ts': 'function a() {}\nfunction b() {}\nfunction c() {}\n' });
    const snap = snapshot(
      [
        node({ id: 'a', kind: 'function', name: 'a', location: { path: 'app.ts', start: { line: 0, column: 9 }, end: { line: 0, column: 10 } } }),
        node({ id: 'b', kind: 'function', name: 'b', location: { path: 'app.ts', start: { line: 1, column: 9 }, end: { line: 1, column: 10 } } }),
        node({ id: 'c', kind: 'function', name: 'c', location: { path: 'app.ts', start: { line: 2, column: 9 }, end: { line: 2, column: 10 } } }),
      ],
      [
        edge({ id: 'e1', kind: 'calls', sourceId: 'a', targetId: 'b' }), // matches ground truth
        edge({ id: 'e2', kind: 'calls', sourceId: 'a', targetId: 'c' }), // NOT in ground truth -> false positive
      ]
    );
    const groundTruth: GroundTruth = { language: 'test', relations: [{ source: 'a', kind: 'calls', target: 'b', expectedStatus: 'inferred' }] };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    const callsAccuracy = report.byKind.find((k) => k.kind === 'calls')!;
    expect(callsAccuracy.truePositive).toBe(1);
    expect(callsAccuracy.falsePositive).toBe(1);
    expect(callsAccuracy.precision).toBe(0.5);
    expect(report.falsePositives).toHaveLength(1);
    expect(report.falsePositives[0]).toMatchObject({ sourceName: 'a', targetName: 'c' });
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('does NOT count an edge touching a node outside the ground truth kind/symbol set as a false positive', () => {
    const root = makeFixtureRoot({ 'app.ts': 'function a() {}\n' });
    const snap = snapshot(
      [node({ id: 'a', kind: 'function', name: 'a', location: { path: 'app.ts', start: { line: 0, column: 9 }, end: { line: 0, column: 10 } } })],
      [edge({ id: 'e1', kind: 'imports', sourceId: 'a', targetId: 'a' })] // a kind never mentioned in ground truth
    );
    const groundTruth: GroundTruth = { language: 'test', relations: [] };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    expect(report.falsePositives).toHaveLength(0);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('matches an "external:<package>" ground truth target against a real externalPackage node', () => {
    const root = makeFixtureRoot({ 'app.ts': 'import x from "unresolvable-pkg";\n' });
    const snap = snapshot(
      [
        node({ id: 'file', kind: 'file', name: 'app.ts' }),
        node({ id: 'pkg', kind: 'externalPackage', name: 'unresolvable-pkg' }),
      ],
      [edge({ id: 'e1', kind: 'imports', sourceId: 'file', targetId: 'pkg', confidence: { status: 'unresolved', reasonCode: 'X' } })]
    );
    const groundTruth: GroundTruth = {
      language: 'test',
      relations: [{ source: 'app.ts', kind: 'imports', target: 'external:unresolvable-pkg', expectedStatus: 'unresolved' }],
    };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    expect(report.byKind.find((k) => k.kind === 'imports')).toMatchObject({ truePositive: 1, falseNegative: 0 });
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('flags a node whose location text does not actually contain its name', () => {
    const root = makeFixtureRoot({ 'app.ts': 'function a() {}\n' });
    const snap = snapshot(
      [node({ id: 'a', kind: 'function', name: 'wrongName', location: { path: 'app.ts', start: { line: 0, column: 0 }, end: { line: 0, column: 5 } } })],
      []
    );
    const report = evaluateLanguageAccuracy(snap, { language: 'test', relations: [] }, root);

    expect(report.symbolLocationAccuracy).toMatchObject({ checked: 1, correct: 0, accuracy: 0 });
    expect(report.symbolLocationAccuracy.failures[0].reason).toContain('wrongName');
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('reports N/A (null) precision/recall/accuracy instead of NaN when there is nothing to divide', () => {
    const root = makeFixtureRoot({});
    const report = evaluateLanguageAccuracy(snapshot([], []), { language: 'test', relations: [] }, root);

    expect(report.symbolLocationAccuracy.accuracy).toBeNull();
    expect(report.ambiguousMislabeledAsExactRate).toBeNull();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('counts an ambiguous-expected relation resolved as exact toward the mislabel rate', () => {
    const root = makeFixtureRoot({ 'app.ts': 'function a() {}\nfunction b() {}\n' });
    const snap = snapshot(
      [
        node({ id: 'a', kind: 'function', name: 'a', location: { path: 'app.ts', start: { line: 0, column: 9 }, end: { line: 0, column: 10 } } }),
        node({ id: 'b', kind: 'function', name: 'b', location: { path: 'app.ts', start: { line: 1, column: 9 }, end: { line: 1, column: 10 } } }),
      ],
      [edge({ id: 'e1', kind: 'calls', sourceId: 'a', targetId: 'b', confidence: { status: 'exact', reasonCode: 'X' } })]
    );
    const groundTruth: GroundTruth = { language: 'test', relations: [{ source: 'a', kind: 'calls', target: 'b', expectedStatus: 'ambiguous' }] };

    const report = evaluateLanguageAccuracy(snap, groundTruth, root);

    expect(report.ambiguousMislabeledAsExactRate).toBe(1);
    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe('decideCertification', () => {
  it('certifies when every gate passes', () => {
    const decision = decideCertification(
      {
        language: 'test',
        byKind: [
          { kind: 'calls', truePositive: 20, falsePositive: 0, falseNegative: 0, precision: 1, recall: 1 },
          { kind: 'inherits', truePositive: 5, falsePositive: 0, falseNegative: 0, precision: 1, recall: 1 },
        ],
        falsePositives: [],
        ambiguousMislabeledAsExactRate: null,
        symbolLocationAccuracy: { checked: 30, correct: 30, accuracy: 1, failures: [] },
      },
      TIER1_QUALITY_GATE
    );
    expect(decision).toEqual({ status: 'certified', reasons: [] });
  });

  it('marks experimental and explains why when a gate is missed', () => {
    const decision = decideCertification(
      {
        language: 'test',
        byKind: [{ kind: 'calls', truePositive: 9, falsePositive: 1, falseNegative: 0, precision: 0.9, recall: 1 }],
        falsePositives: [],
        ambiguousMislabeledAsExactRate: null,
        symbolLocationAccuracy: { checked: 10, correct: 10, accuracy: 1, failures: [] },
      },
      TIER1_QUALITY_GATE
    );
    expect(decision.status).toBe('experimental');
    expect(decision.reasons[0]).toContain('calls precision');
  });

  it('does not silently pass a language that detected zero relations of a kind ground truth expected', () => {
    // precision is null (0 predictions) here, not because nothing was expected (falseNegative
    // is 3) — a naive "null never fails a threshold" check would wrongly certify a language
    // that produces no relations at all. Found via a real Kotlin fixture during GOAL 9.
    const decision = decideCertification(
      {
        language: 'test',
        byKind: [{ kind: 'calls', truePositive: 0, falsePositive: 0, falseNegative: 3, precision: null, recall: 0 }],
        falsePositives: [],
        ambiguousMislabeledAsExactRate: null,
        symbolLocationAccuracy: { checked: 5, correct: 5, accuracy: 1, failures: [] },
      },
      TIER1_QUALITY_GATE
    );
    expect(decision.status).toBe('experimental');
    expect(decision.reasons[0]).toContain('no calls detected at all');
  });

  it('does not penalize a kind ground truth never mentions (precision null, nothing expected)', () => {
    const decision = decideCertification(
      {
        language: 'test',
        byKind: [],
        falsePositives: [],
        ambiguousMislabeledAsExactRate: null,
        symbolLocationAccuracy: { checked: 5, correct: 5, accuracy: 1, failures: [] },
      },
      TIER1_QUALITY_GATE
    );
    expect(decision).toEqual({ status: 'certified', reasons: [] });
  });
});
