import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * 03_system_architecture.md §7 "Observability": "외부 텔레메트리는 없지만 로컬 진단은 제공한다."
 * Everything in this package stays on the local filesystem and is only ever written in
 * response to an explicit action (a crash, or a user-initiated export) — never on a timer,
 * never sent anywhere.
 */

export type DiagnosticsEntry =
  | { type: 'phase-timing'; phase: string; durationMs: number; timestamp: string }
  | { type: 'analyzer-error'; analyzerId: string; count: number; timestamp: string }
  | { type: 'graph-size'; nodeCount: number; edgeCount: number; timestamp: string }
  | { type: 'memory-high-water-mark'; heapUsedBytes: number; timestamp: string };

/**
 * In-memory-only structured log (03_system_architecture.md §7 "구조화된 JSONL 로그"). Nothing
 * here touches disk — `toJsonlEntries` just materializes the current buffer as JSONL lines for
 * a caller (e.g. `buildDiagnosticsExport`) to write out. Only phase names, analyzer ids, and
 * counts are recorded — never file contents or arbitrary paths, per §7 "개인정보가 포함될 수
 * 있는 파일 내용은 로그 금지": callers must pass identifiers like "typescript" or
 * "index-workspace", not filesystem paths, into `recordPhaseTiming`/`recordAnalyzerError`.
 */
export class DiagnosticsRecorder {
  private readonly phaseTimings: Array<{ phase: string; durationMs: number; timestamp: string }> = [];
  private readonly analyzerErrorCounts = new Map<string, { count: number; timestamp: string }>();
  private readonly graphSizes: Array<{ nodeCount: number; edgeCount: number; timestamp: string }> = [];
  private memoryHighWaterMarkBytes = 0;

  recordPhaseTiming(phase: string, durationMs: number): void {
    this.phaseTimings.push({ phase, durationMs, timestamp: new Date().toISOString() });
  }

  recordAnalyzerError(analyzerId: string): void {
    const existing = this.analyzerErrorCounts.get(analyzerId);
    this.analyzerErrorCounts.set(analyzerId, {
      count: (existing?.count ?? 0) + 1,
      timestamp: new Date().toISOString(),
    });
  }

  recordGraphSize(nodeCount: number, edgeCount: number): void {
    this.graphSizes.push({ nodeCount, edgeCount, timestamp: new Date().toISOString() });
  }

  /**
   * Uses `process.memoryUsage()` directly (not any Electron API) so this class works, and is
   * unit-testable, in plain Node — the main process is expected to call this periodically, but
   * nothing about this class assumes Electron is running.
   */
  sampleMemory(): void {
    const heapUsedBytes = process.memoryUsage().heapUsed;
    if (heapUsedBytes > this.memoryHighWaterMarkBytes) {
      this.memoryHighWaterMarkBytes = heapUsedBytes;
    }
  }

  getMemoryHighWaterMarkBytes(): number {
    return this.memoryHighWaterMarkBytes;
  }

  toJsonlEntries(): string[] {
    const entries: DiagnosticsEntry[] = [];

    for (const timing of this.phaseTimings) {
      entries.push({ type: 'phase-timing', ...timing });
    }
    for (const [analyzerId, info] of this.analyzerErrorCounts) {
      entries.push({ type: 'analyzer-error', analyzerId, count: info.count, timestamp: info.timestamp });
    }
    for (const size of this.graphSizes) {
      entries.push({ type: 'graph-size', ...size });
    }
    // Only emitted once memory has actually been sampled — no point logging a zero baseline.
    if (this.memoryHighWaterMarkBytes > 0) {
      entries.push({
        type: 'memory-high-water-mark',
        heapUsedBytes: this.memoryHighWaterMarkBytes,
        timestamp: new Date().toISOString(),
      });
    }

    return entries.map((entry) => JSON.stringify(entry));
  }
}

export interface CrashReportInfo {
  processName: string;
  message: string;
  stack?: string;
}

export interface CrashReportRecord extends CrashReportInfo {
  timestamp: string;
}

/**
 * 03_system_architecture.md §7 "crash report 로컬 저장": unlike `DiagnosticsRecorder`, a crash
 * must survive process death, so `recordCrash` appends to disk immediately instead of buffering
 * in memory.
 */
export class CrashReportStore {
  constructor(private readonly filePath: string) {}

  recordCrash(info: CrashReportInfo): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const record: CrashReportRecord = { ...info, timestamp: new Date().toISOString() };
    fs.appendFileSync(this.filePath, JSON.stringify(record) + '\n', 'utf8');
  }

  readAll(): CrashReportRecord[] {
    let raw: string;
    try {
      raw = fs.readFileSync(this.filePath, 'utf8');
    } catch {
      return [];
    }

    const records: CrashReportRecord[] = [];
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try {
        records.push(JSON.parse(line) as CrashReportRecord);
      } catch {
        // A single corrupt line (e.g. a torn write from a hard crash) shouldn't lose every
        // other crash report in the file.
      }
    }
    return records;
  }
}

export interface DiagnosticsExportOptions {
  /** 03_system_architecture.md §7 "경로는 사용자 선택 시 redact export". */
  redactPaths: boolean;
  appVersion: string;
  platform: string;
}

/**
 * Matches delimited tokens containing a path separator — deliberately the same broad "contains
 * '/' or '\\'" test called out by the design doc, rather than a strict path grammar. Applied
 * only to the known free-text fields of a crash report (`message`/`stack`, which is where a
 * stack trace's absolute file paths actually show up) — phase-timing and analyzer-error entries
 * never carry raw paths in the first place (see `DiagnosticsRecorder`), so there is nothing else
 * in the export that needs scanning. `()<>` are excluded as delimiters, not just whitespace/
 * quotes, because Node/V8 stack frames wrap the path as `at fn (path:line:col)` — without this,
 * the same path would hash to a *different* token depending on whether it appeared bare (e.g. in
 * `message`) or paren-wrapped (in `stack`), defeating the "same path -> same token" correlation
 * guarantee.
 */
const PATH_TOKEN_PATTERN = /[^\s"'`()<>]*[\\/][^\s"'`()<>]*/g;

/** Same input always hashes to the same token, so repeated occurrences of one path across a
 *  single export can still be correlated — without the real path being recoverable. */
function redactPathsInText(text: string): string {
  return text.replace(PATH_TOKEN_PATTERN, (match) => {
    const hash = crypto.createHash('sha256').update(match).digest('hex').slice(0, 8);
    return `<redacted:sha256-${hash}>`;
  });
}

/**
 * Builds the full local diagnostics bundle as a single JSONL string: a header line, the
 * recorder's buffered entries, and a crash summary. Pure — does not touch disk; pair with
 * `writeDiagnosticsBundle` to actually create a file.
 */
export function buildDiagnosticsExport(
  recorder: DiagnosticsRecorder,
  crashes: CrashReportStore,
  options: DiagnosticsExportOptions
): string {
  const generatedAt = new Date().toISOString();
  const lines: string[] = [];

  lines.push(JSON.stringify({ type: 'header', appVersion: options.appVersion, platform: options.platform, generatedAt }));
  lines.push(...recorder.toJsonlEntries());

  const crashRecords = crashes.readAll();
  lines.push(JSON.stringify({ type: 'crash-summary', totalCount: crashRecords.length, timestamp: generatedAt }));

  for (const crash of crashRecords) {
    const message = options.redactPaths ? redactPathsInText(crash.message) : crash.message;
    const stack = crash.stack === undefined ? undefined : options.redactPaths ? redactPathsInText(crash.stack) : crash.stack;
    lines.push(
      JSON.stringify({
        type: 'crash-report',
        processName: crash.processName,
        message,
        ...(stack === undefined ? {} : { stack }),
        timestamp: crash.timestamp,
      })
    );
  }

  return lines.join('\n') + '\n';
}

/**
 * 03_system_architecture.md §7 "사용자가 직접 export할 때만 파일 생성": kept as its own function,
 * separate from `buildDiagnosticsExport`, so the caller (Electron main process) decides exactly
 * when a file is created — this must only run in direct response to an explicit user export
 * action, never automatically.
 */
export function writeDiagnosticsBundle(bundle: string, destFilePath: string): void {
  fs.writeFileSync(destFilePath, bundle, 'utf8');
}
