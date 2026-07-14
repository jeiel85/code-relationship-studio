import { describe, expect, it } from 'vitest';
import { useNavigationSelection } from '../src/renderer/state/navigationSelection';

describe('useNavigationSelection.select', () => {
  it('remains callable across repeated calls (does not wipe its own action out of the store state)', () => {
    useNavigationSelection.getState().select({
      workspaceId: 'ws',
      nodeIds: ['a'],
      primaryNodeId: 'a',
      source: 'tree',
      revealMode: 'preview',
    });

    // A prior implementation used a full-state-replace `set(x, true)` that overwrote `select`
    // itself out of existence after the very first call — the second call below would throw
    // "select is not a function" (caught e2e by search-and-inspector.spec.ts's double-click
    // and graph-canvas.spec.ts's multi-selection tests).
    expect(() =>
      useNavigationSelection.getState().select({
        workspaceId: 'ws',
        nodeIds: ['b'],
        primaryNodeId: 'b',
        source: 'graph',
        revealMode: 'preview',
      })
    ).not.toThrow();

    expect(useNavigationSelection.getState().primaryNodeId).toBe('b');
    expect(typeof useNavigationSelection.getState().select).toBe('function');
  });

  it('clears a stale targetPosition from an earlier selection when the next one omits it', () => {
    useNavigationSelection.getState().select({
      workspaceId: 'ws',
      nodeIds: ['a'],
      primaryNodeId: 'a',
      source: 'search',
      revealMode: 'preview',
      targetPosition: { line: 3, column: 5 },
    });
    expect(useNavigationSelection.getState().targetPosition).toEqual({ line: 3, column: 5 });

    useNavigationSelection.getState().select({
      workspaceId: 'ws',
      nodeIds: ['b'],
      primaryNodeId: 'b',
      source: 'tree',
      revealMode: 'preview',
    });

    expect(useNavigationSelection.getState().targetPosition).toBeUndefined();
  });
});
