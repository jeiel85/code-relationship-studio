import * as crypto from 'node:crypto';
import type { CanonicalGraphNode, CanonicalGraphEdge } from '@product/graph-domain';
import type { PluginAnalysisResult } from '@product/plugin-contract';

function makeNodeId(workspaceId: string, pluginId: string, localId: string): string {
  return crypto.createHash('sha256').update(`${workspaceId}:${pluginId}:${localId}`).digest('hex').slice(0, 24);
}

function makeEdgeId(workspaceId: string, pluginId: string, index: number): string {
  return crypto.createHash('sha256').update(`${workspaceId}:${pluginId}:edge:${index}`).digest('hex').slice(0, 16);
}

export interface MappedPluginGraph {
  nodes: CanonicalGraphNode[];
  edges: CanonicalGraphEdge[];
}

/**
 * Product Plugin API adapter layer (08_plugin_and_extension_model.md §6): hashes a plugin's
 * plugin-local ids into real canonical ids, exactly mirroring how `@product/codegraphy-adapter`
 * hashes upstream's raw ids (04_graph_domain_model.md §6) — kept in one place so no plugin
 * author has to reimplement id-hashing themselves.
 *
 * Scope note: a relation whose target never resolved to a real emitted symbol (`toId` absent,
 * or pointing at an id no symbol was emitted for) is DROPPED here, not synthesized into a
 * placeholder node the way `@product/codegraphy-adapter` does for an unresolved external
 * package (GOAL 9) — VB6 has no equivalent "this is a real, nameable external thing" concept
 * (an unresolved VB6 identifier could be a typo, a COM object, or a control we didn't parse).
 * Documented as a known limitation rather than silently faked; see PROGRESS.md GOAL 10 notes.
 */
export function mapPluginResultToCanonicalGraph(workspaceId: string, pluginId: string, result: PluginAnalysisResult): MappedPluginGraph {
  const canonicalIdByLocalId = new Map<string, string>();
  for (const symbol of result.symbols) {
    canonicalIdByLocalId.set(symbol.id, makeNodeId(workspaceId, pluginId, symbol.id));
  }

  const nodes: CanonicalGraphNode[] = result.symbols.map((symbol) => ({
    id: canonicalIdByLocalId.get(symbol.id)!,
    kind: symbol.kind,
    name: symbol.name,
    qualifiedName: symbol.id,
    language: symbol.language,
    location: symbol.location,
    parentId: symbol.parentId ? canonicalIdByLocalId.get(symbol.parentId) : undefined,
    sourceIds: [{ provider: pluginId, id: symbol.id }],
    metadata: symbol.metadata ?? {},
  }));

  const edges: CanonicalGraphEdge[] = [];
  result.relations.forEach((relation, index) => {
    const sourceId = canonicalIdByLocalId.get(relation.fromId);
    const targetId = relation.toId ? canonicalIdByLocalId.get(relation.toId) : undefined;
    if (!sourceId || !targetId) return;

    const edgeId = makeEdgeId(workspaceId, pluginId, index);
    edges.push({
      id: edgeId,
      kind: relation.kind,
      sourceId,
      targetId,
      direction: 'directed',
      confidence: { status: relation.status, reasonCode: relation.reasonCode },
      evidence: relation.source
        ? [
            {
              id: `${edgeId}:0`,
              analyzerId: pluginId,
              source: relation.source,
              expression: relation.expression,
              resolutionReason: relation.reasonCode,
            },
          ]
        : [],
      rawKind: relation.reasonCode,
      metadata: {},
    });
  });

  return { nodes, edges };
}
