import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

function makeSyntheticWorkspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-a11y-workspace-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export function add(a: number, b: number): number {\n  return a + b;\n}\n');
  return root;
}

function makeWorkspaceWithWorkingGraph(): string {
  // A plain-TS-only workspace never shows a 'ready' graph in this sandbox (the main
  // @codegraphy-dev/core engine's native module fails to load regardless of file content --
  // see PROGRESS.md GOAL 10 notes). Every other spec that needs a real, non-error graph
  // (no-network.spec.ts, plugin-host-vb6.spec.ts) includes a VB6 file so the plugin-only
  // snapshot path succeeds instead; this test needs the same to check something real.
  const root = makeSyntheticWorkspace();
  fs.writeFileSync(path.join(root, 'Module1.bas'), 'Attribute VB_Name = "Module1"\nPublic Sub Run()\nEnd Sub\n');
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

test.describe('GOAL 11 accessibility', () => {
  test('high-contrast theme toggle actually repaints the app background/text and persists the choice', async () => {
    // 01_product_requirements.md §접근성 "고대비 테마 지원" -- verify the toggle has a real,
    // app-wide visual effect (not just a state flag), via the CSS custom properties applied to
    // document.documentElement, and that it survives a restart the same way panel sizes do.
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      const toggle = window.locator('[data-testid="accessibility-theme-toggle"]');
      await expect(toggle).toHaveAttribute('aria-pressed', 'false');

      const bgBefore = await window.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--crs-bg').trim());
      expect(bgBefore).not.toBe('#000000');

      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
      const bgAfter = await window.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--crs-bg').trim());
      expect(bgAfter).toBe('#000000');

      // give the debounced ui/saveAccessibility IPC call time to land
      await window.waitForTimeout(500);
      await app.close();

      const relaunched = await launchApp(userDataDir);
      try {
        await expect(relaunched.window.locator('[data-testid="accessibility-theme-toggle"]')).toHaveAttribute('aria-pressed', 'true');
      } finally {
        await relaunched.app.close();
      }
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('font-size controls change rendered text size independently of the graph canvas', async () => {
    // 01_product_requirements.md §접근성 "줌과 글꼴 크기 독립 조절" -- the graph's own zoom is
    // driven only by mouse wheel on the canvas (untouched here); this checks the OTHER half:
    // a UI-wide font-size control that is real (computed style changes), not cosmetic.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      const appRoot = window.locator('[data-testid="file-explorer"]');
      const sizeBefore = await appRoot.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

      await window.locator('[data-testid="accessibility-font-increase"]').click();
      await window.locator('[data-testid="accessibility-font-increase"]').click();
      const sizeAfter = await appRoot.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

      expect(sizeAfter).toBeGreaterThan(sizeBefore);
      await expect(window.locator('[data-testid="accessibility-font-reset"]')).toHaveText('120%');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('a file can be opened with the keyboard alone, via Tab + Enter on a file-tree row', async () => {
    // 01_product_requirements.md §접근성 "키보드로 모든 주요 기능 접근" -- file-tree rows were
    // plain unfocusable <div onClick> before this GOAL; this drives one with .focus() + Enter
    // only, no click, to prove the row is a real keyboard-operable control now.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeSyntheticWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);

      // Expand the "src" directory with the keyboard too (ArrowRight), not a click.
      const dirRow = window.locator('[data-testid="file-tree-row-src"]');
      await dirRow.focus();
      await window.keyboard.press('ArrowRight');

      const fileRow = window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]');
      await expect(fileRow).toHaveAttribute('tabindex', '0');
      await fileRow.focus();
      await window.keyboard.press('Enter');

      await expect(window.locator('[data-testid="editor-tab-src\\/index\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });

  test('graph canvas still renders after switching node drawing to custom shapes', async () => {
    // Regression check for the nodeCanvasObjectMode 'after' -> 'replace' switch (GOAL 11
    // "노드 종류는 아이콘, 모양, 텍스트를 함께 사용" -- custom per-kind marker shapes).
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeWorkspaceWithWorkingGraph();
    const { app, window } = await launchApp(userDataDir);
    try {
      await openWorkspaceViaDialog(app, window, workspaceRoot);
      await expect(window.locator('[data-testid="graph-canvas-viewport"] canvas')).toBeVisible({ timeout: 15_000 });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
