export type WorkspaceEntryKind = 'file' | 'directory';

export interface WorkspaceEntry {
  /** workspace-root-relative, posix separators (never a raw OS path). */
  path: string;
  name: string;
  kind: WorkspaceEntryKind;
  language?: string;
  gitIgnored: boolean;
}

export interface DirectoryListing {
  /** '' for the workspace root itself. */
  path: string;
  entries: WorkspaceEntry[];
}

/** 06_desktop_ui_ux.md §6: single source of truth for cross-panel selection (tree/graph/editor). */
export interface NavigationSelection {
  workspaceId: string;
  nodeIds: string[];
  primaryNodeId?: string;
  source: 'tree' | 'graph' | 'editor' | 'search' | 'history';
  revealMode: 'none' | 'preview' | 'pinned';
  navigationTransactionId: string;
  /** GOAL 8: an exact position to reveal (e.g. a ripgrep text-search hit, or evidence-view
   * "jump to source range") that isn't derivable from a canonical graph node's `location`. */
  targetPosition?: { line: number; column: number };
}

const LANGUAGE_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['.ts', 'typescript'],
  ['.tsx', 'typescript'],
  ['.mts', 'typescript'],
  ['.cts', 'typescript'],
  ['.js', 'javascript'],
  ['.jsx', 'javascript'],
  ['.mjs', 'javascript'],
  ['.cjs', 'javascript'],
  ['.cs', 'csharp'],
  ['.py', 'python'],
  ['.pyi', 'python'],
  ['.kt', 'kotlin'],
  ['.kts', 'kotlin'],
  ['.java', 'java'],
  ['.go', 'go'],
  ['.rs', 'rust'],
  ['.rb', 'ruby'],
  ['.php', 'php'],
  ['.c', 'c'],
  ['.h', 'c'],
  ['.cpp', 'cpp'],
  ['.hpp', 'cpp'],
  ['.cc', 'cpp'],
  ['.swift', 'swift'],
  ['.dart', 'dart'],
  ['.scala', 'scala'],
  ['.lua', 'lua'],
  ['.m', 'objective-c'],
  ['.mm', 'objective-c'],
  ['.hs', 'haskell'],
  ['.pas', 'pascal'],
  ['.md', 'markdown'],
  ['.json', 'json'],
  ['.yml', 'yaml'],
  ['.yaml', 'yaml'],
]);

export function inferLanguageFromPath(fileName: string): string | undefined {
  const dotIndex = fileName.lastIndexOf('.');
  if (dotIndex <= 0) return undefined;
  return LANGUAGE_BY_EXTENSION.get(fileName.slice(dotIndex).toLowerCase());
}

export type LanguageCertificationStatus = 'certified' | 'experimental';

/**
 * GOAL 9 (05_indexing_and_language_analysis.md §5): reflects the ACTUAL measured outcome of
 * running `@product/language-certification`'s real fixtures against `@product/codegraphy-adapter`
 * — see LANGUAGE_CERTIFICATION_REPORT.md (repo root) and PROGRESS.md's GOAL 9 notes for the
 * full methodology and per-language findings. Not a copy of the design doc's aspirational tier
 * list: "Tier 2 Certified" there names languages PLANNED for certification after passing the
 * same fixture criteria as Tier 1 (05:112-114) — none of Tier 2 has actually been run yet, so
 * every language here defaults to 'experimental' except the four Tier 1 languages that were
 * actually evaluated this session, and even two of THOSE (Kotlin, Python) failed their gates.
 * Update this map only after re-running the real fixtures, never by hand-editing an aspiration.
 */
const LANGUAGE_CERTIFICATION_STATUS: ReadonlyMap<string, LanguageCertificationStatus> = new Map([
  ['typescript', 'certified'],
  ['javascript', 'certified'],
  ['csharp', 'certified'],
  ['kotlin', 'experimental'],
  ['python', 'experimental'],
]);

/**
 * `undefined` only for "not a programming language at all" (no extension match, or a
 * non-code type like markdown/json/yaml) — the UI should show no badge there. Any recognized
 * programming language not in the certified set (java, go, rust, c, ruby, ...) defaults to
 * 'experimental', since "not proven to pass Tier 1's fixture gates" is the honest default,
 * not a guess.
 */
export function getLanguageCertificationStatus(language: string | undefined): LanguageCertificationStatus | undefined {
  if (!language) return undefined;
  return LANGUAGE_CERTIFICATION_STATUS.get(language) ?? 'experimental';
}

export function sortWorkspaceEntries(entries: readonly WorkspaceEntry[]): WorkspaceEntry[] {
  return [...entries].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });
}
