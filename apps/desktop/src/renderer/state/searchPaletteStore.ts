import { create } from 'zustand';

export type SearchPaletteMode = 'quickOpen' | 'textSearch';

interface SearchPaletteState {
  isOpen: boolean;
  mode: SearchPaletteMode;
  open: (mode: SearchPaletteMode) => void;
  close: () => void;
}

export const useSearchPalette = create<SearchPaletteState>((set) => ({
  isOpen: false,
  mode: 'quickOpen',
  open: (mode) => set({ isOpen: true, mode }),
  close: () => set({ isOpen: false }),
}));
