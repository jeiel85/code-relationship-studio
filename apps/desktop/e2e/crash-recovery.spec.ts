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

test.describe('GOAL 11: crash-recovery journal', () => {
  test('unsaved edits survive an unclean app close and can be restored on the next launch', async () => {
    // Real, end-to-end verification (no test-only hooks): edits the real Monaco buffer, waits
    // for the real debounced IPC write to the real on-disk journal, closes the app without
    // saving (simulating a crash — nothing today flushes/clears the journal on quit), then
    // relaunches with the SAME --user-data-dir so the journal file is still there, and checks
    // the recovery banner surfaces the real unsaved content.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();

    const first = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(first.app, first.window, workspaceRoot);
      await first.window.locator('[data-testid="file-tree-row-src"]').click();
      await first.window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').dblclick();
      await first.window.locator('[data-testid="monaco-editor-host"] .view-lines').click();
      await first.window.keyboard.press('Control+End');
      await first.window.keyboard.type('export const unsaved = 2;\n');
      await expect(first.window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toBeVisible();

      // Journal writes are debounced (JOURNAL_SAVE_DEBOUNCE_MS = 2000ms in CodeEditor.tsx).
      await first.window.waitForTimeout(2500);
    } finally {
      await first.app.close();
    }

    const second = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(second.app, second.window, workspaceRoot);

      const banner = second.window.locator('[data-testid="crash-recovery-banner"]');
      await expect(banner).toBeVisible();
      await expect(banner).toContainText('src/index.ts');

      await second.window.locator('[data-testid="crash-recovery-restore-src\\/index\\.ts"]').click();

      await expect(second.window.locator('[data-testid="editor-tab-src\\/index\\.ts"]')).toBeVisible();
      await expect(second.window.locator('.view-lines')).toContainText('unsaved');
      // Restoring re-applies content that differs from what's on disk -> the tab is dirty
      // again until the user actually saves it (the recovery itself never silently overwrites
      // the real file).
      await expect(second.window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toBeVisible();
    } finally {
      await second.app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('a normal save clears the journal entry, so no recovery banner appears on next launch', async () => {
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();

    const first = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(first.app, first.window, workspaceRoot);
      await first.window.locator('[data-testid="file-tree-row-src"]').click();
      await first.window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').dblclick();
      await first.window.locator('[data-testid="monaco-editor-host"] .view-lines').click();
      await first.window.keyboard.type('// edited\n');
      await first.window.waitForTimeout(2500); // let the journal write happen
      await first.window.keyboard.press('Control+s');
      await expect(first.window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toHaveCount(0);
    } finally {
      await first.app.close();
    }

    const second = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(second.app, second.window, workspaceRoot);
      await second.window.waitForTimeout(500);
      await expect(second.window.locator('[data-testid="crash-recovery-banner"]')).not.toBeVisible();
    } finally {
      await second.app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
