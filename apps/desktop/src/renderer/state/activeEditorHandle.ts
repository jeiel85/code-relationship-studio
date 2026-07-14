import type * as monaco from 'monaco-editor';

// A minimal escape hatch so e2e tests (and testHooks.ts) can read Monaco's actual cursor
// position without threading a ref through every layer — CodeEditor is the only writer.
let currentEditor: monaco.editor.IStandaloneCodeEditor | null = null;

export function setActiveEditor(editor: monaco.editor.IStandaloneCodeEditor | null): void {
  currentEditor = editor;
}

export function getActiveEditorPosition(): { lineNumber: number; column: number } | null {
  return currentEditor?.getPosition() ?? null;
}
