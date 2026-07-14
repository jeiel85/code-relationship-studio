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
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export function add(a: number, b: number): number {\n  return a + b;\n}\n');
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

test.describe('code editor', () => {
  test('opening a file from the tree shows its content as a preview tab', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').click();

      const tab = window.locator('[data-testid="editor-tab-src\\/index\\.ts"]');
      await expect(tab).toBeVisible();
      await expect(tab).toHaveAttribute('data-active', 'true');
      // preview tabs render in italic (06_desktop_ui_ux.md §2: single click = preview)
      await expect(tab).toHaveCSS('font-style', 'italic');

      await expect(window.locator('[data-testid="monaco-editor-host"] textarea')).toBeVisible();
      await expect(window.locator('.view-lines')).toContainText('export function add');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('double-clicking pins the tab, and editing shows a dirty indicator', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').dblclick();

      const tab = window.locator('[data-testid="editor-tab-src\\/index\\.ts"]');
      await expect(tab).toHaveCSS('font-style', 'normal');
      await expect(window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toHaveCount(0);

      // Monaco's hidden input textarea sits under its own rendered text/cursor layers, which
      // intercept a direct Playwright click on the <textarea> itself — click the visible
      // content area instead, exactly like a real user would, which focuses it internally.
      await window.locator('[data-testid="monaco-editor-host"] .view-lines').click();
      await window.keyboard.type('// edited\n');

      await expect(window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('clicking a graph symbol reveals the exact 0-based line/column converted to Monaco 1-based position', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      // Inject a synthetic snapshot with a symbol whose location we know precisely, then
      // simulate the graph selection via the test hook (see testHooks.ts — a real canvas
      // pixel click can't be reliably targeted by Playwright).
      await window.evaluate((filePath) => {
        const snapshot = {
          schemaVersion: 1,
          workspaceId: 'ws-e2e',
          generatedAt: new Date(0).toISOString(),
          engine: { id: 'test', version: '0.0.0' },
          nodes: [
            { id: 'file-a', kind: 'file', name: 'index.ts', qualifiedName: filePath, sourceIds: [], metadata: {} },
            {
              id: 'fn-add',
              kind: 'function',
              name: 'add',
              sourceIds: [],
              metadata: {},
              location: { path: filePath, start: { line: 1, column: 2 }, end: { line: 2, column: 1 } },
            },
          ],
          edges: [],
        };
        (window as unknown as { __productTestHooks__: { setGraphSnapshot: (s: unknown) => void; selectGraphNode: (id: string) => void } }).__productTestHooks__.setGraphSnapshot(
          snapshot
        );
        (window as unknown as { __productTestHooks__: { selectGraphNode: (id: string) => void } }).__productTestHooks__.selectGraphNode(
          'fn-add'
        );
      }, 'src/index.ts');

      await expect(window.locator('[data-testid="editor-tab-src\\/index\\.ts"]')).toBeVisible();
      await expect(window.locator('[data-testid="code-editor-selection"]')).toHaveText('fn-add');

      // canonical location is 0-based {line:1, column:2} -> Monaco is 1-based, so {2, 3}.
      await expect
        .poll(async () =>
          window.evaluate(
            () =>
              (window as unknown as { __productTestHooks__: { getEditorPosition: () => unknown } }).__productTestHooks__.getEditorPosition()
          )
        )
        .toEqual({ lineNumber: 2, column: 3 });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('preserves CRLF and UTF-8 BOM exactly on save', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const bomCrlfPath = path.join(workspaceRoot, 'src', 'legacy.ts');
    const originalBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('export const legacy = 1;\r\nexport const other = 2;\r\n'),
    ]);
    fs.writeFileSync(bomCrlfPath, originalBytes);

    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/legacy\\.ts"]').dblclick();
      await expect(window.locator('[data-testid="monaco-editor-host"] textarea')).toBeVisible();

      await window.evaluate(() => window.product.editor.readFile('src/legacy.ts'));
      await window.keyboard.press('Control+s');
      await expect(window.locator('[data-testid="editor-tab-dirty-src\\/legacy\\.ts"]')).toHaveCount(0);

      const savedBytes = fs.readFileSync(bomCrlfPath);
      expect(savedBytes.equals(originalBytes)).toBe(true);
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('shows a conflict dialog instead of overwriting when the file changed on disk', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').dblclick();
      await window.locator('[data-testid="monaco-editor-host"] .view-lines').click();
      await window.keyboard.type('// my edit\n');
      await expect(window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toBeVisible();

      // simulate an external change landing after the file was read into the editor
      fs.writeFileSync(path.join(workspaceRoot, 'src', 'index.ts'), 'externally changed content\n');

      await window.keyboard.press('Control+s');

      await expect(window.locator('[data-testid="conflict-dialog"]')).toBeVisible();
      expect(fs.readFileSync(path.join(workspaceRoot, 'src', 'index.ts'), 'utf8')).toBe('externally changed content\n');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('GOAL 9: shows the active file\'s language certification status with both a color and a text label', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    fs.writeFileSync(path.join(workspaceRoot, 'src', 'script.py'), 'def a():\n    return 1\n');
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      // src/index.ts -> TypeScript, certified this session (see LANGUAGE_CERTIFICATION_REPORT.md).
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').click();
      const badge = window.locator('[data-testid="language-certification-badge"]');
      await expect(badge).toHaveAttribute('data-status', 'certified');
      await expect(badge).toContainText('인증됨');

      // src/script.py -> Python, crashes real indexing (documented upstream bug) -> experimental.
      await window.locator('[data-testid="file-tree-row-src\\/script\\.py"]').click();
      await expect(badge).toHaveAttribute('data-status', 'experimental');
      await expect(badge).toContainText('실험적');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
