import { describe, expect, it } from 'vitest';
import { fuzzyScore, fuzzySearch } from '../src/renderer/search/fuzzyMatch';

describe('fuzzyScore', () => {
  it('ranks an exact match highest, then prefix, then substring, then subsequence', () => {
    const exact = fuzzyScore('app', 'app')!;
    const prefix = fuzzyScore('app', 'app.ts')!;
    const substring = fuzzyScore('app', 'src/app.ts')!;
    const subsequence = fuzzyScore('act', 'app-controller.ts')!;

    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(substring);
    expect(substring).toBeGreaterThan(subsequence);
  });

  it('returns null when the query characters do not appear in order', () => {
    expect(fuzzyScore('zzz', 'app.ts')).toBeNull();
    expect(fuzzyScore('ts.app', 'app.ts')).toBeNull();
  });

  it('is case-insensitive', () => {
    expect(fuzzyScore('APP', 'app.ts')).not.toBeNull();
    expect(fuzzyScore('app', 'APP.TS')).not.toBeNull();
  });
});

describe('fuzzySearch', () => {
  it('sorts candidates by score and caps at maxResults', () => {
    const candidates = [
      { label: 'src/other.ts', value: 'other' },
      { label: 'src/app.ts', value: 'app' },
      { label: 'app', value: 'exact' },
    ];
    const results = fuzzySearch('app', candidates, 2);

    expect(results).toHaveLength(2);
    expect(results[0].value).toBe('exact');
  });

  it('excludes candidates that do not match at all', () => {
    const candidates = [
      { label: 'app.ts', value: 'a' },
      { label: 'zzz.ts', value: 'b' },
    ];
    const results = fuzzySearch('app', candidates);
    expect(results.map((r) => r.value)).toEqual(['a']);
  });
});
