import React from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { CodeEditor } from './CodeEditor';
import { RelationInspector } from './RelationInspector';

const RESIZE_HANDLE_STYLE: React.CSSProperties = {
  height: 4,
  cursor: 'row-resize',
  background: 'var(--crs-border)',
};

/** GOAL 8: the right-hand column now stacks the editor above the relation inspector so
 * selecting a graph edge shows its detail without giving up the editor panel. */
export function EditorAndInspector(): React.ReactElement {
  return (
    <PanelGroup direction="vertical" style={{ height: '100%' }}>
      <Panel defaultSize={70} minSize={20} data-testid="panel-editor">
        <CodeEditor />
      </Panel>
      <PanelResizeHandle data-testid="resize-handle-editor-inspector" style={RESIZE_HANDLE_STYLE} />
      <Panel defaultSize={30} minSize={15} data-testid="panel-relation-inspector">
        <RelationInspector />
      </Panel>
    </PanelGroup>
  );
}
