/**
 * Lightweight fuzzy scorer for quick-open (Ctrl+P): ranks candidates by how well `query`
 * matches, favoring exact/prefix/substring matches over a loose in-order subsequence match.
 * Pure and renderer-local — quick-open has no need for the ripgrep-backed main-process
 * round trip once the candidate list (files + symbol names) is already in memory.
 */
export function fuzzyScore(query: string, candidate: string): number | null {
  if (query.length === 0) return 0;

  const q = query.toLowerCase();
  const c = candidate.toLowerCase();

  if (c === q) return 1000;
  if (c.startsWith(q)) return 900 - c.length;
  const substringIndex = c.indexOf(q);
  if (substringIndex >= 0) return 700 - substringIndex - c.length * 0.1;

  // in-order subsequence match (e.g. "cgcv" matches "CanonicalGraphCanvas")
  let qi = 0;
  let firstMatchIndex = -1;
  let lastMatchIndex = -1;
  for (let ci = 0; ci < c.length && qi < q.length; ci++) {
    if (c[ci] === q[qi]) {
      if (firstMatchIndex === -1) firstMatchIndex = ci;
      lastMatchIndex = ci;
      qi++;
    }
  }
  if (qi < q.length) return null; // not all query characters found in order

  const span = lastMatchIndex - firstMatchIndex + 1;
  return 400 - span - firstMatchIndex * 0.1;
}

export interface FuzzyCandidate<T> {
  label: string;
  value: T;
}

export interface FuzzyMatch<T> {
  label: string;
  value: T;
  score: number;
}

export function fuzzySearch<T>(query: string, candidates: readonly FuzzyCandidate<T>[], maxResults = 50): FuzzyMatch<T>[] {
  const scored: FuzzyMatch<T>[] = [];
  for (const candidate of candidates) {
    const score = fuzzyScore(query, candidate.label);
    if (score !== null) scored.push({ label: candidate.label, value: candidate.value, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, maxResults);
}
