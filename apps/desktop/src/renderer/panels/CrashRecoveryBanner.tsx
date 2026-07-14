import React from 'react';
import { useCrashRecovery } from '../state/crashRecoveryStore';
import { useWorkspaceTree } from '../state/workspaceTree';
import { useEditorTabs } from '../state/editorTabs';
import { useAccessibilityPrefs } from '../state/accessibilityStore';
import type { JournalEntry } from '../../preload/index';

/**
 * 03_system_architecture.md §6 "renderer crash: dirty buffer 복구 journal 사용" /
 * 13_acceptance_criteria.md D. Shown once, right after opening a workspace that has leftover
 * crash-recovery journal entries (see the workspace-root effect in App.tsx that populates
 * `useCrashRecovery`) — the user chooses per-file whether to restore the unsaved content or
 * discard it.
 */
export function CrashRecoveryBanner(): React.ReactElement | null {
  const entries = useCrashRecovery((s) => s.entries);
  const dismiss = useCrashRecovery((s) => s.dismiss);
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const uiScale = useAccessibilityPrefs((s) => s.uiScale);

  if (entries.length === 0 || !workspaceRoot) return null;
  const root = workspaceRoot;

  async function restore(entry: JournalEntry): Promise<void> {
    const existing = useEditorTabs.getState().tabs.find((t) => t.path === entry.path);
    if (existing) {
      // Already open this session — update the store's copy. (A Monaco model already mounted
      // for this exact path won't repaint until the tab is revisited; a rare edge case since
      // this banner only appears once, right after opening the workspace, before the user has
      // had a chance to open the same file again.)
      useEditorTabs.setState({
        tabs: useEditorTabs.getState().tabs.map((t) => (t.path === entry.path ? { ...t, content: entry.content } : t)),
      });
      useEditorTabs.getState().setActiveTab(entry.path);
    } else {
      const disk = await window.product.editor.readFile(entry.path);
      useEditorTabs.getState().openFile(
        {
          path: disk.path,
          content: entry.content,
          savedContent: disk.content,
          encoding: disk.encoding,
          newline: disk.newline,
          diskVersion: disk.diskVersion,
        },
        { pinned: true }
      );
    }
    dismiss(entry.path);
  }

  async function discard(entry: JournalEntry): Promise<void> {
    await window.product.editor.journalClear(root, entry.path);
    dismiss(entry.path);
  }

  return (
    <div data-testid="crash-recovery-banner" role="alert" style={{ background: '#7c2d12', color: 'white', fontSize: 12 * uiScale, padding: 4 }}>
      <span style={{ fontWeight: 'bold', marginRight: 8 }}>이전 세션의 저장되지 않은 변경 내용을 발견했습니다:</span>
      {entries.map((entry) => (
        <span key={entry.path} style={{ marginRight: 12 }}>
          {entry.path}
          <button type="button" data-testid={`crash-recovery-restore-${entry.path}`} style={{ marginLeft: 4 }} onClick={() => void restore(entry)}>
            복구
          </button>
          <button type="button" data-testid={`crash-recovery-discard-${entry.path}`} style={{ marginLeft: 4 }} onClick={() => void discard(entry)}>
            버리기
          </button>
        </span>
      ))}
    </div>
  );
}
