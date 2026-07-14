import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fixtures under fixtures/ deliberately include a real "*.test.ts" file (the "test-to-
    // production relation" construct required by 05_indexing_and_language_analysis.md §5) —
    // that file is analyzed BY the adapter, not run BY vitest, so test discovery must stay
    // scoped to this package's own test/ directory.
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
