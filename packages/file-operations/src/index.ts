import * as fs from 'node:fs';
import * as path from 'node:path';
import ignore from 'ignore';
import chokidar, { type FSWatcher } from 'chokidar';
import {
  inferLanguageFromPath,
  sortWorkspaceEntries,
  type WorkspaceEntry,
  type DirectoryListing,
} from '@product/workspace-model';

export class WorkspaceBoundaryError extends Error {
  constructor(relativePath: string) {
    super(`Path escapes workspace root: ${relativePath}`);
    this.name = 'WorkspaceBoundaryError';
  }
}

function toPosixRelative(relativePath: string): string {
  return relativePath.split(path.sep).join('/');
}

/**
 * Resolves `relativePath` against `workspaceRoot` and throws `WorkspaceBoundaryError` if the
 * result would escape the workspace — including via a symlink whose real target is outside
 * (09_security_privacy_and_licensing.md §1/§7: "workspace root path boundary validation",
 * "symlink target이 workspace 밖이면 기본적으로 write/delete 금지").
 */
export function resolveWithinWorkspace(workspaceRoot: string, relativePath: string): string {
  const resolvedRoot = fs.realpathSync(workspaceRoot);
  const target = path.resolve(resolvedRoot, relativePath);

  const resolvedTarget = fs.existsSync(target) ? fs.realpathSync(target) : target;
  const relativeToRoot = path.relative(resolvedRoot, resolvedTarget);

  if (relativeToRoot === '') return resolvedRoot;
  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new WorkspaceBoundaryError(relativePath);
  }
  return resolvedTarget;
}

function loadGitignoreMatcher(workspaceRoot: string): ReturnType<typeof ignore> {
  const matcher = ignore();
  try {
    matcher.add(fs.readFileSync(path.join(workspaceRoot, '.gitignore'), 'utf8'));
  } catch {
    // no .gitignore — nothing project-specific to ignore
  }
  matcher.add(['.git']);
  return matcher;
}

/** Lists exactly one directory level — never recurses. Callers lazily expand on demand. */
export function listDirectory(workspaceRoot: string, relativeDirPath: string): DirectoryListing {
  const absoluteDir = resolveWithinWorkspace(workspaceRoot, relativeDirPath);
  const gitignoreMatcher = loadGitignoreMatcher(workspaceRoot);
  const dirents = fs.readdirSync(absoluteDir, { withFileTypes: true });
  const normalizedDirPath = toPosixRelative(relativeDirPath);

  const entries: WorkspaceEntry[] = dirents.map((dirent) => {
    const entryPath = normalizedDirPath ? `${normalizedDirPath}/${dirent.name}` : dirent.name;
    const isDirectory = dirent.isDirectory();
    return {
      path: entryPath,
      name: dirent.name,
      kind: isDirectory ? 'directory' : 'file',
      language: isDirectory ? undefined : inferLanguageFromPath(dirent.name),
      // node-ignore does no fs.stat of its own — a directory-only pattern like `dist/`
      // only matches if the tested path itself ends with `/`.
      gitIgnored: gitignoreMatcher.ignores(isDirectory ? `${entryPath}/` : entryPath),
    };
  });

  return { path: normalizedDirPath, entries: sortWorkspaceEntries(entries) };
}

export type TextEncoding = 'utf8' | 'utf8-bom';
export type Newline = 'lf' | 'crlf';

export interface DiskVersion {
  size: number;
  mtimeMs: number;
}

export interface FileReadResult {
  path: string;
  /** Always LF-normalized for the editor; `newline` records what to restore on save. */
  content: string;
  encoding: TextEncoding;
  newline: Newline;
  diskVersion: DiskVersion;
}

const UTF8_BOM = Buffer.from([0xef, 0xbb, 0xbf]);

/** Reads a text file, detecting its BOM/newline convention so a save can restore them exactly. */
export function readTextFile(workspaceRoot: string, relativeFilePath: string): FileReadResult {
  const absolutePath = resolveWithinWorkspace(workspaceRoot, relativeFilePath);
  const buffer = fs.readFileSync(absolutePath);
  const stat = fs.statSync(absolutePath);

  const hasBom = buffer.length >= 3 && buffer.subarray(0, 3).equals(UTF8_BOM);
  const encoding: TextEncoding = hasBom ? 'utf8-bom' : 'utf8';
  const raw = buffer.toString('utf8', hasBom ? 3 : 0);

  const newline: Newline = raw.includes('\r\n') ? 'crlf' : 'lf';
  const content = newline === 'crlf' ? raw.replace(/\r\n/g, '\n') : raw;

  return {
    path: toPosixRelative(relativeFilePath),
    content,
    encoding,
    newline,
    diskVersion: { size: stat.size, mtimeMs: stat.mtimeMs },
  };
}

export class FileConflictError extends Error {
  constructor(relativeFilePath: string) {
    super(`File changed on disk since it was read: ${relativeFilePath}`);
    this.name = 'FileConflictError';
  }
}

export interface WriteTextFileOptions {
  /** LF-normalized editor content. */
  content: string;
  encoding: TextEncoding;
  newline: Newline;
  /** The `diskVersion` from the read this save is based on — mismatch means an external
   * change happened in between (03_system_architecture.md §6 / 09 "외부 변경 conflict"). */
  expectedDiskVersion: DiskVersion;
}

/** Writes a text file, restoring its original BOM/newline convention, after checking the
 * file hasn't changed on disk since it was read. Throws `FileConflictError` (never silently
 * overwrites) if it has. */
export function writeTextFile(
  workspaceRoot: string,
  relativeFilePath: string,
  options: WriteTextFileOptions
): DiskVersion {
  const absolutePath = resolveWithinWorkspace(workspaceRoot, relativeFilePath);

  let currentStat: fs.Stats | undefined;
  try {
    currentStat = fs.statSync(absolutePath);
  } catch {
    currentStat = undefined;
  }

  if (
    currentStat &&
    (currentStat.size !== options.expectedDiskVersion.size || currentStat.mtimeMs !== options.expectedDiskVersion.mtimeMs)
  ) {
    throw new FileConflictError(relativeFilePath);
  }

  const body = options.newline === 'crlf' ? options.content.replace(/\n/g, '\r\n') : options.content;
  const encoded =
    options.encoding === 'utf8-bom' ? Buffer.concat([UTF8_BOM, Buffer.from(body, 'utf8')]) : Buffer.from(body, 'utf8');

  fs.writeFileSync(absolutePath, encoded);
  const newStat = fs.statSync(absolutePath);
  return { size: newStat.size, mtimeMs: newStat.mtimeMs };
}

export interface WorkspaceFsEvent {
  type: 'add' | 'addDir' | 'unlink' | 'unlinkDir' | 'change';
  path: string;
}

const FS_EVENT_TYPES = ['add', 'addDir', 'unlink', 'unlinkDir', 'change'] as const;

/** Batches raw chokidar events over a short window so a bulk external change (branch switch,
 * git checkout) produces one tree patch instead of hundreds of renderer updates. */
export class WorkspaceWatcher {
  private watcher: FSWatcher | undefined;
  private pending: WorkspaceFsEvent[] = [];
  private flushTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly workspaceRoot: string,
    private readonly onBatch: (events: WorkspaceFsEvent[]) => void,
    private readonly batchDelayMs = 100
  ) {}

  start(): void {
    this.watcher = chokidar.watch(this.workspaceRoot, {
      ignoreInitial: true,
      ignored: ['**/.git/**'],
    });
    for (const type of FS_EVENT_TYPES) {
      this.watcher.on(type, (absolutePath: string) => this.queue(type, absolutePath));
    }
  }

  private queue(type: WorkspaceFsEvent['type'], absolutePath: string): void {
    const relativePath = toPosixRelative(path.relative(this.workspaceRoot, absolutePath));
    this.pending.push({ type, path: relativePath });
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => this.flush(), this.batchDelayMs);
  }

  private flush(): void {
    const batch = this.pending;
    this.pending = [];
    this.flushTimer = undefined;
    if (batch.length > 0) this.onBatch(batch);
  }

  async stop(): Promise<void> {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    await this.watcher?.close();
  }
}
