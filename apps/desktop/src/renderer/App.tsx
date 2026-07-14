import React, { useEffect, useState } from 'react';
import { ThreePanelLayout } from './layout/ThreePanelLayout';
import { FileExplorer } from './panels/FileExplorer';
import { GraphCanvas } from './panels/GraphCanvas';
import { EditorAndInspector } from './panels/EditorAndInspector';
import { SearchPalette } from './panels/SearchPalette';
import { CrashRecoveryBanner } from './panels/CrashRecoveryBanner';
import { OnboardingOverlay } from './panels/OnboardingOverlay';
import { useSearchPalette } from './state/searchPaletteStore';
import { useWorkspaceTree } from './state/workspaceTree';
import { useCrashRecovery } from './state/crashRecoveryStore';
import { useAccessibilityPrefs } from './state/accessibilityStore';
import { applyTheme } from './theme';

const BASE_FONT_SIZE_PX = 13;
const SAVE_ACCESSIBILITY_DEBOUNCE_MS = 300;

export function App(): React.ReactElement {
  const openPalette = useSearchPalette((s) => s.open);
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const setRecoveryEntries = useCrashRecovery((s) => s.setEntries);

  const theme = useAccessibilityPrefs((s) => s.theme);
  const uiScale = useAccessibilityPrefs((s) => s.uiScale);
  const loaded = useAccessibilityPrefs((s) => s.loaded);
  const setLoaded = useAccessibilityPrefs((s) => s.setLoaded);
  const setTheme = useAccessibilityPrefs((s) => s.setTheme);
  const increaseScale = useAccessibilityPrefs((s) => s.increaseScale);
  const decreaseScale = useAccessibilityPrefs((s) => s.decreaseScale);
  const resetScale = useAccessibilityPrefs((s) => s.resetScale);

  // GOAL 12 diagnostics export (03_system_architecture.md §7): redactPaths defaults to on —
  // an export shared for troubleshooting shouldn't leak the user's real folder structure unless
  // they deliberately turn redaction off.
  const [redactPaths, setRedactPaths] = useState(true);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  async function handleDiagnosticsExport(): Promise<void> {
    const result = await window.product.diagnostics.export({ redactPaths });
    setExportStatus(result.cancelled ? '취소되었습니다.' : `내보냈습니다: ${result.filePath}`);
  }

  // GOAL 11 accessibility: load the persisted theme/uiScale once on mount (same IPC round-trip
  // pattern as useLayoutPersistence's panelSizes), then debounce-save on every later change.
  useEffect(() => {
    let cancelled = false;
    void window.product.ui.getState().then((state) => {
      if (cancelled) return;
      setLoaded(state.accessibility?.theme ?? 'dark', state.accessibility?.uiScale ?? 1);
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      void window.product.ui.saveAccessibility({ theme, uiScale });
    }, SAVE_ACCESSIBILITY_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [loaded, theme, uiScale]);

  // GOAL 11 crash recovery: check once per newly-opened workspace for leftover journal
  // entries from a session that never cleanly saved/closed them (see crashRecovery.ts).
  useEffect(() => {
    if (!workspaceRoot) return;
    let cancelled = false;
    void window.product.editor.journalList(workspaceRoot).then((entries) => {
      if (!cancelled && entries.length > 0) setRecoveryEntries(entries);
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceRoot, setRecoveryEntries]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent): void {
      const isCtrlOrCmd = e.ctrlKey || e.metaKey;
      if (isCtrlOrCmd && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openPalette('textSearch');
      } else if (isCtrlOrCmd && !e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openPalette('quickOpen');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openPalette]);

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        fontFamily: 'sans-serif',
        fontSize: BASE_FONT_SIZE_PX * uiScale,
        position: 'relative',
        background: 'var(--crs-bg)',
        color: 'var(--crs-fg)',
      }}
    >
      {/* GOAL 11 accessibility (01_product_requirements.md §접근성): theme + font-size controls,
          independent of the graph canvas's own mouse-wheel zoom (GraphCanvas is untouched by
          uiScale). Real <button>s, so already keyboard-operable via Tab + Enter/Space. */}
      <div
        role="toolbar"
        aria-label="접근성 설정"
        style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 8px', borderBottom: '1px solid var(--crs-border)', fontSize: 12 }}
      >
        <button
          type="button"
          data-testid="accessibility-theme-toggle"
          aria-pressed={theme === 'highContrast'}
          onClick={() => setTheme(theme === 'highContrast' ? 'dark' : 'highContrast')}
        >
          {theme === 'highContrast' ? '고대비: 켜짐' : '고대비: 꺼짐'}
        </button>
        <span aria-hidden="true">|</span>
        <span id="ui-font-scale-label">글꼴 크기</span>
        <button type="button" data-testid="accessibility-font-decrease" aria-label="글꼴 크기 줄이기" aria-describedby="ui-font-scale-label" onClick={decreaseScale}>
          A−
        </button>
        <button type="button" data-testid="accessibility-font-reset" aria-label="글꼴 크기 기본값" aria-describedby="ui-font-scale-label" onClick={resetScale}>
          {Math.round(uiScale * 100)}%
        </button>
        <button type="button" data-testid="accessibility-font-increase" aria-label="글꼴 크기 늘리기" aria-describedby="ui-font-scale-label" onClick={increaseScale}>
          A+
        </button>
        <span aria-hidden="true">|</span>
        {/* GOAL 12 diagnostics export (03_system_architecture.md §7 "사용자가 직접 export할 때만
            파일 생성"): nothing is written to disk until this button is clicked and a save
            destination is chosen. */}
        <label>
          <input type="checkbox" checked={redactPaths} onChange={(e) => setRedactPaths(e.target.checked)} /> 경로 가리기
        </label>
        <button type="button" data-testid="diagnostics-export-button" onClick={() => void handleDiagnosticsExport()}>
          진단 정보 내보내기
        </button>
        {exportStatus && (
          <span data-testid="diagnostics-export-status" style={{ opacity: 0.7 }}>
            {exportStatus}
          </span>
        )}
      </div>
      <CrashRecoveryBanner />
      <div style={{ flex: 1, minHeight: 0 }}>
        <ThreePanelLayout left={<FileExplorer />} center={<GraphCanvas />} right={<EditorAndInspector />} />
      </div>
      <SearchPalette />
      <OnboardingOverlay />
    </div>
  );
}
