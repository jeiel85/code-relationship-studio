import { describe, expect, it } from 'vitest';
import { inferLanguageFromPath, sortWorkspaceEntries, getLanguageCertificationStatus, type WorkspaceEntry } from '../src/index';

describe('inferLanguageFromPath', () => {
  it('maps known extensions to a language id', () => {
    expect(inferLanguageFromPath('App.tsx')).toBe('typescript');
    expect(inferLanguageFromPath('main.py')).toBe('python');
    expect(inferLanguageFromPath('Program.cs')).toBe('csharp');
  });

  it('returns undefined for unknown or missing extensions', () => {
    expect(inferLanguageFromPath('LICENSE')).toBeUndefined();
    expect(inferLanguageFromPath('README.xyz')).toBeUndefined();
  });

  it('does not treat a leading dot (dotfile) as an extension', () => {
    expect(inferLanguageFromPath('.gitignore')).toBeUndefined();
  });
});

describe('getLanguageCertificationStatus', () => {
  it('marks the Tier 1 languages that actually passed their real fixture run as certified (GOAL 9)', () => {
    expect(getLanguageCertificationStatus('typescript')).toBe('certified');
    expect(getLanguageCertificationStatus('javascript')).toBe('certified');
    expect(getLanguageCertificationStatus('csharp')).toBe('certified');
  });

  it('marks Tier 1 languages that failed their real fixture run as experimental, not certified', () => {
    expect(getLanguageCertificationStatus('kotlin')).toBe('experimental');
    expect(getLanguageCertificationStatus('python')).toBe('experimental');
  });

  it('defaults an unevaluated-but-real language to experimental rather than guessing certified', () => {
    expect(getLanguageCertificationStatus('java')).toBe('experimental');
    expect(getLanguageCertificationStatus('rust')).toBe('experimental');
  });

  it('shows no badge at all for a non-language / unrecognized file type', () => {
    expect(getLanguageCertificationStatus(undefined)).toBeUndefined();
  });
});

describe('sortWorkspaceEntries', () => {
  it('places directories before files, then sorts alphabetically case-insensitively', () => {
    const entries: WorkspaceEntry[] = [
      { path: 'b.ts', name: 'b.ts', kind: 'file', gitIgnored: false },
      { path: 'Src', name: 'Src', kind: 'directory', gitIgnored: false },
      { path: 'a.ts', name: 'a.ts', kind: 'file', gitIgnored: false },
      { path: 'assets', name: 'assets', kind: 'directory', gitIgnored: false },
    ];

    const sorted = sortWorkspaceEntries(entries);
    expect(sorted.map((e) => e.name)).toEqual(['assets', 'Src', 'a.ts', 'b.ts']);
  });
});
