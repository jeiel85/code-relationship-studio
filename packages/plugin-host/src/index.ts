export { analyzeVb6Workspace, type Vb6WorkspaceFile } from './vb6/analyze';
export { parseVb6SourceFile, parseVb6ProjectFile } from './vb6/parser';
export type { Vb6ParsedContainer, Vb6ParsedMember, Vb6ParsedProject, Vb6ConstructKind, Vb6MemberConstructKind } from './vb6/parser';
export { mapPluginResultToCanonicalGraph, type MappedPluginGraph } from './mapToCanonical';
export { VB6_FILE_EXTENSIONS, VB6_PLUGIN_MANIFEST } from '@product/plugin-contract';
