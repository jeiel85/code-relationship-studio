import { describe, expect, it, vi, beforeAll } from 'vitest';

const exposeInMainWorld = vi.fn();
const invoke = vi.fn();
const on = vi.fn();
const removeListener = vi.fn();

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener },
}));

interface ExposedApi {
  ui: {
    getState: () => Promise<unknown>;
    savePanelSizes: (sizes: unknown) => Promise<void>;
    saveAccessibility: (accessibility: unknown) => Promise<void>;
    dismissOnboarding: () => Promise<void>;
  };
  workspace: {
    pickAndOpen: () => Promise<unknown>;
    open: (path: string) => Promise<unknown>;
    openSample: () => Promise<unknown>;
    listDirectory: (relativeDirPath: string) => Promise<unknown>;
    getRecents: () => Promise<unknown>;
    onFsEvent: (callback: (events: unknown) => void) => () => void;
  };
  graph: {
    indexWorkspace: (workspaceRoot: string) => Promise<unknown>;
    neighborhood: (nodeId: string, depth: number) => Promise<unknown>;
    onPatch: (callback: (patch: unknown) => void) => () => void;
    boundedPath: (fromId: string, toId: string, maxDepth: number, maxPaths: number) => Promise<unknown>;
  };
  editor: {
    readFile: (relativeFilePath: string) => Promise<unknown>;
    saveFile: (request: unknown) => Promise<unknown>;
    journalSave: (workspaceRoot: string, entry: unknown) => Promise<unknown>;
    journalClear: (workspaceRoot: string, path: string) => Promise<unknown>;
    journalList: (workspaceRoot: string) => Promise<unknown>;
  };
  search: {
    listFiles: (maxResults?: number) => Promise<unknown>;
    text: (pattern: string, options?: unknown) => Promise<unknown>;
  };
  diagnostics: {
    export: (options: unknown) => Promise<unknown>;
  };
}

let exposedApi: ExposedApi;

beforeAll(async () => {
  await import('../src/preload/index');
  exposedApi = exposeInMainWorld.mock.calls[0][1];
});

describe('preload allowlist', () => {
  it('exposes exactly one global, "product", with only ui.*, workspace.*, graph.*, editor.*, search.*, and diagnostics.* named methods', () => {
    expect(exposeInMainWorld).toHaveBeenCalledTimes(1);
    const [globalName] = exposeInMainWorld.mock.calls[0];
    expect(globalName).toBe('product');
    expect(Object.keys(exposedApi).sort()).toEqual(['diagnostics', 'editor', 'graph', 'search', 'ui', 'workspace']);
    expect(Object.keys(exposedApi.ui).sort()).toEqual(['dismissOnboarding', 'getState', 'saveAccessibility', 'savePanelSizes']);
    expect(Object.keys(exposedApi.workspace).sort()).toEqual([
      'getRecents',
      'listDirectory',
      'onFsEvent',
      'open',
      'openSample',
      'pickAndOpen',
    ]);
    expect(Object.keys(exposedApi.graph).sort()).toEqual(['boundedPath', 'indexWorkspace', 'neighborhood', 'onPatch']);
    expect(Object.keys(exposedApi.editor).sort()).toEqual(['journalClear', 'journalList', 'journalSave', 'readFile', 'saveFile']);
    expect(Object.keys(exposedApi.search).sort()).toEqual(['listFiles', 'text']);
    expect(Object.keys(exposedApi.diagnostics).sort()).toEqual(['export']);
  });

  it('getState() invokes exactly the "ui/getState" channel and nothing else', async () => {
    invoke.mockClear();
    await exposedApi.ui.getState();

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('ui/getState');
  });

  it('savePanelSizes() invokes exactly the "ui/savePanelSizes" channel with the given payload', async () => {
    invoke.mockClear();
    const sizes = { left: 10, center: 70, right: 20 };
    await exposedApi.ui.savePanelSizes(sizes);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('ui/savePanelSizes', sizes);
  });

  it('saveAccessibility() invokes exactly the "ui/saveAccessibility" channel with the given payload', async () => {
    invoke.mockClear();
    const accessibility = { theme: 'highContrast', uiScale: 1.25 };
    await exposedApi.ui.saveAccessibility(accessibility);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('ui/saveAccessibility', accessibility);
  });

  it('dismissOnboarding() invokes exactly the "ui/dismissOnboarding" channel with no payload', async () => {
    invoke.mockClear();
    await exposedApi.ui.dismissOnboarding();

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('ui/dismissOnboarding');
  });

  it('workspace methods each invoke exactly their own named channel', async () => {
    invoke.mockClear();
    await exposedApi.workspace.pickAndOpen();
    expect(invoke).toHaveBeenLastCalledWith('workspace/pickAndOpen');

    await exposedApi.workspace.open('/some/path');
    expect(invoke).toHaveBeenLastCalledWith('workspace/open', '/some/path');

    await exposedApi.workspace.openSample();
    expect(invoke).toHaveBeenLastCalledWith('workspace/openSample');

    await exposedApi.workspace.listDirectory('src');
    expect(invoke).toHaveBeenLastCalledWith('workspace/listDirectory', 'src');

    await exposedApi.workspace.getRecents();
    expect(invoke).toHaveBeenLastCalledWith('workspace/getRecents');

    expect(invoke).toHaveBeenCalledTimes(5);
  });

  it('onFsEvent subscribes/unsubscribes via ipcRenderer.on/removeListener on the "workspace/fsEvent" channel only', () => {
    on.mockClear();
    removeListener.mockClear();
    const unsubscribe = exposedApi.workspace.onFsEvent(() => {});

    expect(on).toHaveBeenCalledTimes(1);
    expect(on.mock.calls[0][0]).toBe('workspace/fsEvent');

    unsubscribe();
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(removeListener.mock.calls[0][0]).toBe('workspace/fsEvent');
  });

  it('graph methods each invoke exactly their own named channel', async () => {
    invoke.mockClear();
    await exposedApi.graph.indexWorkspace('/some/path');
    expect(invoke).toHaveBeenLastCalledWith('graph/indexWorkspace', '/some/path');

    await exposedApi.graph.neighborhood('node-1', 2);
    expect(invoke).toHaveBeenLastCalledWith('graph/neighborhood', { nodeId: 'node-1', depth: 2 });

    await exposedApi.graph.boundedPath('a', 'b', 5, 10);
    expect(invoke).toHaveBeenLastCalledWith('graph/boundedPath', { fromId: 'a', toId: 'b', maxDepth: 5, maxPaths: 10 });

    expect(invoke).toHaveBeenCalledTimes(3);
  });

  it('graph.onPatch subscribes/unsubscribes via ipcRenderer.on/removeListener on the "graph/patch" channel only', () => {
    on.mockClear();
    removeListener.mockClear();
    const unsubscribe = exposedApi.graph.onPatch(() => {});

    expect(on).toHaveBeenCalledTimes(1);
    expect(on.mock.calls[0][0]).toBe('graph/patch');

    unsubscribe();
    expect(removeListener).toHaveBeenCalledTimes(1);
    expect(removeListener.mock.calls[0][0]).toBe('graph/patch');
  });

  it('editor methods each invoke exactly their own named channel', async () => {
    invoke.mockClear();
    await exposedApi.editor.readFile('src/a.ts');
    expect(invoke).toHaveBeenLastCalledWith('editor/readFile', 'src/a.ts');

    const request = { path: 'src/a.ts', content: 'x', encoding: 'utf8', newline: 'lf', expectedDiskVersion: { size: 1, mtimeMs: 1 } };
    await exposedApi.editor.saveFile(request);
    expect(invoke).toHaveBeenLastCalledWith('editor/saveFile', request);

    const entry = { path: 'src/a.ts', content: 'x', encoding: 'utf8', newline: 'lf' };
    await exposedApi.editor.journalSave('/ws', entry);
    expect(invoke).toHaveBeenLastCalledWith('editor/journal/save', { workspaceRoot: '/ws', entry });

    await exposedApi.editor.journalClear('/ws', 'src/a.ts');
    expect(invoke).toHaveBeenLastCalledWith('editor/journal/clear', { workspaceRoot: '/ws', path: 'src/a.ts' });

    await exposedApi.editor.journalList('/ws');
    expect(invoke).toHaveBeenLastCalledWith('editor/journal/list', { workspaceRoot: '/ws' });

    expect(invoke).toHaveBeenCalledTimes(5);
  });

  it('search.listFiles invokes "search/listFiles" with the given maxResults', async () => {
    invoke.mockClear();
    invoke.mockResolvedValueOnce(['a.ts']);
    await exposedApi.search.listFiles(25);
    expect(invoke).toHaveBeenLastCalledWith('search/listFiles', { maxResults: 25 });
  });

  it('search.text invokes "search/text" and normalizes the main process\'s union return into {matches, timedOut}', async () => {
    invoke.mockClear();
    invoke.mockResolvedValueOnce([{ path: 'a.ts', line: 0, column: 0, endColumn: 3, lineText: 'foo', matchText: 'foo' }]);
    const normal = await exposedApi.search.text('foo', { caseSensitive: true });
    expect(invoke).toHaveBeenLastCalledWith('search/text', { pattern: 'foo', caseSensitive: true });
    expect(normal).toEqual({
      matches: [{ path: 'a.ts', line: 0, column: 0, endColumn: 3, lineText: 'foo', matchText: 'foo' }],
      timedOut: false,
    });

    invoke.mockResolvedValueOnce({ timedOut: true });
    const timedOut = await exposedApi.search.text('foo');
    expect(timedOut).toEqual({ matches: [], timedOut: true });
  });

  it('diagnostics.export() invokes exactly the "diagnostics/export" channel with the given options', async () => {
    invoke.mockClear();
    const options = { redactPaths: true };
    await exposedApi.diagnostics.export(options);

    expect(invoke).toHaveBeenCalledTimes(1);
    expect(invoke).toHaveBeenCalledWith('diagnostics/export', options);
  });
});
