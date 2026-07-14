import { create } from 'zustand';

/**
 * GOAL 11 accessibility (01_product_requirements.md §접근성 "고대비 테마 지원" / "줌과 글꼴 크기
 * 독립 조절"). `uiScale` scales the non-graph chrome (file tree, editor tabs, search palette)
 * independently of the graph canvas's own mouse-wheel zoom — see App.tsx for how the two stay
 * decoupled.
 */
export type UiTheme = 'dark' | 'highContrast';

const MIN_UI_SCALE = 0.75;
const MAX_UI_SCALE = 2;
const UI_SCALE_STEP = 0.1;

function clampScale(value: number): number {
  return Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, Math.round(value * 100) / 100));
}

interface AccessibilityState {
  theme: UiTheme;
  uiScale: number;
  loaded: boolean;
  setLoaded: (theme: UiTheme, uiScale: number) => void;
  setTheme: (theme: UiTheme) => void;
  increaseScale: () => void;
  decreaseScale: () => void;
  resetScale: () => void;
}

export const useAccessibilityPrefs = create<AccessibilityState>((set, get) => ({
  theme: 'dark',
  uiScale: 1,
  loaded: false,
  setLoaded: (theme, uiScale) => set({ theme, uiScale, loaded: true }),
  setTheme: (theme) => set({ theme }),
  increaseScale: () => set({ uiScale: clampScale(get().uiScale + UI_SCALE_STEP) }),
  decreaseScale: () => set({ uiScale: clampScale(get().uiScale - UI_SCALE_STEP) }),
  resetScale: () => set({ uiScale: 1 }),
}));
