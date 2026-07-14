import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchPalette } from '../state/searchPaletteStore';
import { useGraphStore } from '../state/graphStore';
import { useNavigationSelection } from '../state/navigationSelection';
import { useAccessibilityPrefs } from '../state/accessibilityStore';
import { fuzzySearch, type FuzzyCandidate, type FuzzyMatch } from '../search/fuzzyMatch';
import type { TextMatch } from '@product/search';

type QuickOpenTarget = { kind: 'file'; path: string } | { kind: 'symbol'; nodeId: string };

const TEXT_SEARCH_DEBOUNCE_MS = 150;

export function SearchPalette(): React.ReactElement | null {
  const isOpen = useSearchPalette((s) => s.isOpen);
  const mode = useSearchPalette((s) => s.mode);
  const close = useSearchPalette((s) => s.close);
  const select = useNavigationSelection((s) => s.select);
  const snapshot = useGraphStore((s) => s.snapshot);
  const uiScale = useAccessibilityPrefs((s) => s.uiScale);

  const [query, setQuery] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [textResults, setTextResults] = useState<TextMatch[]>([]);
  const [textTimedOut, setTextTimedOut] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    setTextResults([]);
    setTextTimedOut(false);
    if (mode === 'quickOpen') void window.product.search.listFiles(500).then(setFiles);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [isOpen, mode]);

  useEffect(() => {
    if (!isOpen || mode !== 'textSearch' || query.length === 0) {
      setTextResults([]);
      setTextTimedOut(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      void window.product.search.text(query, { maxResults: 200 }).then(({ matches, timedOut }) => {
        if (cancelled) return;
        setTextResults(matches);
        setTextTimedOut(timedOut);
        setActiveIndex(0);
      });
    }, TEXT_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, mode, query]);

  const quickOpenResults = useMemo<FuzzyMatch<QuickOpenTarget>[]>(() => {
    if (mode !== 'quickOpen') return [];
    const candidates: FuzzyCandidate<QuickOpenTarget>[] = [
      ...files.map((path) => ({ label: path, value: { kind: 'file' as const, path } })),
      ...(snapshot?.nodes ?? []).map((n) => ({ label: n.name, value: { kind: 'symbol' as const, nodeId: n.id } })),
    ];
    return query.length === 0 ? candidates.slice(0, 50).map((c) => ({ ...c, score: 0 })) : fuzzySearch(query, candidates, 50);
  }, [mode, files, snapshot, query]);

  if (!isOpen) return null;

  function selectQuickOpen(target: QuickOpenTarget): void {
    if (target.kind === 'file') {
      select({ workspaceId: snapshot?.workspaceId ?? '', nodeIds: [target.path], primaryNodeId: target.path, source: 'search', revealMode: 'preview' });
    } else {
      select({ workspaceId: snapshot?.workspaceId ?? '', nodeIds: [target.nodeId], primaryNodeId: target.nodeId, source: 'search', revealMode: 'preview' });
    }
    close();
  }

  function selectTextMatch(match: TextMatch): void {
    select({
      workspaceId: snapshot?.workspaceId ?? '',
      nodeIds: [match.path],
      primaryNodeId: match.path,
      source: 'search',
      revealMode: 'preview',
      targetPosition: { line: match.line, column: match.column },
    });
    close();
  }

  const resultCount = mode === 'quickOpen' ? quickOpenResults.length : textResults.length;

  function handleKeyDown(e: React.KeyboardEvent): void {
    if (e.key === 'Escape') {
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, resultCount - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      if (mode === 'quickOpen') {
        const item = quickOpenResults[activeIndex];
        if (item) selectQuickOpen(item.value);
      } else {
        const item = textResults[activeIndex];
        if (item) selectTextMatch(item);
      }
    }
  }

  const activeResultId = resultCount > 0 ? `search-result-${activeIndex}` : undefined;

  return (
    <div
      data-testid="search-palette"
      style={{ position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex', justifyContent: 'center', paddingTop: 80, zIndex: 100 }}
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'quickOpen' ? '빠른 열기' : '전체 텍스트 검색'}
        style={{
          background: 'var(--crs-bg-elevated)',
          color: 'var(--crs-fg)',
          width: 480,
          maxHeight: 400,
          borderRadius: 8,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          fontSize: 13 * uiScale,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          data-testid="search-palette-input"
          role="combobox"
          aria-expanded="true"
          aria-controls="search-results-listbox"
          aria-activedescendant={activeResultId}
          aria-autocomplete="list"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={mode === 'quickOpen' ? '파일/심볼 이름으로 이동 (Ctrl+P)' : '전체 텍스트 검색 (Ctrl+Shift+F)'}
          style={{ padding: 8, border: 'none', outline: 'none', background: 'var(--crs-input-bg)', color: 'var(--crs-fg)', fontSize: 'inherit' }}
        />
        {textTimedOut && (
          <div data-testid="search-timed-out" style={{ padding: 8, color: 'var(--crs-error)' }}>
            검색 시간 초과 — 결과가 일부만 표시될 수 있습니다.
          </div>
        )}
        <div id="search-results-listbox" role="listbox" aria-label="검색 결과" style={{ overflowY: 'auto' }} data-testid="search-results">
          {mode === 'quickOpen'
            ? quickOpenResults.map((item, index) => (
                <div
                  key={item.value.kind === 'file' ? `file:${item.value.path}` : `symbol:${item.value.nodeId}`}
                  id={`search-result-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  data-testid="search-result-item"
                  onClick={() => selectQuickOpen(item.value)}
                  style={{ padding: '4px 8px', background: index === activeIndex ? 'var(--crs-border)' : undefined, cursor: 'pointer' }}
                >
                  {item.value.kind === 'symbol' ? '# ' : ''}
                  {item.label}
                </div>
              ))
            : textResults.map((match, index) => (
                <div
                  key={`${match.path}:${match.line}:${match.column}`}
                  id={`search-result-${index}`}
                  role="option"
                  aria-selected={index === activeIndex}
                  data-testid="search-result-item"
                  onClick={() => selectTextMatch(match)}
                  style={{ padding: '4px 8px', background: index === activeIndex ? 'var(--crs-border)' : undefined, cursor: 'pointer' }}
                >
                  <div style={{ fontSize: 11 * uiScale, opacity: 0.7 }}>
                    {match.path}:{match.line + 1}
                  </div>
                  <div>{match.lineText}</div>
                </div>
              ))}
        </div>
      </div>
    </div>
  );
}
