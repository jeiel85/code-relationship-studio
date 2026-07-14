import { useCallback, useEffect, useState } from 'react';

/**
 * A plain `useRef` + `useEffect(..., [])` only observes whatever `ref.current` was at
 * mount time. Here the measured node is rendered conditionally (nothing → tree), so the
 * DOM element doesn't exist yet on first mount and the effect would silently keep
 * observing `null` forever. A callback ref re-fires exactly when the node is
 * attached/detached, which is what triggering the observer setup correctly requires.
 */
export function useElementSize<T extends HTMLElement>(): [(node: T | null) => void, { width: number; height: number }] {
  const [node, setNode] = useState<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  const setRef = useCallback((next: T | null) => setNode(next), []);

  useEffect(() => {
    if (!node) return;

    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [node]);

  return [setRef, size];
}
