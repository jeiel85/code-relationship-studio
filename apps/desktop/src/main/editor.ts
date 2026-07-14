import { ipcMain } from 'electron';
import { z } from 'zod';
import { readTextFile, writeTextFile, type FileReadResult, type DiskVersion } from '@product/file-operations';

const RelativeFilePathSchema = z.string().min(1);
const DiskVersionSchema = z.object({ size: z.number().int().nonnegative(), mtimeMs: z.number() });
const SaveFilePayloadSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  encoding: z.enum(['utf8', 'utf8-bom']),
  newline: z.enum(['lf', 'crlf']),
  expectedDiskVersion: DiskVersionSchema,
});

function parseIpcArg<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Invalid IPC payload: ${result.error.message}`);
  return result.data;
}

/** Read/save for the Monaco editor panel. All paths are resolved against the single open
 * workspace root, same boundary rules as file-operations' listDirectory. */
export class EditorController {
  constructor(private readonly getWorkspaceRoot: () => string | null) {}

  private requireWorkspaceRoot(): string {
    const root = this.getWorkspaceRoot();
    if (!root) throw new Error('No workspace is open');
    return root;
  }

  registerIpcHandlers(): void {
    ipcMain.handle('editor/readFile', (_event, relativeFilePath: unknown): FileReadResult =>
      readTextFile(this.requireWorkspaceRoot(), parseIpcArg(RelativeFilePathSchema, relativeFilePath))
    );

    ipcMain.handle('editor/saveFile', (_event, payload: unknown): DiskVersion => {
      const parsed = parseIpcArg(SaveFilePayloadSchema, payload);
      return writeTextFile(this.requireWorkspaceRoot(), parsed.path, {
        content: parsed.content,
        encoding: parsed.encoding,
        newline: parsed.newline,
        expectedDiskVersion: parsed.expectedDiskVersion,
      });
    });
  }
}
