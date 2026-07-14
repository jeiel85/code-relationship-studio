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
  fs.writeFileSync(
    path.join(root, 'src', 'index.ts'),
    'export function add(a: number, b: number): number {\n  return a + b;\n}\n'
  );
  fs.writeFileSync(path.join(root, 'src', 'util.ts'), 'export function helper(): void {}\n');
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

test.describe('search palette', () => {
  // These hit the real ripgrep binary against real files on disk — unlike graph indexing,
  // search does not depend on the native @ladybugdb/core module, so this is genuine
  // end-to-end coverage in every environment (see PROGRESS.md for the indexing caveat).

  test('quick open (Ctrl+P) finds a real file by fuzzy name and jumps to it', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await window.keyboard.press('Control+p');
      await expect(window.locator('[data-testid="search-palette"]')).toBeVisible();

      await window.locator('[data-testid="search-palette-input"]').fill('util');
      const result = window.locator('[data-testid="search-result-item"]').first();
      await expect(result).toContainText('util.ts');
      await result.click();

      await expect(window.locator('[data-testid="search-palette"]')).not.toBeVisible();
      await expect(window.locator('[data-testid="editor-tab-src\\/util\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('text search (Ctrl+Shift+F) finds a real match and jumps to its exact position', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await window.keyboard.press('Control+Shift+F');
      await expect(window.locator('[data-testid="search-palette"]')).toBeVisible();

      await window.locator('[data-testid="search-palette-input"]').fill('helper');
      const result = window.locator('[data-testid="search-result-item"]').first();
      await expect(result).toContainText('util.ts');
      await result.click();

      await expect(window.locator('[data-testid="editor-tab-src\\/util\\.ts"]')).toBeVisible();
      // "export function helper(): void {}" -> 'helper' starts at 0-based column 16
      // (RipgrepSearch's own convention, see packages/search/test) -> Monaco is 1-based: 17.
      await expect
        .poll(async () =>
          window.evaluate(
            () =>
              (window as unknown as { __productTestHooks__: { getEditorPosition: () => unknown } }).__productTestHooks__.getEditorPosition()
          )
        )
        .toEqual({ lineNumber: 1, column: 17 });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});

test.describe('relation inspector', () => {
  async function injectSnapshotWithEdge(
    window: Page,
    filePath: string,
    status: 'ambiguous' | 'unresolved' | 'exact'
  ): Promise<void> {
    await window.evaluate(
      ({ filePath, status }) => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: new Date(0).toISOString(),
          engine: { id: 'test', version: '0.0.0' },
          nodes: [
            { id: 'caller', kind: 'function', name: 'add', sourceIds: [], metadata: {} },
            { id: 'callee', kind: 'function', name: 'helper', sourceIds: [], metadata: {} },
          ],
          edges: [
            {
              id: 'edge-1',
              kind: 'calls',
              sourceId: 'caller',
              targetId: 'callee',
              direction: 'directed',
              confidence: { status, reasonCode: 'TEST_REASON' },
              evidence: [
                {
                  id: 'ev-1',
                  analyzerId: 'test-analyzer',
                  source: { path: filePath, start: { line: 0, column: 4 }, end: { line: 0, column: 8 } },
                },
              ],
              metadata: {},
            },
          ],
        };
        (window as unknown as { __productTestHooks__: { setGraphSnapshot: (s: unknown) => void } }).__productTestHooks__.setGraphSnapshot(
          snapshot
        );
        (window as unknown as { __productTestHooks__: { selectEdge: (id: string | null) => void } }).__productTestHooks__.selectEdge(
          'edge-1'
        );
      },
      { filePath, status }
    );
  }

  test('shows ambiguous/unresolved status with a distinct text label, not color alone', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await injectSnapshotWithEdge(window, 'src/index.ts', 'ambiguous');
      const statusEl = window.locator('[data-testid="relation-confidence-status"]');
      await expect(statusEl).toHaveAttribute('data-status', 'ambiguous');
      await expect(statusEl).toContainText('모호');

      await injectSnapshotWithEdge(window, 'src/index.ts', 'unresolved');
      await expect(statusEl).toHaveAttribute('data-status', 'unresolved');
      await expect(statusEl).toContainText('미해결');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('clicking evidence navigates the editor to the exact source range', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      await injectSnapshotWithEdge(window, 'src/index.ts', 'exact');
      await window.locator('[data-testid="evidence-source-ev-1"]').click();

      await expect(window.locator('[data-testid="editor-tab-src\\/index\\.ts"]')).toBeVisible();
      // evidence source is {line:0, column:4} (0-based) -> Monaco is 1-based: {1, 5}.
      await expect
        .poll(async () =>
          window.evaluate(
            () =>
              (window as unknown as { __productTestHooks__: { getEditorPosition: () => unknown } }).__productTestHooks__.getEditorPosition()
          )
        )
        .toEqual({ lineNumber: 1, column: 5 });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});

test.describe('graph canvas modes', () => {
  // The underlying data (graph/neighborhood direction+limit, graph/boundedPath) is served by
  // GraphController from the real CanonicalGraphIndex, which only exists after real indexing
  // succeeds — blocked in this sandbox by the @ladybugdb/core native ABI mismatch documented
  // in PROGRESS.md and exercised by graph-canvas.spec.ts's crash-isolation test. These tests
  // only verify the mode-switching UI itself renders and responds; the truncation/path-finding
  // logic is unit-tested directly (apps/desktop/test/graph-controller.test.ts,
  // packages/graph-query/test/canonical-graph-index.test.ts).

  test('switching to impact mode shows direction and node-limit controls', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.evaluate(() => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: new Date(0).toISOString(),
          engine: { id: 'test', version: '0.0.0' },
          nodes: [{ id: 'a', kind: 'function', name: 'a', sourceIds: [], metadata: {} }],
          edges: [],
        };
        (window as unknown as { __productTestHooks__: { setGraphSnapshot: (s: unknown) => void } }).__productTestHooks__.setGraphSnapshot(
          snapshot
        );
      });

      await expect(window.locator('[data-testid="graph-direction-select"]')).toBeVisible();
      await expect(window.locator('[data-testid="graph-limit-input"]')).toBeVisible();

      await window.locator('[data-testid="graph-mode-select"]').selectOption('path');
      await expect(window.locator('[data-testid="graph-path-from-select"]')).toBeVisible();
      await expect(window.locator('[data-testid="graph-path-to-select"]')).toBeVisible();
      await expect(window.locator('[data-testid="graph-max-depth-input"]')).toBeVisible();
      await expect(window.locator('[data-testid="graph-max-paths-input"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
