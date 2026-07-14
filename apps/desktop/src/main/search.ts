import { ipcMain } from 'electron';
import { z } from 'zod';
import { RipgrepSearch, SearchTimeoutError, type TextMatch } from '@product/search';

const QuickOpenArgsSchema = z.object({ maxResults: z.number().int().positive().max(1000).optional() });
const SearchTextArgsSchema = z.object({
  pattern: z.string().min(1),
  caseSensitive: z.boolean().optional(),
  regex: z.boolean().optional(),
  maxResults: z.number().int().positive().max(1000).optional(),
});

function parseIpcArg<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Invalid IPC payload: ${result.error.message}`);
  return result.data;
}

const SEARCH_TIMEOUT_MS = 5000;

/** Quick-open file listing and full-text search, both backed by the bundled ripgrep
 * binary (03_system_architecture.md tech stack: "Text search: bundled ripgrep"). */
export class SearchController {
  private readonly ripgrep = new RipgrepSearch();

  constructor(private readonly getWorkspaceRoot: () => string | null) {}

  private requireWorkspaceRoot(): string {
    const root = this.getWorkspaceRoot();
    if (!root) throw new Error('No workspace is open');
    return root;
  }

  registerIpcHandlers(): void {
    ipcMain.handle('search/listFiles', (_event, args: unknown) => {
      const { maxResults } = parseIpcArg(QuickOpenArgsSchema, args ?? {});
      return this.ripgrep.listFiles(this.requireWorkspaceRoot(), { maxResults, timeoutMs: SEARCH_TIMEOUT_MS });
    });

    ipcMain.handle('search/text', async (_event, args: unknown): Promise<TextMatch[] | { timedOut: true }> => {
      const { pattern, caseSensitive, regex, maxResults } = parseIpcArg(SearchTextArgsSchema, args);
      try {
        return await this.ripgrep.searchText(this.requireWorkspaceRoot(), pattern, {
          caseSensitive,
          regex,
          maxResults,
          timeoutMs: SEARCH_TIMEOUT_MS,
        });
      } catch (error) {
        if (error instanceof SearchTimeoutError) return { timedOut: true };
        throw error;
      }
    });
  }
}
