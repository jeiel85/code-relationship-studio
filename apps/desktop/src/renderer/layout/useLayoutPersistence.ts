import { useEffect, useRef, useState } from 'react';
// Type-only: @product/settings' runtime (AppUiStateStore, fs-backed) is main-process-only
// and must never be bundled into the renderer.
import type { AppUiState } from '@product/settings';

const SAVE_DEBOUNCE_MS = 300;
const FALLBACK_PANEL_SIZES = { left: 20, center: 55, right: 25 };

export function useLayoutPersistence(): {
  panelSizes: NonNullable<AppUiState['panelSizes']>;
  loaded: boolean;
  onLayoutChange: (sizes: number[]) => void;
} {
  const [panelSizes, setPanelSizes] = useState(FALLBACK_PANEL_SIZES);
  const [loaded, setLoaded] = useState(false);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let cancelled = false;
    window.product.ui.getState().then((state) => {
      if (cancelled) return;
      if (state.panelSizes) setPanelSizes(state.panelSizes);
      setLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  function onLayoutChange(sizes: number[]): void {
    const [left, center, right] = sizes;
    const next = { left, center, right };
    setPanelSizes(next);

    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(() => {
      void window.product.ui.savePanelSizes(next);
    }, SAVE_DEBOUNCE_MS);
  }

  return { panelSizes, loaded, onLayoutChange };
}
