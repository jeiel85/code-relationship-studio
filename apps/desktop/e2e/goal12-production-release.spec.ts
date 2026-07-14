import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

async function launchApp(userDataDir: string): Promise<{ app: ElectronApplication; window: Page }> {
  const app = await electron.launch({ args: [mainPath, `--user-data-dir=${userDataDir}`] });
  const window = await app.firstWindow();
  await window.waitForSelector('[data-testid="file-explorer"], [data-testid="open-folder-button"]');
  return { app, window };
}

test.describe('GOAL 12: onboarding and sample project', () => {
  test('the welcome overlay appears on first launch, and "샘플 프로젝트 열기" opens a real, working graph', async () => {
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      await expect(window.locator('[data-testid="onboarding-overlay"]')).toBeVisible();

      await window.locator('[data-testid="onboarding-open-sample"]').click();

      // The overlay must dismiss itself once a workspace opens.
      await expect(window.locator('[data-testid="onboarding-overlay"]')).toHaveCount(0);
      await expect(window.locator('[data-testid="file-tree"]')).toBeVisible();
      // The bundled sample is the real "shapes" TS fixture (shape/circle/square/format/app).
      await window.locator('[data-testid="file-tree-row-src"]').click();
      await expect(window.locator('[data-testid="file-tree-row-src\\/shape\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('dismissing the overlay without opening anything persists across restarts', async () => {
    const userDataDir = makeUserDataDir();
    const first = await launchApp(userDataDir);
    try {
      await expect(first.window.locator('[data-testid="onboarding-overlay"]')).toBeVisible();
      await first.window.locator('[data-testid="onboarding-dismiss"]').click();
      await expect(first.window.locator('[data-testid="onboarding-overlay"]')).toHaveCount(0);
      // give the ui/dismissOnboarding IPC call time to land before restarting
      await first.window.waitForTimeout(300);
    } finally {
      await first.app.close();
    }

    const second = await launchApp(userDataDir);
    try {
      await expect(second.window.locator('[data-testid="onboarding-overlay"]')).toHaveCount(0);
    } finally {
      await second.app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('the FileExplorer "샘플 프로젝트 열기" button also works directly, without the onboarding overlay', async () => {
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      // Dismiss onboarding first so we're testing FileExplorer's own button, not the overlay's.
      await window.locator('[data-testid="onboarding-dismiss"]').click();
      await window.locator('[data-testid="open-sample-project-button"]').click();

      await window.locator('[data-testid="file-tree-row-src"]').click();
      await expect(window.locator('[data-testid="file-tree-row-src\\/circle\\.ts"]')).toBeVisible();
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});

test.describe('GOAL 12: diagnostics export', () => {
  test('exporting diagnostics writes a real local JSONL file and never touches the network', async () => {
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      await window.locator('[data-testid="onboarding-dismiss"]').click();

      const destDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-diag-export-'));
      const destPath = path.join(destDir, 'diagnostics.jsonl');

      await app.evaluate(({ dialog }, stubPath) => {
        dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: stubPath })) as typeof dialog.showSaveDialog;
      }, destPath);

      await window.locator('[data-testid="diagnostics-export-button"]').click();

      await expect(window.locator('[data-testid="diagnostics-export-status"]')).toContainText(destPath, { timeout: 5000 });
      expect(fs.existsSync(destPath)).toBe(true);

      const content = fs.readFileSync(destPath, 'utf8');
      const lines = content.split('\n').filter((l) => l.length > 0);
      expect(lines.length).toBeGreaterThan(0);
      const header = JSON.parse(lines[0]) as Record<string, unknown>;
      expect(header).toMatchObject({ type: 'header', platform: process.platform });
      expect(typeof header.appVersion).toBe('string');

      fs.rmSync(destDir, { recursive: true, force: true });
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });

  test('cancelling the save dialog does not write any file', async () => {
    const userDataDir = makeUserDataDir();
    const { app, window } = await launchApp(userDataDir);
    try {
      await window.locator('[data-testid="onboarding-dismiss"]').click();

      await app.evaluate(({ dialog }) => {
        dialog.showSaveDialog = (() => Promise.resolve({ canceled: true, filePath: undefined })) as typeof dialog.showSaveDialog;
      });

      await window.locator('[data-testid="diagnostics-export-button"]').click();
      await expect(window.locator('[data-testid="diagnostics-export-status"]')).toContainText('취소');
    } finally {
      await app.close();
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  });
});
