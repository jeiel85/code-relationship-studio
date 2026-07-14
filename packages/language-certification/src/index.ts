import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CanonicalGraphSnapshot, CanonicalGraphNode, CanonicalGraphEdge, CanonicalEdgeKind } from '@product/graph-domain';

/**
 * 05_indexing_and_language_analysis.md §6 ground truth format, expressed in TypeScript.
 * `source`/`target` are dotted qualified names (e.g. "Calculator.compute" for a method inside
 * class Calculator — see `buildDottedNameIndex`), or `"external:<package-name>"` for an
 * unresolved external dependency's synthetic node (see `@product/codegraphy-adapter`'s
 * `externalPackage` node kind).
 */
export interface GroundTruthRelation {
  source: string;
  kind: CanonicalEdgeKind;
  target: string;
  expectedStatus: 'exact' | 'inferred' | 'heuristic' | 'ambiguous' | 'unresolved';
}

export interface GroundTruth {
  language: string;
  relations: GroundTruthRelation[];
}

export interface RelationKindAccuracy {
  kind: CanonicalEdgeKind;
  truePositive: number;
  falsePositive: number;
  falseNegative: number;
  /** null = N/A (division by zero — no predictions of this kind to score). */
  precision: number | null;
  recall: number | null;
}

export interface FalsePositiveDetail {
  kind: CanonicalEdgeKind;
  sourceName: string;
  targetName: string;
  edgeId: string;
}

export interface SymbolLocationFailure {
  nodeId: string;
  name: string;
  reason: string;
}

export interface SymbolLocationAccuracy {
  checked: number;
  correct: number;
  accuracy: number | null;
  failures: SymbolLocationFailure[];
}

export interface LanguageAccuracyReport {
  language: string;
  byKind: RelationKindAccuracy[];
  falsePositives: FalsePositiveDetail[];
  /** 05_indexing_and_language_analysis.md §6: "ambiguous case를 exact로 잘못 표시하는 비율". null = N/A (no ambiguous-expected relations in this fixture). */
  ambiguousMislabeledAsExactRate: number | null;
  symbolLocationAccuracy: SymbolLocationAccuracy;
}

const CONTAINER_KINDS = new Set(['class', 'interface', 'struct', 'enum', 'namespace', 'module']);

/**
 * Builds a `nodeId -> "Container.member"` index from the snapshot's own `parentId` chains,
 * independent of upstream's raw node id format — lets ground truth fixtures reference symbols
 * by a stable, human-authored name instead of upstream's internal id encoding.
 */
export function buildDottedNameIndex(snapshot: CanonicalGraphSnapshot): Map<string, string> {
  const byId = new Map(snapshot.nodes.map((n) => [n.id, n]));
  const cache = new Map<string, string>();

  function resolve(node: CanonicalGraphNode): string {
    const cached = cache.get(node.id);
    if (cached) return cached;
    const parent = node.parentId ? byId.get(node.parentId) : undefined;
    const dotted = parent && CONTAINER_KINDS.has(parent.kind) ? `${resolve(parent)}.${node.name}` : node.name;
    cache.set(node.id, dotted);
    return dotted;
  }

  for (const node of snapshot.nodes) resolve(node);
  return cache;
}

const EXTERNAL_PREFIX = 'external:';

function findNodeIdsByQualifiedName(
  qualifiedName: string,
  snapshot: CanonicalGraphSnapshot,
  dottedNames: Map<string, string>
): string[] {
  if (qualifiedName.startsWith(EXTERNAL_PREFIX)) {
    const packageName = qualifiedName.slice(EXTERNAL_PREFIX.length);
    return snapshot.nodes.filter((n) => n.kind === 'externalPackage' && n.name === packageName).map((n) => n.id);
  }
  const ids: string[] = [];
  for (const [id, dotted] of dottedNames) {
    if (dotted === qualifiedName) ids.push(id);
  }
  return ids;
}

/**
 * Compares a real `CanonicalGraphSnapshot` (from running `@product/codegraphy-adapter`
 * against a fixture on disk) to a hand-authored `GroundTruth`, per
 * 05_indexing_and_language_analysis.md §6: precision/recall bucketed by relation kind, false
 * positives detailed for triage, symbol location accuracy checked against the actual fixture
 * source text (not hand-typed positions, which would be brittle to reformatting).
 */
export function evaluateLanguageAccuracy(
  snapshot: CanonicalGraphSnapshot,
  groundTruth: GroundTruth,
  fixtureRoot: string
): LanguageAccuracyReport {
  const dottedNames = buildDottedNameIndex(snapshot);

  const edgesByKind = new Map<CanonicalEdgeKind, CanonicalGraphEdge[]>();
  for (const edge of snapshot.edges) {
    const list = edgesByKind.get(edge.kind) ?? [];
    list.push(edge);
    edgesByKind.set(edge.kind, list);
  }

  const matchedEdgeIds = new Set<string>();
  const kindStats = new Map<CanonicalEdgeKind, { tp: number; fp: number; fn: number }>();
  function stats(kind: CanonicalEdgeKind): { tp: number; fp: number; fn: number } {
    let s = kindStats.get(kind);
    if (!s) {
      s = { tp: 0, fp: 0, fn: 0 };
      kindStats.set(kind, s);
    }
    return s;
  }

  let ambiguousExpected = 0;
  let ambiguousMislabeledAsExact = 0;

  for (const relation of groundTruth.relations) {
    const sourceIds = findNodeIdsByQualifiedName(relation.source, snapshot, dottedNames);
    const targetIds = findNodeIdsByQualifiedName(relation.target, snapshot, dottedNames);
    const match = snapshot.edges.find(
      (e) => e.kind === relation.kind && sourceIds.includes(e.sourceId) && targetIds.includes(e.targetId)
    );
    if (match) {
      stats(relation.kind).tp++;
      matchedEdgeIds.add(match.id);
      if (relation.expectedStatus === 'ambiguous') {
        ambiguousExpected++;
        if (match.confidence.status === 'exact') ambiguousMislabeledAsExact++;
      }
    } else {
      stats(relation.kind).fn++;
    }
  }

  // False positives: an edge of a ground-truth-covered kind, between two nodes BOTH known to
  // the fixture (a real local symbol, or a recognized external-package node), that no ground
  // truth relation claimed. An edge touching a node outside the fixture's own symbol set isn't
  // something the ground truth could have enumerated, so it's excluded rather than miscounted.
  const evaluatedKinds = new Set(groundTruth.relations.map((r) => r.kind));
  const falsePositives: FalsePositiveDetail[] = [];
  const nodeById = new Map(snapshot.nodes.map((n) => [n.id, n]));
  for (const kind of evaluatedKinds) {
    for (const edge of edgesByKind.get(kind) ?? []) {
      if (matchedEdgeIds.has(edge.id)) continue;
      const sourceKnown = dottedNames.has(edge.sourceId);
      const targetNode = nodeById.get(edge.targetId);
      const targetKnown = dottedNames.has(edge.targetId) || targetNode?.kind === 'externalPackage';
      if (!sourceKnown || !targetKnown) continue;
      stats(kind).fp++;
      falsePositives.push({
        kind,
        sourceName: dottedNames.get(edge.sourceId) ?? edge.sourceId,
        targetName: dottedNames.get(edge.targetId) ?? targetNode?.name ?? edge.targetId,
        edgeId: edge.id,
      });
    }
  }

  const byKind: RelationKindAccuracy[] = [...kindStats.entries()].map(([kind, s]) => ({
    kind,
    truePositive: s.tp,
    falsePositive: s.fp,
    falseNegative: s.fn,
    precision: s.tp + s.fp === 0 ? null : s.tp / (s.tp + s.fp),
    recall: s.tp + s.fn === 0 ? null : s.tp / (s.tp + s.fn),
  }));

  return {
    language: groundTruth.language,
    byKind,
    falsePositives,
    ambiguousMislabeledAsExactRate: ambiguousExpected === 0 ? null : ambiguousMislabeledAsExact / ambiguousExpected,
    symbolLocationAccuracy: computeSymbolLocationAccuracy(snapshot, fixtureRoot),
  };
}

/**
 * Every node with a `location` must point at real, in-bounds text that actually contains the
 * node's own name — checked against the fixture's real source file rather than hand-typed
 * line/column expectations in the ground truth (which would be brittle to reformatting and
 * wouldn't actually verify the analyzer, just the test author's arithmetic).
 */
function computeSymbolLocationAccuracy(snapshot: CanonicalGraphSnapshot, fixtureRoot: string): SymbolLocationAccuracy {
  const failures: SymbolLocationFailure[] = [];
  let checked = 0;
  const fileLinesCache = new Map<string, string[] | null>();

  for (const node of snapshot.nodes) {
    if (!node.location) continue;
    checked++;

    const absolutePath = path.resolve(fixtureRoot, node.location.path);
    let lines = fileLinesCache.get(absolutePath);
    if (lines === undefined) {
      lines = fs.existsSync(absolutePath) ? fs.readFileSync(absolutePath, 'utf8').split(/\r?\n/) : null;
      fileLinesCache.set(absolutePath, lines);
    }
    if (!lines) {
      failures.push({ nodeId: node.id, name: node.name, reason: `file not found: ${node.location.path}` });
      continue;
    }

    const { start } = node.location;
    if (start.line < 0 || start.line >= lines.length) {
      failures.push({ nodeId: node.id, name: node.name, reason: `line ${start.line} out of bounds (${lines.length} lines in file)` });
      continue;
    }
    const lineText = lines[start.line];
    if (start.column < 0 || start.column > lineText.length) {
      failures.push({ nodeId: node.id, name: node.name, reason: `column ${start.column} out of bounds on line ${start.line}` });
      continue;
    }
    if (!lineText.slice(start.column).includes(node.name)) {
      failures.push({
        nodeId: node.id,
        name: node.name,
        reason: `"${node.name}" not found at reported location (line ${start.line}, col ${start.column}: "${lineText.trim()}")`,
      });
    }
  }

  return { checked, correct: checked - failures.length, accuracy: checked === 0 ? null : (checked - failures.length) / checked, failures };
}

export interface CertificationThresholds {
  minCallPrecision: number;
  minInheritancePrecision: number;
  minSymbolLocationAccuracy: number;
  maxAmbiguousMislabeledAsExactRate: number;
}

/** 05_indexing_and_language_analysis.md §6 "초기 품질 게이트". */
export const TIER1_QUALITY_GATE: CertificationThresholds = {
  minCallPrecision: 0.95,
  minInheritancePrecision: 0.98,
  minSymbolLocationAccuracy: 1.0,
  maxAmbiguousMislabeledAsExactRate: 0.01,
};

export interface CertificationDecision {
  status: 'certified' | 'experimental';
  /** Empty when certified; otherwise one entry per failed gate. */
  reasons: string[];
}

/**
 * `precision` is `null` when there were zero predictions of this kind (tp+fp === 0) — not
 * necessarily because nothing was expected. If ground truth DID expect relations of this kind
 * (`falseNegative > 0`) and the analyzer produced none at all, that is a real failure ("this
 * capability doesn't work"), not a vacuous pass; only treat `null` as a genuine no-op ("ground
 * truth has nothing to say about this kind here") when nothing was expected either.
 */
function effectivePrecisionForGate(acc: RelationKindAccuracy | undefined): number {
  if (!acc || acc.precision != null) return acc?.precision ?? 1;
  return acc.falseNegative > 0 ? 0 : 1;
}

export function decideCertification(report: LanguageAccuracyReport, thresholds: CertificationThresholds): CertificationDecision {
  const reasons: string[] = [];

  const callAccuracy = report.byKind.find((k) => k.kind === 'calls');
  const callPrecision = effectivePrecisionForGate(callAccuracy);
  if (callPrecision < thresholds.minCallPrecision) {
    reasons.push(
      `calls precision ${callPrecision.toFixed(3)} < ${thresholds.minCallPrecision}` +
        (callAccuracy?.precision == null ? ' (no calls detected at all, though ground truth expected some)' : '')
    );
  }

  for (const kind of ['inherits', 'implements'] as const) {
    const acc = report.byKind.find((k) => k.kind === kind);
    if (!acc) continue; // this fixture's ground truth has no relations of this kind at all
    const precision = effectivePrecisionForGate(acc);
    if (precision < thresholds.minInheritancePrecision) {
      reasons.push(
        `${kind} precision ${precision.toFixed(3)} < ${thresholds.minInheritancePrecision}` +
          (acc?.precision == null ? ' (nothing detected at all, though ground truth expected some)' : '')
      );
    }
  }

  const { accuracy } = report.symbolLocationAccuracy;
  if (accuracy != null && accuracy < thresholds.minSymbolLocationAccuracy) {
    reasons.push(`symbol location accuracy ${accuracy.toFixed(3)} < ${thresholds.minSymbolLocationAccuracy}`);
  }

  if (report.ambiguousMislabeledAsExactRate != null && report.ambiguousMislabeledAsExactRate > thresholds.maxAmbiguousMislabeledAsExactRate) {
    reasons.push(
      `ambiguous-mislabeled-as-exact rate ${report.ambiguousMislabeledAsExactRate.toFixed(3)} > ${thresholds.maxAmbiguousMislabeledAsExactRate}`
    );
  }

  return { status: reasons.length === 0 ? 'certified' : 'experimental', reasons };
}

export type LanguageCertificationStatus = 'certified' | 'experimental';
