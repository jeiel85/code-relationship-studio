import React, { useEffect, useMemo, useState } from 'react';
import { FixedSizeList, type ListChildComponentProps } from 'react-window';
import { useWorkspaceTree, flattenVisibleRows, type FlattenedRow } from '../state/workspaceTree';
import { useNavigationSelection } from '../state/navigationSelection';
import { useElementSize } from './useElementSize';

const ROW_HEIGHT = 22;
const INDENT_PX = 14;

export function FileExplorer(): React.ReactElement {
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const listingsByDir = useWorkspaceTree((s) => s.listingsByDir);
  const expandedDirs = useWorkspaceTree((s) => s.expandedDirs);
  const openWorkspace = useWorkspaceTree((s) => s.openWorkspace);
  const toggleExpand = useWorkspaceTree((s) => s.toggleExpand);
  const applyFsEvents = useWorkspaceTree((s) => s.applyFsEvents);

  useEffect(() => {
    return window.product.workspace.onFsEvent((events) => {
      void applyFsEvents(events);
    });
  }, [applyFsEvents]);

  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const [recents, setRecents] = useState<string[]>([]);

  useEffect(() => {
    if (workspaceRoot) return;
    void window.product.workspace.getRecents().then(setRecents);
  }, [workspaceRoot]);

  const rows = useMemo(() => flattenVisibleRows(listingsByDir, expandedDirs), [listingsByDir, expandedDirs]);

  async function handleOpenFolder(): Promise<void> {
    const result = await window.product.workspace.pickAndOpen();
    if (result) openWorkspace(result.workspaceRoot, result.rootListing);
  }

  // GOAL 12 sample project: lets a first-time user see a real, working graph without having
  // their own codebase yet (11_goal_implementation_plan.md GOAL 12 exit condition).
  async function handleOpenSample(): Promise<void> {
    const result = await window.product.workspace.openSample();
    openWorkspace(result.workspaceRoot, result.rootListing);
  }

  async function handleOpenRecent(recentPath: string): Promise<void> {
    const result = await window.product.workspace.open(recentPath);
    openWorkspace(result.workspaceRoot, result.rootListing);
  }

  if (!workspaceRoot) {
    return (
      <div data-testid="file-explorer" style={{ padding: 8, display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
        <div>FILE EXPLORER</div>
        <button type="button" data-testid="open-folder-button" onClick={() => void handleOpenFolder()}>
          Open Folder
        </button>
        <button type="button" data-testid="open-sample-project-button" onClick={() => void handleOpenSample()}>
          샘플 프로젝트 열기
        </button>
        {recents.length > 0 && (
          <div data-testid="recent-workspaces">
            <div style={{ opacity: 0.7 }}>Recent</div>
            {recents.map((recentPath) => (
              <button
                key={recentPath}
                type="button"
                data-testid={`recent-workspace-${recentPath}`}
                style={{
                  display: 'block',
                  width: '100%',
                  textAlign: 'left',
                  cursor: 'pointer',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
                onClick={() => void handleOpenRecent(recentPath)}
              >
                {recentPath}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div data-testid="file-explorer" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <div style={{ padding: '4px 8px', fontWeight: 'bold' }}>FILE EXPLORER</div>
      <div ref={containerRef} data-testid="file-tree" role="tree" aria-label="파일 탐색기" style={{ flex: 1, minHeight: 0 }}>
        {size.height > 0 && (
          <FixedSizeList
            height={size.height}
            width={size.width}
            itemCount={rows.length}
            itemSize={ROW_HEIGHT}
            itemData={{ rows, toggleExpand }}
          >
            {FileTreeRow}
          </FixedSizeList>
        )}
      </div>
    </div>
  );
}

interface RowData {
  rows: FlattenedRow[];
  toggleExpand: (dirPath: string) => Promise<void>;
}

function FileTreeRow({ index, style, data }: ListChildComponentProps<RowData>): React.ReactElement {
  const { entry, depth, isExpanded } = data.rows[index];
  const select = useNavigationSelection((s) => s.select);

  function handleClick(): void {
    if (entry.kind === 'directory') {
      void data.toggleExpand(entry.path);
      return;
    }
    select({ workspaceId: '', nodeIds: [entry.path], primaryNodeId: entry.path, source: 'tree', revealMode: 'preview' });
  }

  function handleDoubleClick(): void {
    if (entry.kind === 'file') {
      select({ workspaceId: '', nodeIds: [entry.path], primaryNodeId: entry.path, source: 'tree', revealMode: 'pinned' });
    }
  }

  // GOAL 11 accessibility (01_product_requirements.md §접근성 "키보드로 모든 주요 기능 접근"):
  // these rows were plain unfocusable <div onClick>s before -- mouse-only. Enter/Space now
  // mirrors a click (open/pin a file, toggle a directory); Right/Left expand/collapse a
  // directory the way a native tree view does.
  function handleKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (entry.kind === 'file') {
        select({ workspaceId: '', nodeIds: [entry.path], primaryNodeId: entry.path, source: 'tree', revealMode: 'pinned' });
      } else {
        void data.toggleExpand(entry.path);
      }
    } else if (entry.kind === 'directory' && e.key === 'ArrowRight' && !isExpanded) {
      e.preventDefault();
      void data.toggleExpand(entry.path);
    } else if (entry.kind === 'directory' && e.key === 'ArrowLeft' && isExpanded) {
      e.preventDefault();
      void data.toggleExpand(entry.path);
    }
  }

  return (
    <div
      style={{
        ...style,
        paddingLeft: depth * INDENT_PX + 4,
        display: 'flex',
        alignItems: 'center',
        gap: 4,
        cursor: 'pointer',
        opacity: entry.gitIgnored ? 0.5 : 1,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}
      data-testid={`file-tree-row-${entry.path}`}
      data-git-ignored={entry.gitIgnored}
      role="treeitem"
      aria-level={depth + 1}
      aria-expanded={entry.kind === 'directory' ? isExpanded : undefined}
      tabIndex={0}
      onClick={handleClick}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <span aria-hidden="true">{entry.kind === 'directory' ? (isExpanded ? '▾' : '▸') : '·'}</span>
      <span>{entry.name}</span>
    </div>
  );
}
