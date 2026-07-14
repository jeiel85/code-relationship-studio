import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

function makeVb6Workspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-vb6-workspace-'));
  fs.writeFileSync(
    path.join(root, 'Module1.bas'),
    [
      'Attribute VB_Name = "Module1"',
      'Public Const MaxWidgetCount As Integer = 42',
      '',
      'Public Sub RunApp()',
      '    Call ComputeTotal',
      'End Sub',
      '',
      'Private Function ComputeTotal() As Long',
      '    ComputeTotal = 1',
      'End Function',
      '',
    ].join('\n')
  );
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

test.describe('GOAL 10: Plugin Host / VB6 baseline', () => {
  test('a VB6-only workspace shows a real, non-empty symbol graph even though the main analysis engine crashes in this sandbox', async () => {
    // Real, end-to-end verification of GOAL 10's "VB6 기본 symbol graph 표시" exit condition —
    // unlike other-language graph tests, this does NOT need the test-only snapshot-injection
    // hook: the VB6 Plugin Host doesn't touch @ladybugdb/core's broken native module (see
    // PROGRESS.md), so real indexing genuinely succeeds for the plugin's half of the graph.
    // The main @codegraphy-dev/core engine still crashes on ANY workspace in this sandbox
    // (its native-module load isn't conditional on file content) — this test also exercises
    // GraphController's "plugin-only snapshot" fallback path for real.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeVb6Workspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      // Must reach 'ready' (real graph canvas), not 'error' -- the plugin-only fallback is
      // what makes this possible despite the main engine's crash.
      await expect(window.locator('[data-testid="graph-status-error"]')).not.toBeVisible();
      await expect(window.locator('[data-testid="graph-canvas-viewport"] canvas')).toBeVisible({ timeout: 15_000 });

      // Confirm a real VB6 symbol actually reached the renderer's graph snapshot via the
      // existing quick-open surface (GOAL 8), rather than just checking "no error state".
      await window.keyboard.press('Control+p');
      await window.locator('[data-testid="search-palette-input"]').fill('MaxWidgetCount');
      await expect(window.locator('[data-testid="search-result-item"]').first()).toContainText('MaxWidgetCount');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
