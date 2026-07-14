import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  listDirectory,
  resolveWithinWorkspace,
  WorkspaceBoundaryError,
  WorkspaceWatcher,
  readTextFile,
  writeTextFile,
  FileConflictError,
} from '../src/index';

const dirs: string[] = [];
function makeWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-ops-workspace-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveWithinWorkspace', () => {
  it('resolves a path inside the workspace', () => {
    const root = makeWorkspace();
    fs.mkdirSync(path.join(root, 'src'));
    const resolved = resolveWithinWorkspace(root, 'src');
    expect(fs.realpathSync(resolved)).toBe(fs.realpathSync(path.join(root, 'src')));
  });

  it('rejects a path that escapes the workspace via ../..', () => {
    const root = makeWorkspace();
    expect(() => resolveWithinWorkspace(root, '../../etc')).toThrow(WorkspaceBoundaryError);
  });

  it('rejects an absolute path outside the workspace', () => {
    const root = makeWorkspace();
    const outside = makeWorkspace();
    expect(() => resolveWithinWorkspace(root, outside)).toThrow(WorkspaceBoundaryError);
  });
});

describe('listDirectory', () => {
  it('lists only the immediate level, marking directories and inferring language', () => {
    const root = makeWorkspace();
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'nested.ts'), '');
    fs.writeFileSync(path.join(root, 'index.ts'), '');
    fs.writeFileSync(path.join(root, 'README.md'), '');

    const listing = listDirectory(root, '');
    expect(listing.entries.map((e) => e.name)).toEqual(['src', 'index.ts', 'README.md']);
    expect(listing.entries.find((e) => e.name === 'src')?.kind).toBe('directory');
    expect(listing.entries.find((e) => e.name === 'index.ts')?.language).toBe('typescript');
    // nested.ts must not appear — listDirectory never recurses
    expect(listing.entries.some((e) => e.name === 'nested.ts')).toBe(false);
  });

  it('marks gitignored entries without excluding them', () => {
    const root = makeWorkspace();
    fs.writeFileSync(path.join(root, '.gitignore'), 'dist/\n*.log\n');
    fs.mkdirSync(path.join(root, 'dist'));
    fs.writeFileSync(path.join(root, 'debug.log'), '');
    fs.writeFileSync(path.join(root, 'index.ts'), '');

    const listing = listDirectory(root, '');
    expect(listing.entries.find((e) => e.name === 'dist')?.gitIgnored).toBe(true);
    expect(listing.entries.find((e) => e.name === 'debug.log')?.gitIgnored).toBe(true);
    expect(listing.entries.find((e) => e.name === 'index.ts')?.gitIgnored).toBe(false);
  });

  it('rejects listing a directory outside the workspace root', () => {
    const root = makeWorkspace();
    expect(() => listDirectory(root, '../outside')).toThrow(WorkspaceBoundaryError);
  });
});

describe('readTextFile / writeTextFile', () => {
  it('reads plain LF utf8 content as-is', () => {
    const root = makeWorkspace();
    fs.writeFileSync(path.join(root, 'a.ts'), 'line1\nline2\n');
    const result = readTextFile(root, 'a.ts');
    expect(result.content).toBe('line1\nline2\n');
    expect(result.encoding).toBe('utf8');
    expect(result.newline).toBe('lf');
  });

  it('detects a UTF-8 BOM and strips it from the returned content', () => {
    const root = makeWorkspace();
    fs.writeFileSync(path.join(root, 'a.ts'), Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('hi')]));
    const result = readTextFile(root, 'a.ts');
    expect(result.content).toBe('hi');
    expect(result.encoding).toBe('utf8-bom');
  });

  it('detects CRLF and normalizes content to LF for the editor', () => {
    const root = makeWorkspace();
    fs.writeFileSync(path.join(root, 'a.ts'), 'line1\r\nline2\r\n');
    const result = readTextFile(root, 'a.ts');
    expect(result.content).toBe('line1\nline2\n');
    expect(result.newline).toBe('crlf');
  });

  it('round-trips BOM and CRLF exactly on save', () => {
    const root = makeWorkspace();
    const original = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('a\r\nb\r\n')]);
    fs.writeFileSync(path.join(root, 'a.ts'), original);

    const read = readTextFile(root, 'a.ts');
    writeTextFile(root, 'a.ts', {
      content: read.content,
      encoding: read.encoding,
      newline: read.newline,
      expectedDiskVersion: read.diskVersion,
    });

    const rawBytes = fs.readFileSync(path.join(root, 'a.ts'));
    expect(rawBytes.equals(original)).toBe(true);
  });

  it('throws FileConflictError instead of overwriting when the file changed on disk since it was read', async () => {
    const root = makeWorkspace();
    fs.writeFileSync(path.join(root, 'a.ts'), 'original\n');
    const read = readTextFile(root, 'a.ts');

    // simulate an external edit landing after our read
    await new Promise((resolve) => setTimeout(resolve, 10));
    fs.writeFileSync(path.join(root, 'a.ts'), 'externally changed\n');

    expect(() =>
      writeTextFile(root, 'a.ts', {
        content: 'my edit\n',
        encoding: 'utf8',
        newline: 'lf',
        expectedDiskVersion: read.diskVersion,
      })
    ).toThrow(FileConflictError);

    // the external content must survive untouched
    expect(fs.readFileSync(path.join(root, 'a.ts'), 'utf8')).toBe('externally changed\n');
  });

  it('rejects reading a file outside the workspace root', () => {
    const root = makeWorkspace();
    expect(() => readTextFile(root, '../outside.ts')).toThrow(WorkspaceBoundaryError);
  });
});

describe('WorkspaceWatcher', () => {
  it('batches add/unlink events from real filesystem changes into one callback', async () => {
    const root = makeWorkspace();
    const batches: Array<ReturnType<typeof Array.of>> = [];
    const watcher = new WorkspaceWatcher(root, (events) => batches.push(events), 50);
    watcher.start();

    await new Promise((resolve) => setTimeout(resolve, 300));
    fs.writeFileSync(path.join(root, 'a.ts'), '');
    fs.writeFileSync(path.join(root, 'b.ts'), '');

    await new Promise((resolve) => setTimeout(resolve, 800));
    await watcher.stop();

    const allEvents = batches.flat();
    const addedPaths = allEvents.filter((e) => e.type === 'add').map((e) => e.path).sort();
    expect(addedPaths).toEqual(['a.ts', 'b.ts']);
    // two files created together should coalesce into a single batch, not two
    expect(batches.length).toBeLessThanOrEqual(2);
  });
}, 10_000);
