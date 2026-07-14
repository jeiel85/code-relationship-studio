import { describe, expect, it } from 'vitest';
import type { WorkspaceEntry } from '@product/workspace-model';
import { flattenVisibleRows } from '../src/renderer/state/workspaceTree';

function file(p: string): WorkspaceEntry {
  return { path: p, name: p.split('/').pop()!, kind: 'file', gitIgnored: false };
}
function dir(p: string): WorkspaceEntry {
  return { path: p, name: p.split('/').pop()!, kind: 'directory', gitIgnored: false };
}

describe('flattenVisibleRows', () => {
  it('only includes children of expanded directories', () => {
    const listingsByDir = {
      '': [dir('src'), file('README.md')],
      src: [file('src/a.ts'), file('src/b.ts')],
    };

    const collapsed = flattenVisibleRows(listingsByDir, {});
    expect(collapsed.map((r) => r.entry.path)).toEqual(['src', 'README.md']);

    const expanded = flattenVisibleRows(listingsByDir, { src: true });
    expect(expanded.map((r) => r.entry.path)).toEqual(['src', 'src/a.ts', 'src/b.ts', 'README.md']);
    expect(expanded.find((r) => r.entry.path === 'src/a.ts')?.depth).toBe(1);
  });

  it('recurses through multiple nested expanded levels', () => {
    const listingsByDir = {
      '': [dir('a')],
      a: [dir('a/b')],
      'a/b': [file('a/b/c.ts')],
    };

    const rows = flattenVisibleRows(listingsByDir, { a: true, 'a/b': true });
    expect(rows.map((r) => r.entry.path)).toEqual(['a', 'a/b', 'a/b/c.ts']);
    expect(rows.map((r) => r.depth)).toEqual([0, 1, 2]);
  });

  it('handles a 100,000-entry flat synthetic tree within a performance budget', () => {
    // 11_goal_implementation_plan.md GOAL 4 names "100,000-entry synthetic tree" without a
    // numeric latency target — this budget is our own gate for the flatten step that feeds
    // react-window's virtualization (the operation that must not block the UI thread).
    const BUDGET_MS = 200;
    const rootEntries: WorkspaceEntry[] = [];
    const listingsByDir: Record<string, WorkspaceEntry[]> = {};

    for (let folder = 0; folder < 100; folder++) {
      const folderPath = `folder-${folder}`;
      rootEntries.push(dir(folderPath));
      const children: WorkspaceEntry[] = [];
      for (let f = 0; f < 1000; f++) {
        children.push(file(`${folderPath}/file-${f}.ts`));
      }
      listingsByDir[folderPath] = children;
    }
    listingsByDir[''] = rootEntries;

    const expandedDirs = Object.fromEntries(rootEntries.map((e) => [e.path, true]));

    const start = performance.now();
    const rows = flattenVisibleRows(listingsByDir, expandedDirs);
    const elapsed = performance.now() - start;

    expect(rows.length).toBe(100_000 + 100);
    expect(elapsed).toBeLessThan(BUDGET_MS);
  });
});
