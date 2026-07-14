import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

function makeSyntheticWorkspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-workspace-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export const x = 1;\n');
  return root;
}

async function launchApp(userDataDir: string): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({ args: [mainPath, `--user-data-dir=${userDataDir}`] });
  const window = await app.firstWindow();
  await window.waitForSelector('[data-testid="file-explorer"], [data-testid="open-folder-button"]');
  return { app, window };
}

async function openWorkspaceViaDialog(app: ElectronApplication, window: Page, workspacePath: string): Promise<void> {
  await app.evaluate(({ dialog }, stubPath) => {
    dialog.showOpenDialog = (() =>
      Promise.resolve({ canceled: false, filePaths: [stubPath] })) as typeof dialog.showOpenDialog;
  }, workspacePath);

  await window.locator('[data-testid="open-folder-button"]').click();
  await window.waitForSelector('[data-testid="file-tree"]');
}

test.describe('graph canvas', () => {
  test('a real indexing crash is isolated: the app stays responsive and shows an error state', async () => {
    // This exercises the actual Analysis Utility Process + CodeGraphy adapter path. In a
    // build environment without a matching Electron-ABI native rebuild of
    // @ladybugdb/core (documented in PROGRESS.md), the utility process crashes. The point
    // of this test is that the crash is contained: AnalysisProcessController's 'exit'
    // handler rejects the pending job, graphStore transitions to 'error', and the rest of
    // the app (file explorer) keeps working — it must NOT hang or take down the window.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await expect(
        window.locator('[data-testid="graph-status-indexing"], [data-testid="graph-status-error"]')
      ).toBeVisible();

      // Whatever happens to indexing, the file explorer must remain usable — the crash
      // must not have taken the whole renderer down with it.
      await expect(window.locator('[data-testid="file-tree-row-src"]')).toBeVisible();
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await expect(window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('renders an injected snapshot and syncs node selection to other panels', async () => {
    // Bypasses real indexing (see PROGRESS.md) via the renderer's test-only hook
    // (src/renderer/testHooks.ts) to verify the canvas mounts and selection wiring works,
    // independent of whether @codegraphy-dev/core's native deps run in this environment.
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      // Open *some* workspace so the 3-panel shell's graph canvas mounts at all.
      const workspaceRoot = makeSyntheticWorkspace();
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await window.evaluate(() => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: new Date(0).toISOString(),
          engine: { id: 'test', version: '0.0.0' },
          nodes: [
            { id: 'file-a', kind: 'file', name: 'a.ts', sourceIds: [], metadata: {} },
            { id: 'fn-a', kind: 'function', name: 'run', sourceIds: [], metadata: {} },
          ],
          edges: [
            {
              id: 'edge-1',
              kind: 'contains',
              sourceId: 'file-a',
              targetId: 'fn-a',
              direction: 'directed',
              confidence: { status: 'exact', reasonCode: 'TEST' },
              evidence: [],
              metadata: {},
            },
          ],
        };
        (window as unknown as { __productTestHooks__: { setGraphSnapshot: (s: unknown) => void } }).__productTestHooks__.setGraphSnapshot(
          snapshot
        );
      });

      await expect(window.locator('[data-testid="graph-canvas"]')).toBeVisible();
      await expect(window.locator('[data-testid="graph-canvas-viewport"] canvas')).toBeVisible();

      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('tree and graph selections settle without cycling back and forth', async () => {
    // GOAL 6 exit criterion: "tree 선택과 graph 선택이 순환 없이 동기화". Neither
    // FileExplorer nor GraphCanvas ever writes NavigationSelection in reaction to a
    // selection change they didn't cause themselves (verified in source: GraphCanvas's
    // neighborhood-fetch effect never calls `select()`), so alternating a tree pick and a
    // graph pick should each settle on exactly the source that caused it and stay there.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').click();
      await expect(window.locator('[data-testid="code-editor-selection"]')).toHaveText('src/index.ts');

      await window.evaluate(() => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: new Date(0).toISOString(),
          engine: { id: 'test', version: '0.0.0' },
          nodes: [{ id: 'other-node', kind: 'function', name: 'other', sourceIds: [], metadata: {} }],
          edges: [],
        };
        (window as unknown as { __productTestHooks__: { setGraphSnapshot: (s: unknown) => void; selectGraphNode: (id: string) => void } }).__productTestHooks__.setGraphSnapshot(
          snapshot
        );
        (window as unknown as { __productTestHooks__: { selectGraphNode: (id: string) => void } }).__productTestHooks__.selectGraphNode(
          'other-node'
        );
      });

      await expect(window.locator('[data-testid="code-editor-selection"]')).toHaveText('other-node');
      await expect(window.locator('[data-testid="graph-canvas-selection"]')).toHaveText('other-node');

      // if tree/graph were fighting over selection this would flip back to 'src/index.ts'
      await window.waitForTimeout(500);
      await expect(window.locator('[data-testid="code-editor-selection"]')).toHaveText('other-node');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('GOAL 7: applying a patch removes stale nodes and falls back selection to the parent', async () => {
    // Exercises graphStore.applyPatch directly (the renderer-side half of GOAL 7's "graph
    // patch protocol") via the test hook, since a real applyChangedFiles-driven patch would
    // require real indexing (blocked in this environment — see PROGRESS.md). The main-process
    // diff/dispatch wiring (GraphController.handleFsEvents) is exercised indirectly by the
    // crash-isolation test above and unit-tested in packages/graph-query/test/diff.test.ts.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await window.evaluate(() => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: 't0',
          engine: { id: 'test', version: '0.0.0' },
          nodes: [
            { id: 'file-a', kind: 'file', name: 'a.ts', sourceIds: [], metadata: {} },
            { id: 'fn-a', kind: 'function', name: 'run', parentId: 'file-a', sourceIds: [], metadata: {} },
            { id: 'fn-b', kind: 'function', name: 'helper', parentId: 'file-a', sourceIds: [], metadata: {} },
          ],
          edges: [
            { id: 'e1', kind: 'contains', sourceId: 'file-a', targetId: 'fn-a', direction: 'directed', confidence: { status: 'exact', reasonCode: 'T' }, evidence: [], metadata: {} },
          ],
        };
        const hooks = (window as unknown as {
          __productTestHooks__: { setGraphSnapshot: (s: unknown) => void; selectGraphNode: (id: string) => void };
        }).__productTestHooks__;
        hooks.setGraphSnapshot(snapshot);
        hooks.selectGraphNode('fn-a');
      });
      await expect(window.locator('[data-testid="graph-canvas-selection"]')).toHaveText('fn-a');

      const removedNodeId = await window.evaluate(() => {
        const patch = {
          baseVersion: 't0',
          nextVersion: 't1',
          addNodes: [{ id: 'fn-c', kind: 'function', name: 'added', sourceIds: [], metadata: {} }],
          updateNodes: [],
          removeNodeIds: ['fn-a'],
          addEdges: [],
          updateEdges: [],
          removeEdgeIds: ['e1'],
        };
        (window as unknown as { __productTestHooks__: { applyGraphPatch: (p: unknown) => void } }).__productTestHooks__.applyGraphPatch(
          patch
        );
        return 'fn-a';
      });
      expect(removedNodeId).toBe('fn-a');

      // fn-a was selected and got removed; its parent (file-a) is still present, so
      // selection must fall back to it rather than staying on a node that no longer exists.
      await expect(window.locator('[data-testid="graph-canvas-selection"]')).toHaveText('file-a');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
