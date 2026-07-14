import { describe, it, expect } from 'vitest';
import * as path from 'node:path';
import * as fs from 'node:fs';
import { CodegraphyAdapter } from '@product/codegraphy-adapter';
import { evaluateLanguageAccuracy, decideCertification, TIER1_QUALITY_GATE, type GroundTruth, type LanguageAccuracyReport } from '../src/index';

const FIXTURES_ROOT = path.join(__dirname, '../fixtures');

async function runFixture(languageDir: string): Promise<LanguageAccuracyReport> {
  const fixtureRoot = path.join(FIXTURES_ROOT, languageDir);
  const groundTruth: GroundTruth = JSON.parse(fs.readFileSync(path.join(fixtureRoot, 'expected-relations.json'), 'utf8'));
  const adapter = new CodegraphyAdapter();
  // If this rejects, the test fails outright — that IS the "crash 없이 분석되는 fixture 비율 = 1.00" gate.
  const snapshot = await adapter.indexWorkspace(fixtureRoot);
  return evaluateLanguageAccuracy(snapshot, groundTruth, fixtureRoot);
}

describe('Tier 1 language certification (05_indexing_and_language_analysis.md §5-6)', () => {
  it('typescript meets the Tier 1 quality gate', async () => {
    const report = await runFixture('typescript');
    const decision = decideCertification(report, TIER1_QUALITY_GATE);

    expect(decision.status, JSON.stringify({ decision, report }, null, 2)).toBe('certified');
  });

  it('csharp meets the Tier 1 quality gate', async () => {
    const report = await runFixture('csharp');
    const decision = decideCertification(report, TIER1_QUALITY_GATE);

    expect(decision.status, JSON.stringify({ decision, report }, null, 2)).toBe('certified');
  });

  it('kotlin does NOT currently meet the Tier 1 quality gate (documented finding, not a bug in this test)', async () => {
    // Confirmed by direct probing (see PROGRESS.md GOAL 9 notes): this version of
    // @codegraphy-dev/core's Kotlin plugin detects symbols (classes/functions/methods with
    // correct kinds and locations) but produces essentially no relations at all — not even a
    // same-file direct call between two top-level functions, and `class Circle : Shape`
    // resolves to a fake external package instead of the real local interface even when both
    // are in the very same file. This assertion locks in the ACTUAL measured state so a
    // future upstream fix is visible as this test flipping to 'certified', rather than the
    // gap being silently forgotten.
    const report = await runFixture('kotlin');
    const decision = decideCertification(report, TIER1_QUALITY_GATE);

    expect(decision.status, JSON.stringify({ decision, report }, null, 2)).toBe('experimental');
    expect(decision.reasons.some((r) => r.includes('calls'))).toBe(true);
    expect(decision.reasons.some((r) => r.includes('implements'))).toBe(true);
  });

  it('python fails the "crash 없이 분석되는 fixture 비율 = 1.00" gate outright (documented upstream bug)', async () => {
    // Root-caused by direct probing (see PROGRESS.md GOAL 9 notes): @codegraphy-dev/core@1.7.2's
    // Python tree-sitter loader does `(await import('tree-sitter-python')).default` and passes
    // that straight to `parser.setLanguage(...)`. The installed tree-sitter-python@0.25.0
    // nests the real language object one level deeper — `.default.language` — unlike the
    // TypeScript/TSX loaders in the same file, which already do `.default.typescript` /
    // `.default.tsx`. Passing the wrapper object (`{language, nodeTypeInfo}`) instead of the
    // language itself crashes tree-sitter's `setLanguage` on the very first .py file, every
    // time — this is a total, unconditional failure, not a precision shortfall, so this test
    // asserts the rejection directly rather than trying to score a snapshot that never exists.
    // Upstream patch candidate: change that one loader line to
    // `(await import('tree-sitter-python')).default.language`.
    const fixtureRoot = path.join(FIXTURES_ROOT, 'python');
    const adapter = new CodegraphyAdapter();

    await expect(adapter.indexWorkspace(fixtureRoot)).rejects.toThrow();
  });
});
