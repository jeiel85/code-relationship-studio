import { test, expect, _electron as electron, type ElectronApplication } from '@playwright/test';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const mainPath = path.join(__dirname, '../dist/main/index.js');

function makeUserDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'crs-e2e-userdata-'));
}

async function launchApp(userDataDir: string): Promise<ElectronApplication> {
  return electron.launch({ args: [mainPath, `--user-data-dir=${userDataDir}`] });
}

test('renders the 3-panel shell with no Node API exposed to the renderer', async () => {
  const userDataDir = makeUserDataDir();
  const app = await launchApp(userDataDir);
  try {
    const window = await app.firstWindow();
    await window.waitForSelector('[data-testid="file-explorer"]');

    await expect(window.locator('[data-testid="file-explorer"]')).toBeVisible();
    await expect(window.locator('[data-testid="graph-canvas"]')).toBeVisible();
    await expect(window.locator('[data-testid="code-editor"]')).toBeVisible();

    const hasNodeApi = await window.evaluate(
      () => typeof (window as unknown as { require?: unknown }).require !== 'undefined' ||
        typeof (window as unknown as { process?: unknown }).process !== 'undefined'
    );
    expect(hasNodeApi).toBe(false);

    const hasProductApi = await window.evaluate(() => typeof window.product?.ui?.getState === 'function');
    expect(hasProductApi).toBe(true);
  } finally {
    await app.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('panel resize persists across app restarts', async () => {
  const userDataDir = makeUserDataDir();
  const app1 = await launchApp(userDataDir);
  let savedPanelSizes: unknown;
  try {
    const window1 = await app1.firstWindow();
    await window1.waitForSelector('[data-testid="resize-handle-1"]');

    const handle = window1.locator('[data-testid="resize-handle-1"]');
    const box = await handle.boundingBox();
    if (!box) throw new Error('resize handle not found');

    await window1.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await window1.mouse.down();
    await window1.mouse.move(box.x + 150, box.y + box.height / 2, { steps: 10 });
    await window1.mouse.up();

    // the layout-persistence hook debounces the IPC save by 300ms
    await window1.waitForTimeout(600);
    const state = await window1.evaluate(() => window.product.ui.getState());
    savedPanelSizes = state.panelSizes;
  } finally {
    await app1.close();
  }

  const app2 = await launchApp(userDataDir);
  try {
    const window2 = await app2.firstWindow();
    await window2.waitForSelector('[data-testid="panel-left"]');
    const reloaded = await window2.evaluate(() => window.product.ui.getState());

    expect(reloaded.panelSizes).toEqual(savedPanelSizes);
    expect((reloaded.panelSizes as { left: number }).left).toBeGreaterThan(20);
  } finally {
    await app2.close();
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
