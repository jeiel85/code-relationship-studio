import React from 'react';
import { useSelectedEdge } from '../state/selectedEdgeStore';
import { useGraphStore } from '../state/graphStore';
import { useNavigationSelection } from '../state/navigationSelection';
import { useAccessibilityPrefs } from '../state/accessibilityStore';
import type { RelationEvidence, ResolutionStatus } from '@product/graph-domain';

// 04_graph_domain_model.md §4 UI rule: never distinguish status by color alone — each
// gets its own label/marker too.
const STATUS_LABEL: Record<ResolutionStatus, string> = {
  exact: '정확(exact)',
  inferred: '추론(inferred)',
  heuristic: '휴리스틱(heuristic) ⚠',
  ambiguous: '모호(ambiguous) — 후보 다수',
  unresolved: '미해결(unresolved)',
};

const STATUS_COLOR: Record<ResolutionStatus, string> = {
  exact: '#34d399',
  inferred: '#60a5fa',
  heuristic: '#f59e0b',
  ambiguous: '#f97316',
  unresolved: '#9ca3af',
};

export function RelationInspector(): React.ReactElement {
  const selectedEdgeId = useSelectedEdge((s) => s.selectedEdgeId);
  const snapshot = useGraphStore((s) => s.snapshot);
  const select = useNavigationSelection((s) => s.select);
  const uiScale = useAccessibilityPrefs((s) => s.uiScale);

  const edge = selectedEdgeId ? snapshot?.edges.find((e) => e.id === selectedEdgeId) : undefined;
  const sourceNode = edge ? snapshot?.nodes.find((n) => n.id === edge.sourceId) : undefined;
  const targetNode = edge ? snapshot?.nodes.find((n) => n.id === edge.targetId) : undefined;

  function revealEvidence(evidence: RelationEvidence, useTarget: boolean): void {
    const range = useTarget ? evidence.target : evidence.source;
    if (!range) return;
    select({
      workspaceId: snapshot?.workspaceId ?? '',
      nodeIds: [range.path],
      primaryNodeId: range.path,
      source: 'search',
      revealMode: 'preview',
      targetPosition: { line: range.start.line, column: range.start.column },
    });
  }

  if (!edge) {
    return (
      <div data-testid="relation-inspector" style={{ padding: 8, height: '100%', overflow: 'auto' }}>
        <div style={{ fontWeight: 'bold' }}>RELATION DETAILS</div>
        <div style={{ opacity: 0.7 }}>그래프에서 관계(edge)를 선택하면 상세 정보가 표시됩니다.</div>
      </div>
    );
  }

  return (
    <div data-testid="relation-inspector" style={{ padding: 8, height: '100%', overflow: 'auto' }}>
      <div style={{ fontWeight: 'bold' }}>RELATION DETAILS</div>
      <div>
        <strong>{sourceNode?.name ?? edge.sourceId}</strong> —{edge.kind}→ <strong>{targetNode?.name ?? edge.targetId}</strong>
      </div>
      <div
        data-testid="relation-confidence-status"
        data-status={edge.confidence.status}
        style={{ color: STATUS_COLOR[edge.confidence.status], fontWeight: 'bold', marginTop: 4 }}
      >
        {STATUS_LABEL[edge.confidence.status]}
      </div>
      <div style={{ opacity: 0.7, fontSize: 12 * uiScale }}>reason: {edge.confidence.reasonCode}</div>
      {edge.rawKind && <div style={{ opacity: 0.7, fontSize: 12 * uiScale }}>raw kind: {edge.rawKind}</div>}

      <div style={{ marginTop: 8, fontWeight: 'bold' }}>Evidence ({edge.evidence.length})</div>
      {edge.evidence.length === 0 && <div style={{ opacity: 0.7 }}>이 관계에 대한 소스 근거가 없습니다.</div>}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {edge.evidence.map((evidence) => (
          <li key={evidence.id} data-testid={`evidence-${evidence.id}`} style={{ marginBottom: 4 }}>
            <div style={{ opacity: 0.7, fontSize: 11 * uiScale }}>{evidence.analyzerId}</div>
            <div
              data-testid={`evidence-source-${evidence.id}`}
              role="button"
              tabIndex={0}
              style={{ cursor: 'pointer', color: 'var(--crs-link)' }}
              onClick={() => revealEvidence(evidence, false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  revealEvidence(evidence, false);
                }
              }}
            >
              {evidence.source.path}:{evidence.source.start.line + 1}
            </div>
            {evidence.target && (
              <div
                data-testid={`evidence-target-${evidence.id}`}
                role="button"
                tabIndex={0}
                style={{ cursor: 'pointer', color: 'var(--crs-link)' }}
                onClick={() => revealEvidence(evidence, true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    revealEvidence(evidence, true);
                  }
                }}
              >
                → {evidence.target.path}:{evidence.target.start.line + 1}
              </div>
            )}
            {evidence.expression && <div style={{ fontFamily: 'monospace', fontSize: 12 * uiScale }}>{evidence.expression}</div>}
          </li>
        ))}
      </ul>
    </div>
  );
}
