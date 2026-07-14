import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { GraphLayoutStore } from '../src/layoutStore';

const dirs: string[] = [];
function tmpDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-layout-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('GraphLayoutStore', () => {
  it('returns an empty object when nothing has been saved yet', () => {
    const store = new GraphLayoutStore(tmpDir());
    expect(store.load('ws-1')).toEqual({});
  });

  it('round-trips saved node positions', () => {
    const store = new GraphLayoutStore(tmpDir());
    store.save('ws-1', { a: { x: 1, y: 2 }, b: { x: -3, y: 4.5 } });

    expect(store.load('ws-1')).toEqual({ a: { x: 1, y: 2 }, b: { x: -3, y: 4.5 } });
  });

  it('keeps different workspaces isolated', () => {
    const dir = tmpDir();
    const store = new GraphLayoutStore(dir);
    store.save('ws-1', { a: { x: 1, y: 1 } });
    store.save('ws-2', { a: { x: 9, y: 9 } });

    expect(store.load('ws-1')).toEqual({ a: { x: 1, y: 1 } });
    expect(store.load('ws-2')).toEqual({ a: { x: 9, y: 9 } });
  });

  it('falls back to empty (not a throw) on corrupt file content', () => {
    const dir = tmpDir();
    fs.writeFileSync(path.join(dir, 'ws-1.layout.json'), '{not json', 'utf8');
    const store = new GraphLayoutStore(dir);
    expect(store.load('ws-1')).toEqual({});
  });
});
