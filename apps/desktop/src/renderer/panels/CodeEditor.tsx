import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as monaco from 'monaco-editor';
import { inferLanguageFromPath, getLanguageCertificationStatus, type LanguageCertificationStatus } from '@product/workspace-model';
import { installMonacoEnvironment } from './monacoSetup';
import { useEditorTabs, isTabDirty, type EditorTab } from '../state/editorTabs';
import { useNavigationSelection } from '../state/navigationSelection';
import { useGraphStore } from '../state/graphStore';
import { useWorkspaceTree } from '../state/workspaceTree';
import { setActiveEditor } from '../state/activeEditorHandle';
import { useAccessibilityPrefs } from '../state/accessibilityStore';

installMonacoEnvironment();

// GOAL 9 (05_indexing_and_language_analysis.md §5, 13_acceptance_criteria.md §F "제품 UI에
// certified/experimental 언어 상태가 표시된다"): both a color AND a text label, per
// 04_graph_domain_model.md §4's "색상만으로 상태를 구분하지 않는다" rule already used for
// RelationInspector's confidence status.
const CERTIFICATION_LABEL: Record<LanguageCertificationStatus, string> = {
  certified: '인증됨(certified)',
  experimental: '실험적(experimental)',
};
const CERTIFICATION_COLOR: Record<LanguageCertificationStatus, string> = {
  certified: '#34d399',
  experimental: '#f59e0b',
};

// GOAL 11 crash recovery (03_system_architecture.md §6): how long to wait after the last
// keystroke before persisting the buffer to the on-disk journal — frequent enough that a
// crash loses at most a few seconds of typing, infrequent enough not to hit disk on every char.
const JOURNAL_SAVE_DEBOUNCE_MS = 2000;

async function openAndReveal(path: string, position: { line: number; column: number } | undefined, pinned: boolean): Promise<void> {
  const store = useEditorTabs.getState();
  const existing = store.tabs.find((t) => t.path === path);
  if (!existing) {
    const result = await window.product.editor.readFile(path);
    useEditorTabs.getState().openFile(
      {
        path: result.path,
        content: result.content,
        savedContent: result.content,
        encoding: result.encoding,
        newline: result.newline,
        diskVersion: result.diskVersion,
      },
      { pinned }
    );
  } else {
    useEditorTabs.getState().setActiveTab(path);
    if (pinned) useEditorTabs.getState().pinTab(path);
  }
  if (position) useEditorTabs.getState().revealPosition(path, position.line, position.column);
}

export function CodeEditor(): React.ReactElement {
  const tabs = useEditorTabs((s) => s.tabs);
  const activeTabPath = useEditorTabs((s) => s.activeTabPath);
  const pendingReveal = useEditorTabs((s) => s.pendingReveal);
  const closeTab = useEditorTabs((s) => s.closeTab);
  const setActiveTab = useEditorTabs((s) => s.setActiveTab);
  const markSaved = useEditorTabs((s) => s.markSaved);

  const selection = useNavigationSelection((s) => s);
  const snapshot = useGraphStore((s) => s.snapshot);
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const uiScale = useAccessibilityPrefs((s) => s.uiScale);
  const workspaceRootRef = useRef(workspaceRoot);
  workspaceRootRef.current = workspaceRoot;

  const [conflictPath, setConflictPath] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // A plain object ref wouldn't work here: the container <div> only exists once at least one
  // tab is open (see the early "no tabs" return below), so a `useEffect(..., [])` mount
  // effect would see `containerRef.current === null` on that very first render and never
  // re-run once the div actually appears (the same conditional-ref pitfall already hit and
  // fixed for FileExplorer's useElementSize). A callback ref fires exactly when the node is
  // attached, regardless of which render caused it to appear.
  const [containerNode, setContainerNode] = useState<HTMLDivElement | null>(null);
  const containerRef = useCallback((node: HTMLDivElement | null) => setContainerNode(node), []);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const modelsRef = useRef<Map<string, monaco.editor.ITextModel>>(new Map());
  const viewStatesRef = useRef<Map<string, monaco.editor.ICodeEditorViewState>>(new Map());
  const journalTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  // React to file-tree / graph / search selections; never fires from our own edits (source
  // stays 'tree' | 'graph' | 'search', this panel never writes NavigationSelection) —
  // cycle-free by construction.
  useEffect(() => {
    if (selection.source === 'editor' || !selection.primaryNodeId) return;
    const pinned = selection.revealMode === 'pinned';

    if (selection.source === 'tree') {
      void openAndReveal(selection.primaryNodeId, undefined, pinned);
      return;
    }
    if (selection.source === 'search') {
      // GOAL 8: quick-open file results and ripgrep text-search hits carry an exact
      // position directly — no canonical graph node lookup needed (and symbol quick-open
      // results, which ARE graph node ids, fall through to the same 'graph' handling below
      // since they don't set targetPosition).
      if (selection.targetPosition) {
        void openAndReveal(selection.primaryNodeId, selection.targetPosition, pinned);
        return;
      }
    }
    if (selection.source === 'graph' || selection.source === 'search') {
      const node = snapshot?.nodes.find((n) => n.id === selection.primaryNodeId);
      if (node) {
        const filePath = node.location?.path ?? (node.kind === 'file' ? node.qualifiedName : undefined);
        if (filePath) {
          const position = node.location ? { line: node.location.start.line, column: node.location.start.column } : undefined;
          void openAndReveal(filePath, position, pinned);
        }
        return;
      }
      if (selection.source === 'search') {
        // GOAL 8 quick-open FILE result: primaryNodeId is a literal workspace-relative path,
        // not a graph node id — no snapshot entry will ever match it (canonical node ids are
        // content hashes, see 04_graph_domain_model.md), so open it directly, same as a tree click.
        void openAndReveal(selection.primaryNodeId, undefined, pinned);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection.navigationTransactionId]);

  // Mount the editor whenever the container node appears (see the callback-ref comment above).
  useEffect(() => {
    if (!containerNode) return;
    const editor = monaco.editor.create(containerNode, {
      automaticLayout: true,
      minimap: { enabled: false },
    });
    editorRef.current = editor;
    setActiveEditor(editor);

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      void handleSave();
    });

    const models = modelsRef.current;
    return () => {
      setActiveEditor(null);
      editorRef.current = null;
      editor.dispose();
      for (const model of models.values()) model.dispose();
      models.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [containerNode]);

  function scheduleJournalSave(tab: EditorTab): void {
    const workspaceRootNow = workspaceRootRef.current;
    if (!workspaceRootNow) return;
    const timers = journalTimersRef.current;
    const existingTimer = timers.get(tab.path);
    if (existingTimer) clearTimeout(existingTimer);
    timers.set(
      tab.path,
      setTimeout(() => {
        timers.delete(tab.path);
        void window.product.editor.journalSave(workspaceRootNow, {
          path: tab.path,
          content: tab.content,
          encoding: tab.encoding,
          newline: tab.newline,
        });
      }, JOURNAL_SAVE_DEBOUNCE_MS)
    );
  }

  function getOrCreateModel(tab: EditorTab): monaco.editor.ITextModel {
    let model = modelsRef.current.get(tab.path);
    if (!model) {
      const languageId = inferLanguageFromPath(tab.path) ?? 'plaintext';
      model = monaco.editor.createModel(tab.content, languageId);
      model.onDidChangeContent(() => {
        const content = model!.getValue();
        useEditorTabs.getState().updateContent(tab.path, content);
        const updatedTab = useEditorTabs.getState().tabs.find((t) => t.path === tab.path);
        if (updatedTab) scheduleJournalSave(updatedTab);
      });
      modelsRef.current.set(tab.path, model);
    }
    return model;
  }

  // Switch the mounted editor's model when the active tab changes.
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || !activeTabPath) return;
    const tab = useEditorTabs.getState().tabs.find((t) => t.path === activeTabPath);
    if (!tab) return;

    const model = getOrCreateModel(tab);
    if (editor.getModel() === model) return;

    const previousModel = editor.getModel();
    if (previousModel) {
      const previousPath = [...modelsRef.current.entries()].find(([, m]) => m === previousModel)?.[0];
      if (previousPath) viewStatesRef.current.set(previousPath, editor.saveViewState()!);
    }

    editor.setModel(model);
    const savedViewState = viewStatesRef.current.get(activeTabPath);
    if (savedViewState) editor.restoreViewState(savedViewState);
    editor.focus();
    // `containerNode` is included so this retries once the editor actually exists: the very
    // first file open can set `activeTabPath` in the same pass the container <div> (and thus
    // the editor) first appears, and effects run in declaration order — if this ran before
    // the mount effect had created `editorRef.current`, it would otherwise never fire again
    // since `activeTabPath` doesn't change a second time for that file. `getOrCreateModel` is
    // deliberately omitted: it's redefined every render but only ever closes over stable refs
    // and the store's own `getState()`, so it doesn't need to retrigger this effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTabPath, containerNode]);

  // Reveal a specific position once requested (graph symbol click -> exact line/column).
  useEffect(() => {
    if (!pendingReveal) return;
    const editor = editorRef.current;
    if (!editor || activeTabPath !== pendingReveal.path) return;
    // Monaco positions are 1-based; the canonical model is 0-based (04_graph_domain_model.md §5).
    const position = { lineNumber: pendingReveal.line + 1, column: pendingReveal.column + 1 };
    editor.revealPositionInCenter(position);
    editor.setPosition(position);
    editor.focus();
  }, [pendingReveal, activeTabPath, containerNode]);

  async function handleSave(): Promise<void> {
    const path = useEditorTabs.getState().activeTabPath;
    if (!path) return;
    const tab = useEditorTabs.getState().tabs.find((t) => t.path === path);
    if (!tab || !isTabDirty(tab)) return;

    try {
      const diskVersion = await window.product.editor.saveFile({
        path: tab.path,
        content: tab.content,
        encoding: tab.encoding,
        newline: tab.newline,
        expectedDiskVersion: tab.diskVersion,
      });
      markSaved(tab.path, diskVersion);
      setSaveError(null);
      // A real save makes the crash-recovery journal entry redundant.
      if (workspaceRootRef.current) void window.product.editor.journalClear(workspaceRootRef.current, tab.path);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('changed on disk')) {
        setConflictPath(tab.path);
      } else {
        setSaveError(message);
      }
    }
  }

  async function handleReloadFromDisk(path: string): Promise<void> {
    const result = await window.product.editor.readFile(path);
    const model = modelsRef.current.get(path);
    if (model) model.setValue(result.content);
    useEditorTabs.setState({
      tabs: useEditorTabs
        .getState()
        .tabs.map((t) =>
          t.path === path
            ? { ...t, content: result.content, savedContent: result.content, encoding: result.encoding, newline: result.newline, diskVersion: result.diskVersion }
            : t
        ),
    });
    setConflictPath(null);
  }

  if (tabs.length === 0) {
    return (
      <div data-testid="code-editor" style={{ height: '100%', padding: 8 }}>
        <div style={{ fontWeight: 'bold' }}>CODE EDITOR</div>
        <div>파일을 선택하면 여기에 표시됩니다.</div>
        <div data-testid="code-editor-selection" style={{ opacity: 0.7 }}>
          {selection.primaryNodeId ?? '(no selection)'}
        </div>
      </div>
    );
  }

  const activeLanguage = activeTabPath ? inferLanguageFromPath(activeTabPath) : undefined;
  const activeCertification = getLanguageCertificationStatus(activeLanguage);

  // An explicit close means any unsaved changes are intentionally discarded — don't offer to
  // "recover" them after a later crash.
  function closeTabAndJournal(path: string): void {
    closeTab(path);
    if (workspaceRootRef.current) void window.product.editor.journalClear(workspaceRootRef.current, path);
  }

  return (
    <div data-testid="code-editor" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px' }}>
        <div data-testid="code-editor-selection" style={{ opacity: 0.7, fontSize: 11 * uiScale }}>
          {selection.primaryNodeId ?? '(no selection)'}
        </div>
        {activeCertification && (
          <span
            data-testid="language-certification-badge"
            data-status={activeCertification}
            style={{ fontSize: 11 * uiScale, color: CERTIFICATION_COLOR[activeCertification] }}
          >
            {activeLanguage}: {CERTIFICATION_LABEL[activeCertification]}
          </span>
        )}
      </div>
      <div role="tablist" aria-label="열린 파일" style={{ display: 'flex', overflowX: 'auto' }} data-testid="editor-tab-bar">
        {tabs.map((tab) => {
          const dirty = isTabDirty(tab);
          const isActive = tab.path === activeTabPath;
          return (
            <div
              key={tab.path}
              data-testid={`editor-tab-${tab.path}`}
              data-active={isActive}
              data-dirty={dirty}
              role="tab"
              aria-selected={isActive}
              tabIndex={0}
              onClick={() => setActiveTab(tab.path)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setActiveTab(tab.path);
                } else if (e.key === 'Delete' || e.key === 'Backspace') {
                  e.preventDefault();
                  closeTabAndJournal(tab.path);
                }
              }}
              style={{
                padding: '2px 8px',
                cursor: 'pointer',
                fontStyle: tab.isPreview ? 'italic' : 'normal',
                fontWeight: isActive ? 'bold' : 'normal',
                borderBottom: isActive ? '2px solid var(--crs-link)' : '2px solid transparent',
                display: 'flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              <span>{tab.path.split('/').pop()}</span>
              {dirty && (
                <span data-testid={`editor-tab-dirty-${tab.path}`} aria-label="저장되지 않음">
                  ●
                </span>
              )}
              <button
                type="button"
                data-testid={`editor-tab-close-${tab.path}`}
                aria-label={`${tab.path} 탭 닫기`}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTabAndJournal(tab.path);
                }}
                style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, font: 'inherit' }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>
      {saveError && <div style={{ color: 'var(--crs-error)', padding: '2px 8px' }}>{saveError}</div>}
      <div ref={containerRef} style={{ flex: 1, minHeight: 0 }} data-testid="monaco-editor-host" />
      {conflictPath && (
        <div data-testid="conflict-dialog" style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div style={{ background: 'var(--crs-bg-elevated)', padding: 16, borderRadius: 8 }}>
            <div>{conflictPath}이(가) 디스크에서 변경되었습니다. 덮어쓰지 않았습니다.</div>
            <button type="button" data-testid="conflict-reload" onClick={() => void handleReloadFromDisk(conflictPath)}>
              디스크 버전 불러오기
            </button>
            <button type="button" data-testid="conflict-cancel" onClick={() => setConflictPath(null)}>
              취소
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
