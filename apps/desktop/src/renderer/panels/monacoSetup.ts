import EditorWorker from 'monaco-editor/esm/vs/editor/editor.worker.js?worker';
// `monaco.languages.typescript` on the root export is a deprecated stub in 0.55, and this
// submodule's own .d.ts ships as an empty `export {}` even though the compiled .js genuinely
// exports `typescriptDefaults`/`javascriptDefaults` (verified against the built output) — a
// gap in monaco-editor's shipped types, not a wrong import. A namespace import sidesteps the
// (incorrect) empty type without lying about what the module itself contains.
import * as typescriptContribution from 'monaco-editor/esm/vs/language/typescript/monaco.contribution.js';

interface MonacoEnvironment {
  getWorker(moduleId: string, label: string): Worker;
}

interface LanguageServiceDefaults {
  setDiagnosticsOptions(options: { noSemanticValidation?: boolean; noSyntaxValidation?: boolean; noSuggestionDiagnostics?: boolean }): void;
}

const { typescriptDefaults, javascriptDefaults } = typescriptContribution as unknown as {
  typescriptDefaults: LanguageServiceDefaults;
  javascriptDefaults: LanguageServiceDefaults;
};

// This product is a code *viewer* with light editing, not a full IDE — no IntelliSense/
// diagnostics language services are wired up, so the single base editor worker (tokenizing,
// bracket matching, etc.) is enough. Loaded locally via Vite's worker import, never a CDN
// (09_security_privacy_and_licensing.md §1: "원격 font/icon/script 로드 금지").
//
// Importing the full `monaco-editor` package (for broad built-in language support) also
// unconditionally registers TypeScript/JavaScript's worker-backed language-feature providers
// (hover, document highlight, inlay hints, ...), which then fail with "Missing requestHandler"
// against our single lightweight worker since it doesn't implement the TS language-service
// protocol. Disabling diagnostics at least removes the false-positive error squiggles this
// would otherwise show; the remaining provider calls fail silently into caught rejections
// inside Monaco itself and don't affect editing — a known residual noise, not a correctness
// issue, given a full IntelliSense worker is out of scope here.
let installed = false;

export function installMonacoEnvironment(): void {
  if (installed) return;
  installed = true;
  (self as unknown as { MonacoEnvironment: MonacoEnvironment }).MonacoEnvironment = {
    getWorker() {
      return new EditorWorker();
    },
  };
  typescriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: true,
    noSuggestionDiagnostics: true,
  });
  javascriptDefaults.setDiagnosticsOptions({
    noSemanticValidation: true,
    noSyntaxValidation: true,
    noSuggestionDiagnostics: true,
  });
}
