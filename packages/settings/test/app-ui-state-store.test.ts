import { describe, expect, it, afterEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AppUiStateStore, DEFAULT_APP_UI_STATE } from '../src/index';

const dirs: string[] = [];
function tmpFile(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-ui-state-'));
  dirs.push(dir);
  return path.join(dir, 'ui-state.json');
}

afterEach(() => {
  while (dirs.length > 0) {
    const dir = dirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('AppUiStateStore', () => {
  it('returns defaults when no file exists yet', () => {
    const store = new AppUiStateStore(tmpFile());
    expect(store.load()).toEqual(DEFAULT_APP_UI_STATE);
  });

  it('round-trips saved panel sizes', () => {
    const filePath = tmpFile();
    const store = new AppUiStateStore(filePath);
    store.save({ schemaVersion: 1, panelSizes: { left: 15, center: 60, right: 25 } });

    const reloaded = new AppUiStateStore(filePath).load();
    expect(reloaded.panelSizes).toEqual({ left: 15, center: 60, right: 25 });
  });

  it('round-trips saved accessibility preferences (GOAL 11)', () => {
    const filePath = tmpFile();
    const store = new AppUiStateStore(filePath);
    store.save({ schemaVersion: 1, accessibility: { theme: 'highContrast', uiScale: 1.25 } });

    const reloaded = new AppUiStateStore(filePath).load();
    expect(reloaded.accessibility).toEqual({ theme: 'highContrast', uiScale: 1.25 });
  });

  it('round-trips the onboarding-dismissed flag (GOAL 12)', () => {
    const filePath = tmpFile();
    const store = new AppUiStateStore(filePath);
    store.save({ schemaVersion: 1, onboardingDismissed: true });

    const reloaded = new AppUiStateStore(filePath).load();
    expect(reloaded.onboardingDismissed).toBe(true);
  });

  it('falls back to defaults (not a throw) on corrupt file content', () => {
    const filePath = tmpFile();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, '{not json', 'utf8');

    const store = new AppUiStateStore(filePath);
    expect(store.load()).toEqual(DEFAULT_APP_UI_STATE);
  });

  it('falls back to defaults (not a throw) on schema-invalid content', () => {
    const filePath = tmpFile();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify({ schemaVersion: 999 }), 'utf8');

    const store = new AppUiStateStore(filePath);
    expect(store.load()).toEqual(DEFAULT_APP_UI_STATE);
  });

  it('addRecentWorkspace pushes to the front and de-duplicates', () => {
    const store = new AppUiStateStore(tmpFile());
    store.addRecentWorkspace('/a');
    store.addRecentWorkspace('/b');
    store.addRecentWorkspace('/a');

    expect(store.load().recentWorkspaces).toEqual(['/a', '/b']);
  });

  it('addRecentWorkspace caps the list at 10 entries', () => {
    const store = new AppUiStateStore(tmpFile());
    for (let i = 0; i < 15; i++) store.addRecentWorkspace(`/ws-${i}`);

    const recents = store.load().recentWorkspaces;
    expect(recents).toHaveLength(10);
    expect(recents?.[0]).toBe('/ws-14');
  });
});
