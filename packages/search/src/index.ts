import { spawn } from 'node:child_process';
import * as path from 'node:path';

/**
 * `@vscode/ripgrep` is ESM-only (`"type": "module"`). Electron's main/utility processes run
 * on Electron 31's bundled Node 20.18.0, which does not support synchronous `require()` of
 * ESM (see packages/codegraphy-adapter for the first, empirically-confirmed case of this).
 * A dynamic `import()` works from CommonJS on every Node version, so `rgPath` is resolved
 * lazily instead of through a static import.
 */
let rgPathPromise: Promise<string> | null = null;
function getRgPath(): Promise<string> {
  if (!rgPathPromise) {
    rgPathPromise = import('@vscode/ripgrep').then((mod) => mod.rgPath);
  }
  return rgPathPromise;
}

export interface SearchTextOptions {
  maxResults?: number;
  timeoutMs?: number;
  caseSensitive?: boolean;
  /** false (default) treats `pattern` as a literal string, not a regex. */
  regex?: boolean;
}

export interface TextMatch {
  /** workspace-root-relative, posix separators */
  path: string;
  /** 0-based, matching the product's SourceRange convention */
  line: number;
  /** 0-based UTF-16 code unit offset (converted from ripgrep's UTF-8 byte offset) */
  column: number;
  endColumn: number;
  lineText: string;
  matchText: string;
}

export class SearchTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Search did not complete within ${timeoutMs}ms`);
    this.name = 'SearchTimeoutError';
  }
}

interface RgJsonMatch {
  type: 'match';
  data: {
    path: { text: string };
    lines: { text: string };
    line_number: number;
    submatches: Array<{ match: { text: string }; start: number; end: number }>;
  };
}

function isRgJsonMatch(value: unknown): value is RgJsonMatch {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'match';
}

/** Converts a ripgrep UTF-8 byte offset within `lineText` to a 0-based UTF-16 code unit offset. */
function byteOffsetToUtf16Offset(lineText: string, byteOffset: number): number {
  return Buffer.from(lineText, 'utf8').subarray(0, byteOffset).toString('utf8').length;
}

function toPosixRelative(workspaceRoot: string, absolutePath: string): string {
  return path.relative(workspaceRoot, absolutePath).split(path.sep).join('/');
}

/** Wraps the bundled ripgrep binary for file listing (quick-open) and full-text search. */
export class RipgrepSearch {
  private async run(args: string[], workspaceRoot: string, timeoutMs: number): Promise<string> {
    const rgPath = await getRgPath();

    return new Promise((resolve, reject) => {
      // GOAL 11 follow-up (PROGRESS.md: 5,000-file workspace, 3rd ripgrep spawn hitting a
      // reproducible 5s timeout on Windows even though the same command runs in ~0.5s from a
      // shell). `rg.exe` is a console-subsystem binary; Electron's main process has no
      // console, so without `windowsHide` Windows must attach a fresh console host on every
      // spawn -- overhead that only this GUI-subsystem host pays, not a shell. Low-risk: a
      // no-op on non-Windows platforms.
      const child = spawn(rgPath, args, { cwd: workspaceRoot, windowsHide: true });
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill();
      }, timeoutMs);

      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString('utf8');
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (timedOut) {
          reject(new SearchTimeoutError(timeoutMs));
        } else if (code !== 0 && code !== 1) {
          // rg exits 1 for "no matches" — not an error condition for us.
          reject(new Error(`ripgrep exited with code ${code}: ${stderr}`));
        } else {
          resolve(stdout);
        }
      });
    });
  }

  /**
   * Lists non-ignored files — the data source for quick-open. `--no-require-git` makes
   * `.gitignore` apply even when the workspace isn't an actual git repository (confirmed:
   * ripgrep otherwise silently ignores .gitignore rules with no `.git` directory present) —
   * matching packages/file-operations' `listDirectory`, which parses `.gitignore`
   * unconditionally.
   */
  async listFiles(workspaceRoot: string, options: { maxResults?: number; timeoutMs?: number } = {}): Promise<string[]> {
    const stdout = await this.run(['--files', '--no-require-git'], workspaceRoot, options.timeoutMs ?? 5000);
    const files = stdout
      .split('\n')
      .filter((line) => line.length > 0)
      .map((absolutePath) => toPosixRelative(workspaceRoot, path.resolve(workspaceRoot, absolutePath)));
    return options.maxResults ? files.slice(0, options.maxResults) : files;
  }

  async searchText(workspaceRoot: string, pattern: string, options: SearchTextOptions = {}): Promise<TextMatch[]> {
    const maxResults = options.maxResults ?? 200;
    const args = ['--json', '--max-count', String(maxResults), '--no-require-git'];
    if (!options.caseSensitive) args.push('--ignore-case');
    if (!options.regex) args.push('--fixed-strings');
    args.push(pattern, '.');

    const stdout = await this.run(args, workspaceRoot, options.timeoutMs ?? 5000);
    const matches: TextMatch[] = [];

    for (const line of stdout.split('\n')) {
      if (!line) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      if (!isRgJsonMatch(parsed)) continue;

      const { data } = parsed;
      const relativePath = toPosixRelative(workspaceRoot, path.resolve(workspaceRoot, data.path.text));
      const lineText = data.lines.text.replace(/\r?\n$/, '');

      for (const submatch of data.submatches) {
        matches.push({
          path: relativePath,
          line: data.line_number - 1,
          column: byteOffsetToUtf16Offset(lineText, submatch.start),
          endColumn: byteOffsetToUtf16Offset(lineText, submatch.end),
          lineText,
          matchText: submatch.match.text,
        });
        if (matches.length >= maxResults) return matches;
      }
    }

    return matches;
  }
}
