import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DiagnosticsRecorder, CrashReportStore, buildDiagnosticsExport, writeDiagnosticsBundle } from '../src/index';

const dirs: string[] = [];
function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diagnostics-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('DiagnosticsRecorder.toJsonlEntries', () => {
  it('emits one JSON object per line, each tagged with a type and an ISO timestamp', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.recordPhaseTiming('index-workspace', 123);
    recorder.recordAnalyzerError('typescript');
    recorder.recordGraphSize(10, 20);

    const lines = recorder.toJsonlEntries();
    expect(lines.length).toBeGreaterThanOrEqual(3);

    const entries = lines.map((line) => JSON.parse(line) as Record<string, unknown>);
    for (const entry of entries) {
      expect(typeof entry.type).toBe('string');
      expect(typeof entry.timestamp).toBe('string');
      expect(() => new Date(entry.timestamp as string).toISOString()).not.toThrow();
    }

    expect(entries).toContainEqual(
      expect.objectContaining({ type: 'phase-timing', phase: 'index-workspace', durationMs: 123 })
    );
    expect(entries).toContainEqual(expect.objectContaining({ type: 'analyzer-error', analyzerId: 'typescript', count: 1 }));
    expect(entries).toContainEqual(expect.objectContaining({ type: 'graph-size', nodeCount: 10, edgeCount: 20 }));
  });

  it('accumulates repeated analyzer errors into a single per-analyzer count', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.recordAnalyzerError('typescript');
    recorder.recordAnalyzerError('typescript');
    recorder.recordAnalyzerError('python');

    const entries = recorder.toJsonlEntries().map((line) => JSON.parse(line) as Record<string, unknown>);
    const analyzerEntries = entries.filter((e) => e.type === 'analyzer-error');

    expect(analyzerEntries).toContainEqual(expect.objectContaining({ analyzerId: 'typescript', count: 2 }));
    expect(analyzerEntries).toContainEqual(expect.objectContaining({ analyzerId: 'python', count: 1 }));
  });

  it('does not emit a memory-high-water-mark entry until sampleMemory has been called', () => {
    const recorder = new DiagnosticsRecorder();
    const beforeSampling = recorder.toJsonlEntries().map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(beforeSampling.some((e) => e.type === 'memory-high-water-mark')).toBe(false);

    recorder.sampleMemory();
    const afterSampling = recorder.toJsonlEntries().map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(afterSampling.some((e) => e.type === 'memory-high-water-mark')).toBe(true);
  });
});

describe('DiagnosticsRecorder.sampleMemory', () => {
  it('does not throw and tracks a positive, monotonically non-decreasing high-water mark', () => {
    const recorder = new DiagnosticsRecorder();
    const samples: number[] = [];

    for (let i = 0; i < 5; i++) {
      expect(() => recorder.sampleMemory()).not.toThrow();
      samples.push(recorder.getMemoryHighWaterMarkBytes());
    }

    expect(samples[0]).toBeGreaterThan(0);
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i]).toBeGreaterThanOrEqual(samples[i - 1]);
    }
  });

  it('raises the high-water mark after a large, sustained allocation', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.sampleMemory();
    const before = recorder.getMemoryHighWaterMarkBytes();

    // Kept referenced for the remainder of the test so it cannot be garbage-collected before
    // the next sample — forces heapUsed to measurably increase.
    const bigBuffers: string[] = [];
    for (let i = 0; i < 50; i++) bigBuffers.push('x'.repeat(1_000_000));

    recorder.sampleMemory();
    const after = recorder.getMemoryHighWaterMarkBytes();

    expect(after).toBeGreaterThan(before);
    expect(bigBuffers).toHaveLength(50);
  });
});

describe('CrashReportStore', () => {
  it('returns an empty array when no crash file exists yet', () => {
    const store = new CrashReportStore(path.join(tmpDir(), 'crashes.jsonl'));
    expect(store.readAll()).toEqual([]);
  });

  it('round-trips appended crash reports through a real temp file', () => {
    const filePath = path.join(tmpDir(), 'crashes.jsonl');
    const store = new CrashReportStore(filePath);

    store.recordCrash({ processName: 'main', message: 'first crash' });
    store.recordCrash({ processName: 'renderer', message: 'second crash', stack: 'Error: boom\n  at x' });

    const reloaded = new CrashReportStore(filePath).readAll();
    expect(reloaded).toHaveLength(2);
    expect(reloaded[0]).toMatchObject({ processName: 'main', message: 'first crash' });
    expect(reloaded[1]).toMatchObject({ processName: 'renderer', message: 'second crash', stack: 'Error: boom\n  at x' });
    expect(typeof reloaded[0].timestamp).toBe('string');
  });

  it('appends each crash as its own JSONL line', () => {
    const filePath = path.join(tmpDir(), 'crashes.jsonl');
    const store = new CrashReportStore(filePath);
    store.recordCrash({ processName: 'main', message: 'a' });
    store.recordCrash({ processName: 'main', message: 'b' });

    const raw = fs.readFileSync(filePath, 'utf8');
    const lines = raw.split('\n').filter((l) => l.length > 0);
    expect(lines).toHaveLength(2);
    expect(() => JSON.parse(lines[0])).not.toThrow();
    expect(() => JSON.parse(lines[1])).not.toThrow();
  });

  it('skips corrupt lines instead of discarding the whole file', () => {
    const filePath = path.join(tmpDir(), 'crashes.jsonl');
    fs.writeFileSync(filePath, '{"processName":"main","message":"ok","timestamp":"2024-01-01T00:00:00.000Z"}\nnot json\n', 'utf8');

    const records = new CrashReportStore(filePath).readAll();
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ processName: 'main', message: 'ok' });
  });
});

describe('buildDiagnosticsExport', () => {
  const rawPath = 'D:\\Project\\code_relationship_studio\\packages\\secret\\customer-data.ts';

  it('redacts path-like strings when redactPaths is true', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.recordPhaseTiming('index-workspace', 42);

    const crashesFile = path.join(tmpDir(), 'crashes.jsonl');
    const crashes = new CrashReportStore(crashesFile);
    crashes.recordCrash({ processName: 'main', message: `failed to read ${rawPath}`, stack: `Error\n  at load (${rawPath}:10:5)` });

    // Compared via the parsed field values (not raw bundle text): JSON.stringify escapes
    // backslashes, so a Windows path's raw-text form never appears verbatim in the JSON output
    // even when unredacted — the parsed string value is what "verbatim" means here.
    const findCrashReport = (bundle: string): Record<string, string> => {
      const entry = bundle
        .split('\n')
        .filter((l) => l.length > 0)
        .map((l) => JSON.parse(l) as Record<string, unknown>)
        .find((e) => e.type === 'crash-report');
      return entry as Record<string, string>;
    };

    const redacted = buildDiagnosticsExport(recorder, crashes, { redactPaths: true, appVersion: '1.0.0', platform: 'win32' });
    const redactedCrash = findCrashReport(redacted);
    expect(redactedCrash.message).not.toContain(rawPath);
    expect(redactedCrash.stack).not.toContain(rawPath);
    expect(redacted).toContain('<redacted:sha256-');

    const unredacted = buildDiagnosticsExport(recorder, crashes, { redactPaths: false, appVersion: '1.0.0', platform: 'win32' });
    const unredactedCrash = findCrashReport(unredacted);
    expect(unredactedCrash.message).toContain(rawPath);
    expect(unredactedCrash.stack).toContain(rawPath);
  });

  it('redacts the same path to the same stable token wherever it recurs in one export', () => {
    const recorder = new DiagnosticsRecorder();
    const crashesFile = path.join(tmpDir(), 'crashes.jsonl');
    const crashes = new CrashReportStore(crashesFile);
    crashes.recordCrash({ processName: 'main', message: `boom at ${rawPath}`, stack: `at a (${rawPath})\n  at b (${rawPath})` });

    const redacted = buildDiagnosticsExport(recorder, crashes, { redactPaths: true, appVersion: '1.0.0', platform: 'win32' });
    const tokens = [...redacted.matchAll(/<redacted:sha256-[0-9a-f]{8}>/g)].map((m) => m[0]);
    expect(tokens.length).toBeGreaterThanOrEqual(3);
    expect(new Set(tokens).size).toBe(1);
  });

  it('includes a header line with appVersion, platform, and generatedAt', () => {
    const recorder = new DiagnosticsRecorder();
    const crashes = new CrashReportStore(path.join(tmpDir(), 'crashes.jsonl'));

    const bundle = buildDiagnosticsExport(recorder, crashes, { redactPaths: false, appVersion: '2.3.4', platform: 'darwin' });
    const firstLine = JSON.parse(bundle.split('\n')[0]) as Record<string, unknown>;
    expect(firstLine).toMatchObject({ type: 'header', appVersion: '2.3.4', platform: 'darwin' });
    expect(typeof firstLine.generatedAt).toBe('string');
  });

  it('includes a crash summary reflecting the number of stored crash reports', () => {
    const recorder = new DiagnosticsRecorder();
    const crashesFile = path.join(tmpDir(), 'crashes.jsonl');
    const crashes = new CrashReportStore(crashesFile);
    crashes.recordCrash({ processName: 'main', message: 'one' });
    crashes.recordCrash({ processName: 'main', message: 'two' });

    const bundle = buildDiagnosticsExport(recorder, crashes, { redactPaths: false, appVersion: '1.0.0', platform: 'win32' });
    const entries = bundle
      .split('\n')
      .filter((l) => l.length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    const summary = entries.find((e) => e.type === 'crash-summary');
    expect(summary).toMatchObject({ totalCount: 2 });
  });

  it('never includes file contents — only counts/timings/ids from the recorder', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.recordPhaseTiming('index-workspace', 10);
    recorder.recordAnalyzerError('typescript');
    recorder.recordGraphSize(5, 7);
    const crashes = new CrashReportStore(path.join(tmpDir(), 'crashes.jsonl'));

    const bundle = buildDiagnosticsExport(recorder, crashes, { redactPaths: false, appVersion: '1.0.0', platform: 'win32' });
    const recorderLines = bundle
      .split('\n')
      .filter((l) => l.length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>)
      .filter((e) => ['phase-timing', 'analyzer-error', 'graph-size'].includes(e.type as string));

    for (const entry of recorderLines) {
      expect(Object.keys(entry).sort()).not.toContain('content');
      expect(Object.keys(entry).sort()).not.toContain('fileContent');
    }
  });
});

describe('writeDiagnosticsBundle', () => {
  it('writes the exact bundle string to the destination file', () => {
    const destFilePath = path.join(tmpDir(), 'export.jsonl');
    const bundle = '{"type":"header"}\n{"type":"phase-timing","phase":"x","durationMs":1,"timestamp":"2024-01-01T00:00:00.000Z"}\n';

    writeDiagnosticsBundle(bundle, destFilePath);

    expect(fs.readFileSync(destFilePath, 'utf8')).toBe(bundle);
  });

  it('round-trips a real buildDiagnosticsExport bundle through disk', () => {
    const recorder = new DiagnosticsRecorder();
    recorder.recordPhaseTiming('index-workspace', 99);
    const crashes = new CrashReportStore(path.join(tmpDir(), 'crashes.jsonl'));
    const bundle = buildDiagnosticsExport(recorder, crashes, { redactPaths: false, appVersion: '1.0.0', platform: 'win32' });

    const destFilePath = path.join(tmpDir(), 'export.jsonl');
    writeDiagnosticsBundle(bundle, destFilePath);

    expect(fs.readFileSync(destFilePath, 'utf8')).toBe(bundle);
  });
});
