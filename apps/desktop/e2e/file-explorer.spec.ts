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
  fs.writeFileSync(path.join(root, '.gitignore'), 'dist/\n');
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export const x = 1;\n');
  fs.mkdirSync(path.join(root, 'dist'));
  fs.writeFileSync(path.join(root, 'dist', 'index.js'), '');
  return root;
}

async function launchApp(userDataDir: string): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({ args: [mainPath, `--user-data-dir=${userDataDir}`] });
  const window = await app.firstWindow();
  await window.waitForSelector('[data-testid="file-explorer"], [data-testid="open-folder-button"]');
  return { app, window };
}

/** Stubs the native folder-picker dialog to immediately "select" `workspacePath`, then
 * drives the real "Open Folder" button — exercising the actual click → IPC →
 * dialog → openPath → renderer-state pipeline instead of bypassing it. */
async function openWorkspaceViaDialog(app: ElectronApplication, window: Page, workspacePath: string): Promise<void> {
  await app.evaluate(({ dialog }, stubPath) => {
    dialog.showOpenDialog = (() =>
      Promise.resolve({ canceled: false, filePaths: [stubPath] })) as typeof dialog.showOpenDialog;
  }, workspacePath);

  await window.locator('[data-testid="open-folder-button"]').click();
  await window.waitForSelector('[data-testid="file-tree"]');
}

test.describe('file explorer', () => {
  test('opens a workspace, lazily expands a folder, and shows gitignored entries muted', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      // root level: 'src' and 'dist' directories, plus .gitignore — src's own children
      // must not appear yet (lazy — never eagerly recursed).
      await expect(window.locator('[data-testid="file-tree-row-src"]')).toBeVisible();
      await expect(window.locator('[data-testid="file-tree-row-dist"]')).toBeVisible();
      await expect(window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]')).toHaveCount(0);

      const distRow = window.locator('[data-testid="file-tree-row-dist"]');
      await expect(distRow).toHaveAttribute('data-git-ignored', 'true');
      await expect(window.locator('[data-testid="file-tree-row-src"]')).toHaveAttribute('data-git-ignored', 'false');

      await window.locator('[data-testid="file-tree-row-src"]').click();
      await expect(window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('selecting a file propagates through the shared NavigationSelection store to other panels', async () => {
    // The graph canvas panel is checked separately in e2e/graph-canvas.spec.ts: opening a
    // workspace here also kicks off real `@codegraphy-dev/core` indexing in a utility
    // process, which does not succeed in every build environment (see PROGRESS.md), so the
    // canvas may be in an 'indexing'/'error' state rather than 'ready'. The code editor
    // panel's selection does not depend on indexing at all, so it's the reliable check here.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').click();

      await expect(window.locator('[data-testid="code-editor-selection"]')).toHaveText('src/index.ts');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('rejects listing a directory outside the workspace root', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      const errorMessage = await window.evaluate(async () => {
        try {
          await window.product.workspace.listDirectory('../../outside');
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      });

      expect(errorMessage).not.toBeNull();
      expect(errorMessage).toContain('escapes workspace root');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('rejects a malformed (non-string) IPC payload instead of forwarding it to fs APIs', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      const errorMessage = await window.evaluate(async () => {
        try {
          // @ts-expect-error deliberately violating the IPC contract's declared string type
          await window.product.workspace.listDirectory(42);
          return null;
        } catch (error) {
          return error instanceof Error ? error.message : String(error);
        }
      });

      expect(errorMessage).toContain('Invalid IPC payload');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('external file creation is reflected in the tree without a manual refresh', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await expect(window.locator('[data-testid="file-tree-row-newly-added\\.ts"]')).toHaveCount(0);

      fs.writeFileSync(path.join(workspaceRoot, 'newly-added.ts'), '');

      await expect(window.locator('[data-testid="file-tree-row-newly-added\\.ts"]')).toBeVisible({ timeout: 5_000 });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
