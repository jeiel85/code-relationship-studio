import { ipcMain, app } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { z } from 'zod';
import { computeWorkspaceId } from '@product/codegraphy-adapter';

const JournalEntryInputSchema = z.object({
  path: z.string().min(1),
  content: z.string(),
  encoding: z.enum(['utf8', 'utf8-bom']),
  newline: z.enum(['lf', 'crlf']),
});
const SaveJournalArgsSchema = z.object({ workspaceRoot: z.string().min(1), entry: JournalEntryInputSchema });
const WorkspaceRootArgsSchema = z.object({ workspaceRoot: z.string().min(1) });
const ClearJournalArgsSchema = z.object({ workspaceRoot: z.string().min(1), path: z.string().min(1) });

function parseIpcArg<T>(schema: z.ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new Error(`Invalid IPC payload: ${result.error.message}`);
  return result.data;
}

export interface JournalEntry {
  path: string;
  content: string;
  encoding: 'utf8' | 'utf8-bom';
  newline: 'lf' | 'crlf';
  savedAt: string;
}

/**
 * 03_system_architecture.md §6 "renderer crash: dirty buffer 복구 journal 사용" /
 * 13_acceptance_criteria.md D "앱 crash 후 dirty buffer recovery가 가능하다". One JSON file per
 * workspace under userData — never inside the workspace itself, consistent with
 * 12_risks_and_mitigations.md R-14's "product cache는 app data가 기본" intent — holding the
 * last-known unsaved content per open file. The renderer writes to this on a debounce while
 * editing and clears an entry on a real save or an explicit tab close, so only content actually
 * lost to a crash (never cleanly closed) is still here on the next launch.
 */
export class CrashRecoveryController {
  private readonly journalDir: string;

  constructor(journalDir: string = path.join(app.getPath('userData'), 'crash-recovery')) {
    this.journalDir = journalDir;
    fs.mkdirSync(this.journalDir, { recursive: true });
  }

  private journalPath(workspaceRoot: string): string {
    return path.join(this.journalDir, `${computeWorkspaceId(workspaceRoot)}.json`);
  }

  private readJournal(workspaceRoot: string): Record<string, JournalEntry> {
    try {
      const raw = fs.readFileSync(this.journalPath(workspaceRoot), 'utf8');
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, JournalEntry>) : {};
    } catch {
      // Missing file (first run) or corrupt journal -- either way, start from empty rather
      // than throwing; a crash-recovery journal must never itself become a source of crashes.
      return {};
    }
  }

  private writeJournal(workspaceRoot: string, journal: Record<string, JournalEntry>): void {
    fs.writeFileSync(this.journalPath(workspaceRoot), JSON.stringify(journal), 'utf8');
  }

  registerIpcHandlers(): void {
    ipcMain.handle('editor/journal/save', (_event, args: unknown): void => {
      const { workspaceRoot, entry } = parseIpcArg(SaveJournalArgsSchema, args);
      const journal = this.readJournal(workspaceRoot);
      journal[entry.path] = { ...entry, savedAt: new Date().toISOString() };
      this.writeJournal(workspaceRoot, journal);
    });

    ipcMain.handle('editor/journal/clear', (_event, args: unknown): void => {
      const { workspaceRoot, path: relativePath } = parseIpcArg(ClearJournalArgsSchema, args);
      const journal = this.readJournal(workspaceRoot);
      delete journal[relativePath];
      this.writeJournal(workspaceRoot, journal);
    });

    ipcMain.handle('editor/journal/list', (_event, args: unknown): JournalEntry[] => {
      const { workspaceRoot } = parseIpcArg(WorkspaceRootArgsSchema, args);
      return Object.values(this.readJournal(workspaceRoot));
    });
  }
}
