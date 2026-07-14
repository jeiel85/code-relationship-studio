import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

function makeWorkspace(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-no-network-workspace-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'index.ts'), 'export function add(a: number, b: number): number {\n  return a + b;\n}\n');
  // A real VB6 file so real indexing genuinely succeeds end-to-end in this sandbox (see
  // PROGRESS.md GOAL 10 notes on the native-module ABI blocker for the main engine).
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

test.describe('GOAL 11: no network requests during normal use', () => {
  test('opening a workspace, indexing, browsing, searching, editing, and saving make zero http(s) requests', async () => {
    // 09_security_privacy_and_licensing.md §1 "네트워크 전송 없음" / 13_acceptance_criteria.md
    // G "기본 실행에서 네트워크 요청이 없다" — verified DYNAMICALLY here (not just by the static
    // eslint rule) by hooking Electron's session.webRequest at the Chromium level, which
    // observes every request from any BrowserWindow/renderer regardless of what triggered it,
    // then driving a full real feature flow and asserting nothing outbound was ever attempted.
    const userDataDir = makeUserDataDir();
    const workspaceRoot = makeWorkspace();
    const { app, window } = await launchApp(userDataDir);
    try {
      await app.evaluate(({ session }) => {
        const requestUrls: string[] = [];
        (globalThis as unknown as { __capturedRequestUrls: string[] }).__capturedRequestUrls = requestUrls;
        session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
          requestUrls.push(details.url);
          callback({});
        });
      });

      await openWorkspaceViaDialog(app, window, workspaceRoot);
      // Real indexing (VB6 plugin succeeds even though the main engine crashes in this
      // sandbox — see GOAL 10) and real file-tree browsing.
      await expect(window.locator('[data-testid="graph-canvas-viewport"] canvas')).toBeVisible({ timeout: 15_000 });
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await window.locator('[data-testid="file-tree-row-src\\/index\\.ts"]').click();

      // Real quick-open search (backed by the real bundled ripgrep binary).
      await window.keyboard.press('Control+p');
      await window.locator('[data-testid="search-palette-input"]').fill('index');
      await expect(window.locator('[data-testid="search-result-item"]').first()).toBeVisible();
      await window.keyboard.press('Escape');

      // Real edit + save.
      await window.locator('[data-testid="monaco-editor-host"] .view-lines').click();
      await window.keyboard.type('// edited\n');
      await window.keyboard.press('Control+s');
      await expect(window.locator('[data-testid="editor-tab-dirty-src\\/index\\.ts"]')).toHaveCount(0);

      const requestUrls = await app.evaluate(() => (globalThis as unknown as { __capturedRequestUrls: string[] }).__capturedRequestUrls);
      const networkRequests = requestUrls.filter((url) => url.startsWith('http://') || url.startsWith('https://'));

      expect(networkRequests, `unexpected outbound network requests: ${JSON.stringify(networkRequests)}`).toEqual([]);
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(workspaceRoot, { recursive: true, force: true });
    }
  });
});
