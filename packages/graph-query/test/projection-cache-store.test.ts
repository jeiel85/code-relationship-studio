import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CanonicalGraphSnapshot } from '@product/graph-domain';
import { ProjectionCacheStore } from '../src/index';

const dirs: string[] = [];
function makeCacheDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'graph-query-cache-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function makeSnapshot(overrides: Partial<CanonicalGraphSnapshot> = {}): CanonicalGraphSnapshot {
  return {
    schemaVersion: 1,
    workspaceId: 'ws-1',
    generatedAt: new Date(0).toISOString(),
    engine: { id: '@codegraphy-dev/core', version: '1.7.2' },
    nodes: [],
    edges: [],
    ...overrides,
  };
}

describe('ProjectionCacheStore', () => {
  it('round-trips a saved snapshot on matching schema/engine version', () => {
    const store = new ProjectionCacheStore(makeCacheDir());
    const snapshot = makeSnapshot();
    store.save(snapshot);

    const result = store.load({ workspaceId: 'ws-1', schemaVersion: 1, engineVersion: '1.7.2' });
    expect(result.status).toBe('hit');
    if (result.status === 'hit') {
      expect(result.snapshot.workspaceId).toBe('ws-1');
    }
  });

  it('reports a miss (not a throw) when the cache file does not exist', () => {
    const store = new ProjectionCacheStore(makeCacheDir());
    const result = store.load({ workspaceId: 'never-saved', schemaVersion: 1, engineVersion: '1.7.2' });
    expect(result).toEqual({ status: 'miss', reason: 'cache-file-missing' });
  });

  it('safely recovers (miss, not throw) on schemaVersion mismatch', () => {
    const dir = makeCacheDir();
    const store = new ProjectionCacheStore(dir);
    store.save(makeSnapshot({ schemaVersion: 1 }));

    const result = store.load({ workspaceId: 'ws-1', schemaVersion: 2, engineVersion: '1.7.2' });
    expect(result).toEqual({ status: 'miss', reason: 'schema-version-mismatch' });
  });

  it('safely recovers (miss, not throw) on engine version mismatch', () => {
    const store = new ProjectionCacheStore(makeCacheDir());
    store.save(makeSnapshot({ engine: { id: '@codegraphy-dev/core', version: '1.7.2' } }));

    const result = store.load({ workspaceId: 'ws-1', schemaVersion: 1, engineVersion: '2.0.0' });
    expect(result).toEqual({ status: 'miss', reason: 'engine-version-mismatch' });
  });

  it('safely recovers (miss, not throw) on corrupt JSON', () => {
    const dir = makeCacheDir();
    fs.writeFileSync(path.join(dir, 'ws-1.json'), '{not valid json', 'utf8');
    const store = new ProjectionCacheStore(dir);

    const result = store.load({ workspaceId: 'ws-1', schemaVersion: 1, engineVersion: '1.7.2' });
    expect(result).toEqual({ status: 'miss', reason: 'cache-file-corrupt-json' });
  });

  it('safely recovers (miss, not throw) on schema-invalid content', () => {
    const dir = makeCacheDir();
    fs.writeFileSync(path.join(dir, 'ws-1.json'), JSON.stringify({ not: 'a snapshot' }), 'utf8');
    const store = new ProjectionCacheStore(dir);

    const result = store.load({ workspaceId: 'ws-1', schemaVersion: 1, engineVersion: '1.7.2' });
    expect(result).toEqual({ status: 'miss', reason: 'cache-file-schema-invalid' });
  });
});
