import type { CanonicalNodeKind } from '@product/graph-domain';

/**
 * Real-projects VB6 has no published grammar and `@codegraphy-dev/core` ships none (confirmed
 * during GOAL 9 research — VB6 isn't in its baseline language list at all). This is a
 * line-based regex scanner, not a real parser — 05_indexing_and_language_analysis.md §5's VB6
 * strategy explicitly accepts this ("late binding과 default property는 heuristic 표시" rather
 * than promising a real type-aware analysis). Every relation this file's caller emits must
 * carry an honest confidence status; this module never claims 'exact'.
 */

export type Vb6ConstructKind = 'Module' | 'Class' | 'Form' | 'UserControl';
export type Vb6MemberConstructKind = 'Sub' | 'Function' | 'PropertyGet' | 'PropertyLet' | 'PropertySet' | 'Const' | 'Variable' | 'Declare' | 'Event';

export interface Vb6SourceLine {
  text: string;
  /** 0-based, matching the product's SourceRange convention. */
  line: number;
}

export interface Vb6ParsedMember {
  /** Plugin-local id, unique within one analysis run. */
  id: string;
  kind: CanonicalNodeKind;
  vb6Kind: Vb6MemberConstructKind;
  name: string;
  startLine: number;
  startColumn: number;
  /** Present only for Sub/Function/Property — the statements between the header and `End Sub`/etc, for call/read/write scanning. */
  bodyLines: Vb6SourceLine[];
  /** Set when the member's name matches the `<Control>_<Event>` naming convention inside a Form/UserControl. */
  eventHandler?: { controlName: string; eventName: string };
}

export interface Vb6ParsedControl {
  name: string;
  controlType: string;
  startLine: number;
  startColumn: number;
}

export interface Vb6ParsedContainer {
  id: string;
  kind: CanonicalNodeKind;
  vb6Kind: Vb6ConstructKind;
  name: string;
  filePath: string;
  /** Line of the `Attribute VB_Name = "..."` declaration, or 0 if the file never has one. */
  nameLine: number;
  nameColumn: number;
  members: Vb6ParsedMember[];
  controls: Vb6ParsedControl[];
  /** Interface names from `Implements X` lines — resolved against the whole workspace in pass 2. */
  implementsNames: string[];
}

export interface Vb6ParsedProject {
  id: string;
  name: string;
  filePath: string;
  /** Workspace-relative paths this .vbp references via Module=/Class=/Form=/UserControl= lines. */
  referencedFiles: string[];
}

const EXTENSION_TO_CONSTRUCT: Readonly<Record<string, Vb6ConstructKind>> = {
  '.bas': 'Module',
  '.cls': 'Class',
  '.frm': 'Form',
  '.ctl': 'UserControl',
};

const CONSTRUCT_TO_NODE_KIND: Readonly<Record<Vb6ConstructKind, CanonicalNodeKind>> = {
  Module: 'module',
  Class: 'class',
  Form: 'class',
  UserControl: 'class',
};

function containerId(filePath: string, name: string): string {
  return `${filePath}#${name}:container`;
}
function memberId(filePath: string, name: string): string {
  return `${filePath}#${name}:member`;
}

const ATTRIBUTE_NAME_RE = /^Attribute\s+VB_Name\s*=\s*"([^"]+)"/i;
const IMPLEMENTS_RE = /^\s*Implements\s+(\w+)/i;
const BEGIN_CONTROL_RE = /^\s*Begin\s+VB\.(\w+)\s+(\w+)\s*$/i;
const SUB_RE = /^\s*(?:Public\s+|Private\s+|Friend\s+)?(?:Static\s+)?Sub\s+(\w+)\s*\(/i;
const FUNCTION_RE = /^\s*(?:Public\s+|Private\s+|Friend\s+)?(?:Static\s+)?Function\s+(\w+)\s*\(/i;
const PROPERTY_RE = /^\s*(?:Public\s+|Private\s+|Friend\s+)?Property\s+(Get|Let|Set)\s+(\w+)\s*\(/i;
const END_PROCEDURE_RE = /^\s*End\s+(Sub|Function|Property)\s*$/i;
const CONST_RE = /^\s*(?:Public\s+|Private\s+|Global\s+)?Const\s+(\w+)/i;
const DECLARE_RE = /^\s*(?:Public\s+|Private\s+|Global\s+)?Declare\s+(?:Function|Sub)\s+(\w+)\s+Lib/i;
const EVENT_RE = /^\s*(?:Public\s+)?Event\s+(\w+)\s*\(/i;
// Module/class-level Dim/Public/Private variable — only matched when NOT inside a procedure
// body and none of the more specific patterns above matched first.
const VARIABLE_RE = /^\s*(?:Public\s+|Private\s+|Global\s+|Dim\s+)(?:WithEvents\s+)?(\w+)/i;

/** Parses one `.bas`/`.cls`/`.frm`/`.ctl` file into its container symbol + members + controls. */
export function parseVb6SourceFile(filePath: string, content: string): Vb6ParsedContainer | null {
  const extension = filePath.slice(filePath.lastIndexOf('.')).toLowerCase();
  const vb6Kind = EXTENSION_TO_CONSTRUCT[extension];
  if (!vb6Kind) return null;

  const lines = content.split(/\r?\n/);
  const fallbackName = filePath.slice(filePath.lastIndexOf('/') + 1, filePath.lastIndexOf('.'));
  let name = fallbackName;
  let nameLine = 0;
  let nameColumn = 0;

  const members: Vb6ParsedMember[] = [];
  const controls: Vb6ParsedControl[] = [];
  const implementsNames: string[] = [];

  let currentMember: { kind: Vb6MemberConstructKind; nodeKind: CanonicalNodeKind; name: string; startLine: number; startColumn: number; body: Vb6SourceLine[] } | null = null;
  // The outermost `Begin VB.Form X` / `Begin VB.UserControl X` block IS the container itself,
  // not a child control — only a `Begin VB.<Type> <Name>` nested inside it (depth >= 1) is a
  // real control declaration. A bare `End` line (as opposed to `End Sub`/`End Function`/
  // `End Property`) closes one level of Begin/End nesting.
  let beginDepth = 0;
  const BARE_END_RE = /^\s*End\s*$/i;

  for (let i = 0; i < lines.length; i++) {
    const text = lines[i];

    const attributeMatch = ATTRIBUTE_NAME_RE.exec(text);
    if (attributeMatch) {
      name = attributeMatch[1];
      nameLine = i;
      nameColumn = text.indexOf(attributeMatch[1]);
      continue;
    }

    if (currentMember) {
      if (END_PROCEDURE_RE.test(text)) {
        members.push(finishMember(filePath, currentMember, vb6Kind));
        currentMember = null;
      } else {
        currentMember.body.push({ text, line: i });
      }
      continue;
    }

    const implementsMatch = IMPLEMENTS_RE.exec(text);
    if (implementsMatch) {
      implementsNames.push(implementsMatch[1]);
      continue;
    }

    const controlMatch = BEGIN_CONTROL_RE.exec(text);
    if (controlMatch && (vb6Kind === 'Form' || vb6Kind === 'UserControl')) {
      if (beginDepth > 0) {
        controls.push({ controlType: controlMatch[1], name: controlMatch[2], startLine: i, startColumn: text.indexOf(controlMatch[2]) });
      }
      beginDepth++;
      continue;
    }
    if (BARE_END_RE.test(text) && beginDepth > 0) {
      beginDepth--;
      continue;
    }

    const subMatch = SUB_RE.exec(text);
    if (subMatch) {
      currentMember = { kind: 'Sub', nodeKind: vb6Kind === 'Module' ? 'function' : 'method', name: subMatch[1], startLine: i, startColumn: text.indexOf(subMatch[1]), body: [] };
      continue;
    }
    const functionMatch = FUNCTION_RE.exec(text);
    if (functionMatch) {
      currentMember = { kind: 'Function', nodeKind: vb6Kind === 'Module' ? 'function' : 'method', name: functionMatch[1], startLine: i, startColumn: text.indexOf(functionMatch[1]), body: [] };
      continue;
    }
    const propertyMatch = PROPERTY_RE.exec(text);
    if (propertyMatch) {
      const accessor = propertyMatch[1].toLowerCase();
      const propKind: Vb6MemberConstructKind = accessor === 'get' ? 'PropertyGet' : accessor === 'let' ? 'PropertyLet' : 'PropertySet';
      currentMember = { kind: propKind, nodeKind: 'property', name: propertyMatch[2], startLine: i, startColumn: text.indexOf(propertyMatch[2]), body: [] };
      continue;
    }

    const declareMatch = DECLARE_RE.exec(text);
    if (declareMatch) {
      members.push({ id: memberId(filePath, declareMatch[1]), kind: 'function', vb6Kind: 'Declare', name: declareMatch[1], startLine: i, startColumn: text.indexOf(declareMatch[1]), bodyLines: [] });
      continue;
    }
    const eventMatch = EVENT_RE.exec(text);
    if (eventMatch) {
      members.push({ id: memberId(filePath, eventMatch[1]), kind: 'function', vb6Kind: 'Event', name: eventMatch[1], startLine: i, startColumn: text.indexOf(eventMatch[1]), bodyLines: [] });
      continue;
    }
    const constMatch = CONST_RE.exec(text);
    if (constMatch) {
      members.push({ id: memberId(filePath, constMatch[1]), kind: 'constant', vb6Kind: 'Const', name: constMatch[1], startLine: i, startColumn: text.indexOf(constMatch[1]), bodyLines: [] });
      continue;
    }
    const variableMatch = VARIABLE_RE.exec(text);
    if (variableMatch) {
      const nodeKind: CanonicalNodeKind = vb6Kind === 'Module' ? 'variable' : 'field';
      members.push({ id: memberId(filePath, variableMatch[1]), kind: nodeKind, vb6Kind: 'Variable', name: variableMatch[1], startLine: i, startColumn: text.indexOf(variableMatch[1]), bodyLines: [] });
      continue;
    }
  }
  // A file that never hit `End Sub`/`End Function` for its last procedure (malformed/truncated
  // input) — still record what we found rather than silently dropping it.
  if (currentMember) members.push(finishMember(filePath, currentMember, vb6Kind));

  return {
    id: containerId(filePath, name),
    kind: CONSTRUCT_TO_NODE_KIND[vb6Kind],
    vb6Kind,
    name,
    filePath,
    nameLine,
    nameColumn,
    members,
    controls,
    implementsNames,
  };
}

function finishMember(
  filePath: string,
  member: { kind: Vb6MemberConstructKind; nodeKind: CanonicalNodeKind; name: string; startLine: number; startColumn: number; body: Vb6SourceLine[] },
  containerKind: Vb6ConstructKind
): Vb6ParsedMember {
  const eventHandlerMatch = /^([A-Za-z_]\w*)_([A-Za-z_]\w*)$/.exec(member.name);
  const eventHandler =
    eventHandlerMatch && (containerKind === 'Form' || containerKind === 'UserControl')
      ? { controlName: eventHandlerMatch[1], eventName: eventHandlerMatch[2] }
      : undefined;

  return {
    id: memberId(filePath, member.name),
    kind: member.nodeKind,
    vb6Kind: member.kind,
    name: member.name,
    startLine: member.startLine,
    startColumn: member.startColumn,
    bodyLines: member.body,
    eventHandler,
  };
}

/** Parses a `.vbp` project file into a Project symbol + the source files it references. */
export function parseVb6ProjectFile(filePath: string, content: string, workspaceRelativeDir: string): Vb6ParsedProject {
  const lines = content.split(/\r?\n/);
  let name = filePath.slice(filePath.lastIndexOf('/') + 1, filePath.lastIndexOf('.'));
  const referencedFiles: string[] = [];

  const joinDir = (relativePath: string): string => (workspaceRelativeDir ? `${workspaceRelativeDir}/${relativePath}` : relativePath);

  for (const text of lines) {
    const nameMatch = /^Name\s*=\s*"([^"]+)"/i.exec(text);
    if (nameMatch) {
      name = nameMatch[1];
      continue;
    }
    // Module=Module1; Module1.bas | Class=Circle; Circle.cls | Form=Form1.frm | UserControl=Control1.ctl
    const moduleOrClassMatch = /^(?:Module|Class)\s*=\s*[^;]+;\s*(.+)$/i.exec(text);
    if (moduleOrClassMatch) {
      referencedFiles.push(joinDir(moduleOrClassMatch[1].trim()));
      continue;
    }
    const formOrControlMatch = /^(?:Form|UserControl)\s*=\s*(.+)$/i.exec(text);
    if (formOrControlMatch) {
      referencedFiles.push(joinDir(formOrControlMatch[1].trim()));
      continue;
    }
  }

  return { id: containerId(filePath, name), name, filePath, referencedFiles };
}
