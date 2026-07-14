import type { PluginAnalysisResult, PluginEmittedSymbol, PluginEmittedRelation } from '@product/plugin-contract';
import type { CanonicalEdgeKind, ResolutionStatus } from '@product/graph-domain';
import { parseVb6SourceFile, parseVb6ProjectFile, type Vb6ParsedContainer, type Vb6ParsedMember, type Vb6ParsedProject } from './parser';

export interface Vb6WorkspaceFile {
  /** workspace-relative, posix-separated */
  path: string;
  content: string;
}

const VB6_KEYWORDS_NOT_CALLS = new Set([
  'if', 'then', 'else', 'elseif', 'end', 'for', 'next', 'do', 'loop', 'while', 'wend', 'select',
  'case', 'with', 'dim', 'set', 'let', 'const', 'exit', 'return', 'goto', 'on', 'error', 'resume',
  'redim', 'erase', 'true', 'false', 'nothing', 'null', 'and', 'or', 'not', 'is', 'like', 'mod',
]);
// A conditional/control-flow line can contain `=` for comparison, not assignment — never treat
// it as a write.
const NON_ASSIGNMENT_LINE_PREFIX_RE = /^\s*(If|ElseIf|Do\s+(While|Until)|While|Case)\b/i;
const ASSIGNMENT_RE = /^\s*([A-Za-z_]\w*(?:\.[A-Za-z_]\w*)?)\s*=\s*(?!=)(.+)$/;
const CALL_STATEMENT_RE = /^\s*Call\s+([A-Za-z_]\w*)\s*\(?/i;
const BARE_INVOCATION_RE = /^\s*([A-Za-z_]\w*)\s*\(/;
const MEMBER_ACCESS_RE = /\b([A-Za-z_]\w*)\.([A-Za-z_]\w*)/g;
const IDENTIFIER_RE = /[A-Za-z_]\w*/g;

interface GlobalIndex {
  containersByLowerName: Map<string, Vb6ParsedContainer[]>;
  membersByLowerName: Map<string, Array<{ container: Vb6ParsedContainer; member: Vb6ParsedMember }>>;
  containerByFilePath: Map<string, Vb6ParsedContainer>;
}

function buildIndex(containers: readonly Vb6ParsedContainer[]): GlobalIndex {
  const containersByLowerName = new Map<string, Vb6ParsedContainer[]>();
  const membersByLowerName = new Map<string, Array<{ container: Vb6ParsedContainer; member: Vb6ParsedMember }>>();
  const containerByFilePath = new Map<string, Vb6ParsedContainer>();

  for (const container of containers) {
    containerByFilePath.set(container.filePath, container);
    const key = container.name.toLowerCase();
    const list = containersByLowerName.get(key) ?? [];
    list.push(container);
    containersByLowerName.set(key, list);

    for (const member of container.members) {
      const memberKey = member.name.toLowerCase();
      const memberList = membersByLowerName.get(memberKey) ?? [];
      memberList.push({ container, member });
      membersByLowerName.set(memberKey, memberList);
    }
  }
  return { containersByLowerName, membersByLowerName, containerByFilePath };
}

/** Resolves a name against candidates, preferring a same-container match (more confident) over
 * a workspace-wide one, and reporting ambiguity when more than one candidate remains. */
function resolveName<T>(
  candidates: T[],
  sameContainerPredicate: (candidate: T) => boolean
): { match: T | undefined; status: ResolutionStatus } {
  if (candidates.length === 0) return { match: undefined, status: 'unresolved' };
  const sameContainer = candidates.filter(sameContainerPredicate);
  if (sameContainer.length === 1) return { match: sameContainer[0], status: 'inferred' };
  if (candidates.length === 1) return { match: candidates[0], status: 'inferred' };
  return { match: candidates[0], status: 'ambiguous' };
}

function pushRelation(
  relations: PluginEmittedRelation[],
  seen: Set<string>,
  kind: CanonicalEdgeKind,
  fromId: string,
  toId: string | undefined,
  status: ResolutionStatus,
  reasonCode: string
): void {
  const dedupeKey = `${kind}:${fromId}:${toId ?? '?'}:${reasonCode}`;
  if (seen.has(dedupeKey)) return;
  seen.add(dedupeKey);
  relations.push({ kind, fromId, toId, status, reasonCode });
}

/**
 * Runs the full VB6 analysis over every recognized file in a workspace: parses each file
 * (pass 1), then resolves cross-file references — project→file, Implements, event handlers,
 * calls, control references, reads/writes — against the whole-workspace symbol table (pass 2).
 * Never emits `status: 'exact'` (05_indexing_and_language_analysis.md's VB6 strategy: this is
 * a best-effort text scanner, not a real compiler front-end).
 */
export function analyzeVb6Workspace(files: readonly Vb6WorkspaceFile[]): PluginAnalysisResult {
  const containers: Vb6ParsedContainer[] = [];
  const projects: Vb6ParsedProject[] = [];

  for (const file of files) {
    const ext = file.path.slice(file.path.lastIndexOf('.')).toLowerCase();
    if (ext === '.vbp') {
      const dir = file.path.includes('/') ? file.path.slice(0, file.path.lastIndexOf('/')) : '';
      projects.push(parseVb6ProjectFile(file.path, file.content, dir));
    } else if (ext === '.vbw') {
      continue; // IDE window-layout metadata only, nothing to extract
    } else {
      const parsed = parseVb6SourceFile(file.path, file.content);
      if (parsed) containers.push(parsed);
    }
  }

  const index = buildIndex(containers);
  const symbols: PluginEmittedSymbol[] = [];
  const relations: PluginEmittedRelation[] = [];
  const seenRelations = new Set<string>();

  // Track which project (if any) references a given file, so its container's parentId can
  // reflect real project structure instead of floating at the workspace root.
  const projectIdByFilePath = new Map<string, string>();
  for (const project of projects) {
    symbols.push({
      id: project.id,
      kind: 'package',
      name: project.name,
      filePath: project.filePath,
      language: 'vb6',
      location: { path: project.filePath, start: { line: 0, column: 0 }, end: { line: 0, column: 0 } },
    });
    for (const referencedPath of project.referencedFiles) {
      if (!projectIdByFilePath.has(referencedPath)) projectIdByFilePath.set(referencedPath, project.id);
      const referencedContainer = index.containerByFilePath.get(referencedPath);
      if (referencedContainer) {
        pushRelation(relations, seenRelations, 'dependsOn', project.id, referencedContainer.id, 'inferred', 'VB6_PROJECT_REFERENCE');
      } else {
        pushRelation(relations, seenRelations, 'dependsOn', project.id, undefined, 'unresolved', 'VB6_PROJECT_REFERENCE_MISSING_FILE');
      }
    }
  }

  for (const container of containers) {
    symbols.push({
      id: container.id,
      kind: container.kind,
      name: container.name,
      filePath: container.filePath,
      language: 'vb6',
      parentId: projectIdByFilePath.get(container.filePath),
      location: { path: container.filePath, start: { line: container.nameLine, column: container.nameColumn }, end: { line: container.nameLine, column: container.nameColumn + container.name.length } },
      metadata: { vb6ConstructKind: container.vb6Kind },
    });

    for (const control of container.controls) {
      symbols.push({
        id: `${container.filePath}#control:${control.name}`,
        kind: 'field',
        name: control.name,
        filePath: container.filePath,
        language: 'vb6',
        parentId: container.id,
        location: { path: container.filePath, start: { line: control.startLine, column: control.startColumn }, end: { line: control.startLine, column: control.startColumn + control.name.length } },
        metadata: { vb6ConstructKind: 'Control', controlType: control.controlType },
      });
    }

    for (const implementsName of container.implementsNames) {
      const candidates = index.containersByLowerName.get(implementsName.toLowerCase()) ?? [];
      const { match, status } = resolveName(candidates, () => true);
      pushRelation(relations, seenRelations, 'implements', container.id, match?.id, status, 'VB6_IMPLEMENTS');
    }

    for (const member of container.members) {
      symbols.push({
        id: member.id,
        kind: member.kind,
        name: member.name,
        filePath: container.filePath,
        language: 'vb6',
        parentId: container.id,
        location: { path: container.filePath, start: { line: member.startLine, column: member.startColumn }, end: { line: member.startLine, column: member.startColumn + member.name.length } },
        metadata: { vb6ConstructKind: member.vb6Kind },
      });

      if (member.eventHandler) {
        const control = container.controls.find((c) => c.name.toLowerCase() === member.eventHandler!.controlName.toLowerCase());
        const controlId = control ? `${container.filePath}#control:${control.name}` : undefined;
        pushRelation(relations, seenRelations, 'references', member.id, controlId, controlId ? 'inferred' : 'unresolved', 'VB6_EVENT_HANDLER');
      }

      analyzeMemberBody(container, member, index, relations, seenRelations);
    }
  }

  return { symbols, relations };
}

function analyzeMemberBody(
  container: Vb6ParsedContainer,
  member: Vb6ParsedMember,
  index: GlobalIndex,
  relations: PluginEmittedRelation[],
  seen: Set<string>
): void {
  for (const { text } of member.bodyLines) {
    const line = text.split("'")[0]; // strip a trailing VB6 comment (best-effort: doesn't handle `'` inside string literals)
    if (!line.trim()) continue;

    analyzeCalls(line, member, index, relations, seen);
    analyzeControlReferences(line, container, member, relations, seen);
    analyzeAssignment(line, member, index, relations, seen);
  }
}

function analyzeCalls(line: string, member: Vb6ParsedMember, index: GlobalIndex, relations: PluginEmittedRelation[], seen: Set<string>): void {
  const callMatch = CALL_STATEMENT_RE.exec(line) ?? BARE_INVOCATION_RE.exec(line);
  if (!callMatch) return;
  const calleeName = callMatch[1];
  if (VB6_KEYWORDS_NOT_CALLS.has(calleeName.toLowerCase())) return;

  const candidates = (index.membersByLowerName.get(calleeName.toLowerCase()) ?? []).filter(
    (c) => c.member.vb6Kind === 'Sub' || c.member.vb6Kind === 'Function' || c.member.vb6Kind === 'Declare'
  );
  const resolved = resolveNameWithContainer(candidates, member);
  pushRelation(relations, seen, 'calls', member.id, resolved.match?.member.id, resolved.status, 'VB6_CALL');
}

/** Prefers a candidate declared in the same container as `fromMember` (a call within one's own
 * module/class is far more likely to mean that member than a same-named one elsewhere) before
 * falling back to "unique across the workspace" or "ambiguous". */
function resolveNameWithContainer(
  candidates: Array<{ container: Vb6ParsedContainer; member: Vb6ParsedMember }>,
  fromMember: Vb6ParsedMember
): { match: { container: Vb6ParsedContainer; member: Vb6ParsedMember } | undefined; status: ResolutionStatus } {
  if (candidates.length === 0) return { match: undefined, status: 'unresolved' };
  if (candidates.length === 1) return { match: candidates[0], status: 'inferred' };
  const sameContainer = candidates.filter((c) => c.container.members.includes(fromMember));
  if (sameContainer.length === 1) return { match: sameContainer[0], status: 'inferred' };
  return { match: candidates[0], status: 'ambiguous' };
}

function analyzeControlReferences(
  line: string,
  container: Vb6ParsedContainer,
  member: Vb6ParsedMember,
  relations: PluginEmittedRelation[],
  seen: Set<string>
): void {
  if (container.controls.length === 0) return;
  MEMBER_ACCESS_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MEMBER_ACCESS_RE.exec(line))) {
    const [, objectName] = match;
    const control = container.controls.find((c) => c.name.toLowerCase() === objectName.toLowerCase());
    if (control) {
      const controlId = `${container.filePath}#control:${control.name}`;
      // Member access through a control reads its default/named property — we can't verify
      // which one without a type system, so this is always heuristic (05_indexing_and_
      // language_analysis.md: "COM late binding과 default member 해석은 heuristic으로 제한").
      pushRelation(relations, seen, 'references', member.id, controlId, 'heuristic', 'VB6_CONTROL_MEMBER_ACCESS');
    }
  }
}

function analyzeAssignment(
  line: string,
  member: Vb6ParsedMember,
  index: GlobalIndex,
  relations: PluginEmittedRelation[],
  seen: Set<string>
): void {
  if (NON_ASSIGNMENT_LINE_PREFIX_RE.test(line)) return;
  const assignmentMatch = ASSIGNMENT_RE.exec(line);
  if (!assignmentMatch) return;
  const [, lhs, rhs] = assignmentMatch;
  const lhsName = lhs.includes('.') ? lhs.slice(lhs.lastIndexOf('.') + 1) : lhs;

  const writeCandidates = (index.membersByLowerName.get(lhsName.toLowerCase()) ?? []).filter(
    (c) => c.member.vb6Kind === 'Const' || c.member.vb6Kind === 'Variable'
  );
  if (writeCandidates.length > 0) {
    const resolved = resolveNameWithContainer(writeCandidates, member);
    pushRelation(relations, seen, 'writes', member.id, resolved.match?.member.id, resolved.status, 'VB6_ASSIGNMENT');
  }

  IDENTIFIER_RE.lastIndex = 0;
  let identifierMatch: RegExpExecArray | null;
  const rhsIdentifiers = new Set<string>();
  while ((identifierMatch = IDENTIFIER_RE.exec(rhs))) rhsIdentifiers.add(identifierMatch[0]);
  for (const identifier of rhsIdentifiers) {
    if (VB6_KEYWORDS_NOT_CALLS.has(identifier.toLowerCase())) continue;
    const readCandidates = (index.membersByLowerName.get(identifier.toLowerCase()) ?? []).filter(
      (c) => c.member.vb6Kind === 'Const' || c.member.vb6Kind === 'Variable'
    );
    if (readCandidates.length === 0) continue;
    const resolved = resolveNameWithContainer(readCandidates, member);
    pushRelation(relations, seen, 'reads', member.id, resolved.match?.member.id, resolved.status, 'VB6_EXPRESSION_READ');
  }
}
