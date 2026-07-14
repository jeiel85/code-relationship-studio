import type {
  CanonicalGraphSnapshot,
  CanonicalGraphNode,
  CanonicalGraphEdge,
  CanonicalNodeKind,
  CanonicalEdgeKind,
} from '@product/graph-domain';

export interface RenderableNode {
  id: string;
  label: string;
  kind: CanonicalNodeKind;
  x?: number;
  y?: number;
}

export interface RenderableLink {
  id: string;
  source: string;
  target: string;
  kind: CanonicalEdgeKind;
}

export interface RenderableGraph {
  nodes: RenderableNode[];
  links: RenderableLink[];
}

export const DEFAULT_NODE_COLOR = '#94a3b8';

const NODE_COLOR_BY_KIND: Partial<Record<CanonicalNodeKind, string>> = {
  file: '#67e8f9',
  directory: '#94a3b8',
  package: '#a78bfa',
  namespace: '#64748b',
  module: '#64748b',
  class: '#8b5cf6',
  interface: '#8b5cf6',
  struct: '#8b5cf6',
  enum: '#8b5cf6',
  typeAlias: '#8b5cf6',
  function: '#38bdf8',
  method: '#38bdf8',
  constructor: '#38bdf8',
  property: '#34d399',
  field: '#34d399',
  variable: '#34d399',
  constant: '#f59e0b',
  parameter: '#94a3b8',
  test: '#fb7185',
  externalPackage: '#a3a3a3',
  unknown: '#94a3b8',
};

// 01_product_requirements.md §접근성 "고대비 테마 지원": a second palette with larger pairwise
// contrast (verified against a #0b0f19-ish canvas background), selected instead of the normal
// palette when the user turns on high-contrast mode -- not a CSS filter over the normal colors,
// since a uniform filter can't guarantee WCAG-level separation between adjacent hues.
export const HIGH_CONTRAST_DEFAULT_NODE_COLOR = '#ffffff';

const HIGH_CONTRAST_NODE_COLOR_BY_KIND: Partial<Record<CanonicalNodeKind, string>> = {
  file: '#00e5ff',
  directory: '#ffffff',
  package: '#c792ff',
  namespace: '#ffffff',
  module: '#ffffff',
  class: '#c792ff',
  interface: '#c792ff',
  struct: '#c792ff',
  enum: '#c792ff',
  typeAlias: '#c792ff',
  function: '#00b7ff',
  method: '#00b7ff',
  constructor: '#00b7ff',
  property: '#00ff9c',
  field: '#00ff9c',
  variable: '#00ff9c',
  constant: '#ffd400',
  parameter: '#ffffff',
  test: '#ff6b81',
  externalPackage: '#e5e5e5',
  unknown: '#ffffff',
};

export function nodeColor(kind: CanonicalNodeKind, highContrast = false): string {
  if (highContrast) return HIGH_CONTRAST_NODE_COLOR_BY_KIND[kind] ?? HIGH_CONTRAST_DEFAULT_NODE_COLOR;
  return NODE_COLOR_BY_KIND[kind] ?? DEFAULT_NODE_COLOR;
}

// 01_product_requirements.md §접근성 "노드 종류는 아이콘, 모양, 텍스트를 함께 사용": color alone
// (already the case above) can't be the only cue, so every node kind also gets one of a small
// set of distinct marker shapes, drawn by GraphCanvas's custom nodeCanvasObject instead of
// react-force-graph-2d's default filled circle.
export type NodeShape = 'circle' | 'square' | 'diamond' | 'triangle' | 'hexagon';

const NODE_SHAPE_BY_KIND: Partial<Record<CanonicalNodeKind, NodeShape>> = {
  workspace: 'square',
  directory: 'square',
  file: 'square',
  package: 'diamond',
  namespace: 'diamond',
  module: 'diamond',
  externalPackage: 'diamond',
  class: 'triangle',
  interface: 'triangle',
  struct: 'triangle',
  enum: 'triangle',
  typeAlias: 'triangle',
  function: 'hexagon',
  method: 'hexagon',
  constructor: 'hexagon',
  test: 'hexagon',
  property: 'circle',
  field: 'circle',
  variable: 'circle',
  constant: 'circle',
  parameter: 'circle',
  unknown: 'circle',
};

export function nodeShape(kind: CanonicalNodeKind): NodeShape {
  return NODE_SHAPE_BY_KIND[kind] ?? 'circle';
}

// 01_product_requirements.md §접근성 "그래프 색상만으로 관계를 구분하지 않음": edge/relation kind
// also gets a distinct canvas line-dash pattern (undefined = solid), grouped by how "strong"/
// structural the relation is, so kind is still legible without color (e.g. a colorblind user or
// a printed/grayscale screenshot).
const EDGE_DASH_BY_KIND: Record<CanonicalEdgeKind, number[] | undefined> = {
  contains: undefined,
  dependsOn: undefined,
  calls: [6, 3],
  tests: [6, 3],
  references: [1, 3],
  reads: [1, 3],
  writes: [1, 3],
  inherits: [8, 3, 2, 3],
  implements: [8, 3, 2, 3],
  overrides: [8, 3, 2, 3],
  instantiates: [8, 3, 2, 3],
  returns: [8, 3, 2, 3],
  typeOf: [8, 3, 2, 3],
  imports: [10, 4],
  typeImports: [10, 4],
  aliases: [10, 4],
  unresolved: [1, 6],
};

export function linkDash(kind: CanonicalEdgeKind): number[] | undefined {
  return EDGE_DASH_BY_KIND[kind];
}

/** Full snapshot -> renderable form, with any previously-persisted layout positions applied. */
export function toRenderableGraph(
  snapshot: CanonicalGraphSnapshot,
  layout?: Readonly<Record<string, { x: number; y: number }>>
): RenderableGraph {
  return {
    nodes: snapshot.nodes.map((n) => ({ id: n.id, label: n.name, kind: n.kind, ...layout?.[n.id] })),
    links: snapshot.edges.map((e) => ({ id: e.id, source: e.sourceId, target: e.targetId, kind: e.kind })),
  };
}

const STRUCTURAL_KINDS: ReadonlySet<CanonicalNodeKind> = new Set(['file', 'directory', 'package']);

/**
 * 06_desktop_ui_ux.md §4 "Overview" mode: file/folder/package only, all symbols collapsed —
 * the default view before the user focuses a node, so a large workspace doesn't render
 * every symbol up front.
 */
export function toOverviewGraph(
  snapshot: CanonicalGraphSnapshot,
  layout?: Readonly<Record<string, { x: number; y: number }>>
): RenderableGraph {
  const structuralIds = new Set(snapshot.nodes.filter((n) => STRUCTURAL_KINDS.has(n.kind)).map((n) => n.id));
  return {
    nodes: snapshot.nodes
      .filter((n) => structuralIds.has(n.id))
      .map((n) => ({ id: n.id, label: n.name, kind: n.kind, ...layout?.[n.id] })),
    links: snapshot.edges
      .filter((e) => structuralIds.has(e.sourceId) && structuralIds.has(e.targetId))
      .map((e) => ({ id: e.id, source: e.sourceId, target: e.targetId, kind: e.kind })),
  };
}

/**
 * 04_graph_domain_model.md §8 / 09 "대규모 그래프 원칙": render a focus-node's N-hop
 * projection, never the whole graph, so large workspaces stay responsive.
 *
 * Takes an already-computed neighborhood (from `CanonicalGraphIndex.neighborhood`, run in
 * the main process — see apps/desktop/src/main/graph.ts) rather than a `CanonicalGraphIndex`
 * instance directly. `@product/graph-query` depends on `node:fs` (its `ProjectionCacheStore`
 * lives in the same compiled CJS module); a renderer-side import of it would either drag
 * Node built-ins into the browser bundle or hit the same CJS/ESM named-export bundling
 * failure already seen with `@product/settings`. Keeping this package free of any runtime
 * dependency on graph-query — type-level or otherwise — is deliberate.
 */
export function toRenderableNeighborhood(
  focusNode: CanonicalGraphNode,
  neighborhood: { nodes: readonly CanonicalGraphNode[]; edges: readonly CanonicalGraphEdge[] }
): RenderableGraph {
  return {
    nodes: [focusNode, ...neighborhood.nodes].map((n) => ({ id: n.id, label: n.name, kind: n.kind })),
    links: neighborhood.edges.map((e) => ({ id: e.id, source: e.sourceId, target: e.targetId, kind: e.kind })),
  };
}

/**
 * GOAL 8 "path mode": render only the nodes/edges that appear on at least one of the given
 * paths (as returned by `CanonicalGraphIndex.boundedPath`), deduped across paths so a node
 * shared by multiple paths is drawn once.
 */
export function toRenderablePaths(
  snapshot: CanonicalGraphSnapshot,
  paths: ReadonlyArray<{ nodeIds: readonly string[]; edgeIds: readonly string[] }>
): RenderableGraph {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  for (const path of paths) {
    for (const id of path.nodeIds) nodeIds.add(id);
    for (const id of path.edgeIds) edgeIds.add(id);
  }
  return {
    nodes: snapshot.nodes.filter((n) => nodeIds.has(n.id)).map((n) => ({ id: n.id, label: n.name, kind: n.kind })),
    links: snapshot.edges.filter((e) => edgeIds.has(e.id)).map((e) => ({ id: e.id, source: e.sourceId, target: e.targetId, kind: e.kind })),
  };
}

export type ZoomBand = 'far' | 'midFar' | 'mid' | 'near' | 'veryNear';

const ZOOM_BAND_ORDER: readonly ZoomBand[] = ['far', 'midFar', 'mid', 'near', 'veryNear'];

/** 06_desktop_ui_ux.md §5 zoom-level-of-detail table, expressed as force-graph zoom scale thresholds. */
export function zoomBandForScale(scale: number): ZoomBand {
  if (scale < 0.15) return 'far';
  if (scale < 0.4) return 'midFar';
  if (scale < 1) return 'mid';
  if (scale < 2.5) return 'near';
  return 'veryNear';
}

// Lower tier = shown starting at a more distant zoom band. Structural nodes (file/folder/
// package) are always visible; leaf symbol detail (variables, parameters) only appears once
// zoomed in close, per "label을 항상 렌더링하지 않는다" in the same section.
const LABEL_VISIBILITY_TIER: Partial<Record<CanonicalNodeKind, number>> = {
  file: 0,
  directory: 0,
  package: 0,
  namespace: 1,
  module: 1,
  class: 1,
  interface: 1,
  struct: 1,
  enum: 1,
  typeAlias: 2,
  function: 2,
  method: 2,
  constructor: 2,
  property: 2,
  field: 2,
  test: 2,
  externalPackage: 2,
  variable: 3,
  constant: 3,
  parameter: 3,
  unknown: 3,
};

export function isLabelVisible(kind: CanonicalNodeKind, band: ZoomBand): boolean {
  const tier = LABEL_VISIBILITY_TIER[kind] ?? 3;
  return tier <= ZOOM_BAND_ORDER.indexOf(band);
}

// GraphLayoutStore (layoutStore.ts) is deliberately NOT re-exported here: it uses
// `node:fs`/`node:path` and is main-process-only. Bundling it into this barrel pulled
// Node built-ins into the Vite renderer build via `@product/graph-renderer`'s CJS output
// (the same Rollup CJS/ESM named-export failure seen with `@product/settings`). Main-process
// code that needs it should import '@product/graph-renderer/dist/layoutStore' directly.
