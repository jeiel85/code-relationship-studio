import React from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { useLayoutPersistence } from './useLayoutPersistence';

export interface ThreePanelLayoutProps {
  left: React.ReactNode;
  center: React.ReactNode;
  right: React.ReactNode;
}

const RESIZE_HANDLE_STYLE: React.CSSProperties = {
  width: 4,
  cursor: 'col-resize',
  background: 'var(--crs-border)',
};

export function ThreePanelLayout({ left, center, right }: ThreePanelLayoutProps): React.ReactElement {
  const { panelSizes, onLayoutChange } = useLayoutPersistence();

  return (
    <PanelGroup direction="horizontal" onLayout={onLayoutChange} style={{ height: '100%' }}>
      <Panel defaultSize={panelSizes.left} minSize={10} order={1} data-testid="panel-left">
        {left}
      </Panel>
      <PanelResizeHandle data-testid="resize-handle-1" style={RESIZE_HANDLE_STYLE} />
      <Panel defaultSize={panelSizes.center} minSize={20} order={2} data-testid="panel-center">
        {center}
      </Panel>
      <PanelResizeHandle data-testid="resize-handle-2" style={RESIZE_HANDLE_STYLE} />
      <Panel defaultSize={panelSizes.right} minSize={10} order={3} data-testid="panel-right">
        {right}
      </Panel>
    </PanelGroup>
  );
}
