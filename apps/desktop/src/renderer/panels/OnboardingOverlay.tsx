import React, { useEffect, useState } from 'react';
import { useWorkspaceTree } from '../state/workspaceTree';

/**
 * GOAL 12 (11_goal_implementation_plan.md exit condition "신규 사용자가 문서 없이 프로젝트를 열고
 * graph→code 탐색 가능"): shown once, before the user has ever opened a workspace, then never
 * again — dismissed automatically the moment a workspace opens (sample or real), or explicitly
 * via the skip action. The dismissal is persisted through the same `AppUiState`/IPC round-trip
 * as panel sizes and accessibility prefs (see useLayoutPersistence.ts / accessibilityStore.ts).
 */
export function OnboardingOverlay(): React.ReactElement | null {
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const openWorkspace = useWorkspaceTree((s) => s.openWorkspace);
  const [loaded, setLoaded] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void window.product.ui.getState().then((state) => {
      if (cancelled) return;
      setDismissed(state.onboardingDismissed ?? false);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function dismiss(): void {
    setDismissed(true);
    void window.product.ui.dismissOnboarding();
  }

  async function handleOpenSample(): Promise<void> {
    const result = await window.product.workspace.openSample();
    openWorkspace(result.workspaceRoot, result.rootListing);
    dismiss();
  }

  async function handleOpenFolder(): Promise<void> {
    const result = await window.product.workspace.pickAndOpen();
    if (result) {
      openWorkspace(result.workspaceRoot, result.rootListing);
      dismiss();
    }
  }

  if (!loaded || dismissed || workspaceRoot) return null;

  return (
    <div
      data-testid="onboarding-overlay"
      role="dialog"
      aria-label="Code Relationship Studio에 오신 것을 환영합니다"
      // Deliberately NOT a hard-blocking modal: the backdrop has pointer-events: none so a user
      // (or the underlying FileExplorer's own "Open Folder" button) can still be interacted with
      // directly without dismissing this coach-mark first -- only the dialog box itself (which
      // re-enables pointer-events below) captures clicks.
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 200,
        pointerEvents: 'none',
      }}
    >
      <div
        style={{
          background: 'var(--crs-bg-elevated)',
          color: 'var(--crs-fg)',
          width: 480,
          borderRadius: 8,
          padding: 20,
          display: 'flex',
          flexDirection: 'column',
          gap: 12,
          pointerEvents: 'auto',
          boxShadow: '0 4px 24px rgba(0,0,0,0.5)',
        }}
      >
        <div style={{ fontWeight: 'bold', fontSize: 16 }}>Code Relationship Studio에 오신 것을 환영합니다</div>
        <ul style={{ margin: 0, paddingLeft: 20, lineHeight: 1.6 }}>
          <li>좌측 <strong>파일 탐색기</strong>에서 파일을 선택하세요.</li>
          <li>중앙 <strong>관계 그래프</strong>가 선택한 파일·심볼 주변의 관계를 보여줍니다.</li>
          <li>우측 <strong>코드 편집기</strong>에서 실제 코드를 확인하고 편집할 수 있습니다.</li>
        </ul>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <button type="button" data-testid="onboarding-open-sample" onClick={() => void handleOpenSample()}>
            샘플 프로젝트 열기
          </button>
          <button type="button" data-testid="onboarding-open-folder" onClick={() => void handleOpenFolder()}>
            내 폴더 열기
          </button>
          <button type="button" data-testid="onboarding-dismiss" style={{ marginLeft: 'auto' }} onClick={dismiss}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
