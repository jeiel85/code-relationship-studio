import type { UiTheme } from './state/accessibilityStore';

/**
 * GOAL 11 accessibility (01_product_requirements.md §접근성 "고대비 테마 지원"). Two CSS custom
 * property sets applied to `document.documentElement`; the app root (App.tsx) reads `--crs-bg`/
 * `--crs-fg` for its own background/color, and since `background` isn't inherited but no panel
 * sets its own, every panel shows the root's background through automatically -- one place to
 * change, not one per component. `color` IS inherited, so text follows the same way unless a
 * component sets its own explicit color (a few accent colors intentionally still do).
 */
const DARK_THEME = {
  '--crs-bg': '#111827',
  '--crs-bg-elevated': '#1f2937',
  '--crs-input-bg': '#111827',
  '--crs-fg': '#e5e7eb',
  '--crs-border': '#374151',
  '--crs-focus': '#facc15',
  '--crs-error': '#f87171',
  '--crs-link': '#38bdf8',
} as const;

// Near-maximum contrast pairing (pure black / pure white) plus a highly visible focus ring,
// instead of a uniform filter over the normal palette -- a filter can't guarantee the pairwise
// contrast ratio a "high contrast" mode is supposed to provide.
const HIGH_CONTRAST_THEME = {
  '--crs-bg': '#000000',
  '--crs-bg-elevated': '#0a0a0a',
  '--crs-input-bg': '#000000',
  '--crs-fg': '#ffffff',
  '--crs-border': '#ffffff',
  '--crs-focus': '#ffd400',
  // Same hex as DARK_THEME -- both already clear WCAG AA (>=4.5:1) against black and
  // against #111827 (verified: #f87171 ~7.6:1/6.4:1, #38bdf8 ~9.8:1/8.3:1), so no separate
  // high-contrast variant is needed for these two.
  '--crs-error': '#f87171',
  '--crs-link': '#38bdf8',
} as const;

export function applyTheme(theme: UiTheme): void {
  const vars = theme === 'highContrast' ? HIGH_CONTRAST_THEME : DARK_THEME;
  const root = document.documentElement;
  for (const [key, value] of Object.entries(vars)) root.style.setProperty(key, value);
}

/** GraphCanvas draws node labels/selection highlight directly on a <canvas>, which can't read
 * CSS custom properties -- these mirror the same two palettes as plain JS color constants. */
export function graphAccentColors(theme: UiTheme): { label: string; selected: string } {
  return theme === 'highContrast' ? { label: '#ffffff', selected: '#ffd400' } : { label: '#e5e7eb', selected: '#facc15' };
}
