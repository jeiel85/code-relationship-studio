import React, { useEffect, useMemo, useRef, useState } from 'react';
import ForceGraph2D, { type ForceGraphMethods, type NodeObject, type LinkObject } from 'react-force-graph-2d';
import {
  toOverviewGraph,
  toRenderableNeighborhood,
  toRenderablePaths,
  nodeColor,
  nodeShape,
  linkDash,
  zoomBandForScale,
  isLabelVisible,
  type RenderableGraph,
  type ZoomBand,
  type NodeShape,
} from '@product/graph-renderer';
import { useWorkspaceTree } from '../state/workspaceTree';
import { useGraphStore } from '../state/graphStore';
import { useNavigationSelection } from '../state/navigationSelection';
import { useSelectedEdge } from '../state/selectedEdgeStore';
import { useAccessibilityPrefs } from '../state/accessibilityStore';
import { graphAccentColors } from '../theme';
import { useElementSize } from './useElementSize';

const DEFAULT_DEPTH = 2;
const DEFAULT_MAX_DEPTH = 4;
const DEFAULT_MAX_PATHS = 5;
const EMPTY_GRAPH: RenderableGraph = { nodes: [], links: [] };

// Matches force-graph's own default circle radius (Math.sqrt(val=1) * nodeRelSize=4), so
// switching to custom shapes doesn't change the graph's overall visual density.
const NODE_RADIUS = 4;

// 01_product_requirements.md §접근성 "노드 종류는 아이콘, 모양, 텍스트를 함께 사용": draws one of a
// small set of distinct marker shapes per node kind (via @product/graph-renderer's nodeShape),
// replacing react-force-graph-2d's default filled circle for every kind.
function drawNodeShape(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number, shape: NodeShape): void {
  ctx.beginPath();
  switch (shape) {
    case 'square':
      ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
      break;
    case 'diamond':
      ctx.moveTo(x, y - radius * 1.3);
      ctx.lineTo(x + radius * 1.3, y);
      ctx.lineTo(x, y + radius * 1.3);
      ctx.lineTo(x - radius * 1.3, y);
      ctx.closePath();
      break;
    case 'triangle':
      ctx.moveTo(x, y - radius * 1.3);
      ctx.lineTo(x + radius * 1.2, y + radius * 0.9);
      ctx.lineTo(x - radius * 1.2, y + radius * 0.9);
      ctx.closePath();
      break;
    case 'hexagon':
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const px = x + radius * 1.15 * Math.cos(angle);
        const py = y + radius * 1.15 * Math.sin(angle);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    case 'circle':
    default:
      ctx.arc(x, y, radius, 0, 2 * Math.PI);
      break;
  }
  ctx.fill();
}

type GraphMode = 'explore' | 'path';
type Direction = 'both' | 'out' | 'in';

export function GraphCanvas(): React.ReactElement {
  const workspaceRoot = useWorkspaceTree((s) => s.workspaceRoot);
  const status = useGraphStore((s) => s.status);
  const errorMessage = useGraphStore((s) => s.errorMessage);
  const snapshot = useGraphStore((s) => s.snapshot);
  const indexWorkspace = useGraphStore((s) => s.indexWorkspace);

  const selection = useNavigationSelection((s) => s);
  const select = useNavigationSelection((s) => s.select);
  const theme = useAccessibilityPrefs((s) => s.theme);
  const isHighContrast = theme === 'highContrast';
  const accentColors = graphAccentColors(theme);

  const [depth, setDepth] = useState(DEFAULT_DEPTH);
  const [neighborhoodGraph, setNeighborhoodGraph] = useState<RenderableGraph | null>(null);
  const [zoomBand, setZoomBand] = useState<ZoomBand>('mid');

  // GOAL 8 "impact mode": direction + node-limit refinement of the existing focus/neighborhood view.
  const [mode, setMode] = useState<GraphMode>('explore');
  const [direction, setDirection] = useState<Direction>('both');
  const [limitInput, setLimitInput] = useState('');

  // GOAL 8 "path mode": pick two nodes, render only the bounded path(s) between them.
  const [pathFromId, setPathFromId] = useState('');
  const [pathToId, setPathToId] = useState('');
  const [maxDepth, setMaxDepth] = useState(DEFAULT_MAX_DEPTH);
  const [maxPaths, setMaxPaths] = useState(DEFAULT_MAX_PATHS);
  const [pathResult, setPathResult] = useState<Awaited<ReturnType<typeof window.product.graph.boundedPath>> | null>(null);

  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const fgRef = useRef<ForceGraphMethods | undefined>(undefined);

  const lastIndexedRoot = useRef<string | null>(null);
  useEffect(() => {
    if (workspaceRoot && workspaceRoot !== lastIndexedRoot.current) {
      lastIndexedRoot.current = workspaceRoot;
      void indexWorkspace(workspaceRoot);
    }
  }, [workspaceRoot, indexWorkspace]);

  // GOAL 7: main process pushes a diff whenever the watched workspace changes; merge it
  // into the snapshot instead of re-indexing from scratch.
  useEffect(() => {
    return window.product.graph.onPatch((patch) => {
      useGraphStore.getState().applyPatch(patch);
    });
  }, []);

  const focusNodeId = selection.source !== 'graph' ? selection.primaryNodeId : undefined;
  useEffect(() => {
    if (!focusNodeId || status !== 'ready' || mode !== 'explore') {
      setNeighborhoodGraph(null);
      return;
    }
    let cancelled = false;
    const limit = limitInput.trim() === '' ? undefined : Number(limitInput);
    void window.product.graph.neighborhood(focusNodeId, depth, { direction, limit }).then(({ focusNode, neighborhood }) => {
      if (!cancelled) setNeighborhoodGraph(toRenderableNeighborhood(focusNode, neighborhood));
    });
    return () => {
      cancelled = true;
    };
    // snapshot?.generatedAt changes on every full re-index AND every incremental patch, so a
    // GOAL 7 refresh re-fetches the current focus's neighborhood instead of showing stale data.
  }, [focusNodeId, depth, direction, limitInput, mode, status, snapshot?.generatedAt]);

  useEffect(() => {
    if (mode !== 'path' || !pathFromId || !pathToId || status !== 'ready') {
      setPathResult(null);
      return;
    }
    let cancelled = false;
    void window.product.graph.boundedPath(pathFromId, pathToId, maxDepth, maxPaths).then((result) => {
      if (!cancelled) setPathResult(result);
    });
    return () => {
      cancelled = true;
    };
  }, [mode, pathFromId, pathToId, maxDepth, maxPaths, status]);

  const graphData = useMemo(() => {
    if (!snapshot) return EMPTY_GRAPH;
    if (mode === 'path') return pathResult ? toRenderablePaths(snapshot, pathResult.paths) : EMPTY_GRAPH;
    return neighborhoodGraph ?? toOverviewGraph(snapshot);
  }, [snapshot, neighborhoodGraph, mode, pathResult]);

  function handleNodeClick(node: NodeObject): void {
    if (typeof node.id !== 'string') return;
    select({ workspaceId: snapshot?.workspaceId ?? '', nodeIds: [node.id], primaryNodeId: node.id, source: 'graph', revealMode: 'preview' });
  }

  function handleLinkClick(link: LinkObject): void {
    useSelectedEdge.getState().selectEdge(typeof link.id === 'string' ? link.id : null);
  }

  if (!workspaceRoot) {
    return <Placeholder message="워크스페이스를 열면 관계 그래프가 표시됩니다." />;
  }
  if (status === 'idle' || status === 'indexing') {
    return <Placeholder message="인덱싱 중…" testId="graph-status-indexing" />;
  }
  if (status === 'error') {
    return <Placeholder message={`분석 실패: ${errorMessage ?? '알 수 없는 오류'}`} testId="graph-status-error" isError />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }} data-testid="graph-canvas">
      <div style={{ padding: '4px 8px', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontWeight: 'bold' }}>CODE RELATIONSHIP GRAPH</span>
        <span data-testid="graph-canvas-selection" style={{ opacity: 0.7 }}>
          {selection.primaryNodeId ?? '(no selection)'}
        </span>
        <label>
          모드:
          <select data-testid="graph-mode-select" value={mode} onChange={(e) => setMode(e.target.value as GraphMode)}>
            <option value="explore">탐색/impact</option>
            <option value="path">경로</option>
          </select>
        </label>
        {mode === 'explore' && (
          <>
            <label>
              depth:
              <select data-testid="graph-depth-select" value={depth} onChange={(e) => setDepth(Number(e.target.value))}>
                {[1, 2, 3].map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <label>
              방향:
              <select
                data-testid="graph-direction-select"
                value={direction}
                onChange={(e) => setDirection(e.target.value as Direction)}
              >
                <option value="both">양방향</option>
                <option value="out">나가는 관계</option>
                <option value="in">들어오는 관계</option>
              </select>
            </label>
            <label>
              노드 제한:
              <input
                data-testid="graph-limit-input"
                type="number"
                min={1}
                value={limitInput}
                placeholder="제한 없음"
                style={{ width: 64 }}
                onChange={(e) => setLimitInput(e.target.value)}
              />
            </label>
          </>
        )}
        {mode === 'path' && (
          <>
            <label>
              출발:
              <select data-testid="graph-path-from-select" value={pathFromId} onChange={(e) => setPathFromId(e.target.value)}>
                <option value="">노드 선택</option>
                {(snapshot?.nodes ?? []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              도착:
              <select data-testid="graph-path-to-select" value={pathToId} onChange={(e) => setPathToId(e.target.value)}>
                <option value="">노드 선택</option>
                {(snapshot?.nodes ?? []).map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              최대 깊이:
              <input
                data-testid="graph-max-depth-input"
                type="number"
                min={1}
                max={30}
                value={maxDepth}
                style={{ width: 48 }}
                onChange={(e) => setMaxDepth(Number(e.target.value))}
              />
            </label>
            <label>
              최대 경로 수:
              <input
                data-testid="graph-max-paths-input"
                type="number"
                min={1}
                max={100}
                value={maxPaths}
                style={{ width: 48 }}
                onChange={(e) => setMaxPaths(Number(e.target.value))}
              />
            </label>
            {pathResult?.timedOut && (
              <span data-testid="path-timed-out" style={{ color: 'var(--crs-error)' }}>
                경로 탐색 시간 초과 — 일부 경로만 표시됩니다.
              </span>
            )}
            {pathFromId && pathToId && pathResult && pathResult.paths.length === 0 && (
              <span data-testid="path-not-found" style={{ opacity: 0.7 }}>
                두 노드 사이의 경로를 찾을 수 없습니다.
              </span>
            )}
          </>
        )}
      </div>
      <div ref={containerRef} style={{ flex: 1, minHeight: 0 }} data-testid="graph-canvas-viewport">
        {size.width > 0 && size.height > 0 && (
          <ForceGraph2D
            ref={fgRef}
            width={size.width}
            height={size.height}
            graphData={graphData}
            nodeId="id"
            nodeLabel={(n) => n.label}
            linkLineDash={(l) => linkDash(l.kind) ?? null}
            onNodeClick={handleNodeClick}
            onLinkClick={handleLinkClick}
            onBackgroundClick={() => {
              useSelectedEdge.getState().selectEdge(null);
              select({ workspaceId: snapshot?.workspaceId ?? '', nodeIds: [], source: 'graph', revealMode: 'none' });
            }}
            onZoom={(transform) => setZoomBand(zoomBandForScale(transform.k))}
            enableNodeDrag
            nodeCanvasObjectMode={() => 'replace'}
            nodeCanvasObject={(n, ctx, globalScale) => {
              if (typeof n.id !== 'string') return;
              const x = n.x ?? 0;
              const y = n.y ?? 0;
              const isSelected = n.id === selection.primaryNodeId;

              ctx.fillStyle = nodeColor(n.kind, isHighContrast);
              drawNodeShape(ctx, x, y, NODE_RADIUS, nodeShape(n.kind));
              if (isSelected) {
                ctx.lineWidth = 2 / globalScale;
                ctx.strokeStyle = accentColors.selected;
                ctx.stroke();
              }

              if (!isLabelVisible(n.kind, zoomBand)) return;
              const label = n.label as string;
              const fontSize = 12 / globalScale;
              ctx.font = `${fontSize}px sans-serif`;
              ctx.fillStyle = isSelected ? accentColors.selected : accentColors.label;
              ctx.fillText(label, x + 6, y + 3);
            }}
          />
        )}
      </div>
    </div>
  );
}

function Placeholder({
  message,
  testId = 'graph-canvas',
  isError = false,
}: {
  message: string;
  testId?: string;
  isError?: boolean;
}): React.ReactElement {
  return (
    <div data-testid={testId} style={{ height: '100%', padding: 8, color: isError ? 'var(--crs-error)' : undefined }}>
      <div style={{ fontWeight: 'bold' }}>CODE RELATIONSHIP GRAPH</div>
      <div>{message}</div>
    </div>
  );
}
