import { describe, expect, it } from 'vitest';
import { PluginManifestSchema, VB6_PLUGIN_MANIFEST, PluginHostRequestSchema, PluginHostResponseSchema, PluginAnalysisResultSchema } from '../src/index';

describe('PluginManifestSchema', () => {
  it('validates the exact example from 08_plugin_and_extension_model.md §4', () => {
    const parsed = PluginManifestSchema.safeParse({
      id: 'product.plugin.vb6',
      version: '1.0.0',
      capabilities: ['workspace.readSource', 'graph.emitSymbols', 'graph.emitRelations'],
      network: false,
      exec: false,
      writeWorkspace: false,
    });
    expect(parsed.success).toBe(true);
  });

  it('rejects an unknown capability instead of silently accepting it', () => {
    const parsed = PluginManifestSchema.safeParse({
      id: 'x',
      version: '1.0.0',
      capabilities: ['workspace.writeAnything'],
      network: false,
      exec: false,
      writeWorkspace: false,
    });
    expect(parsed.success).toBe(false);
  });

  it('the built-in VB6 manifest matches the design doc example exactly', () => {
    expect(VB6_PLUGIN_MANIFEST).toEqual({
      id: 'product.plugin.vb6',
      version: '1.0.0',
      capabilities: ['workspace.readSource', 'graph.emitSymbols', 'graph.emitRelations'],
      network: false,
      exec: false,
      writeWorkspace: false,
    });
  });
});

describe('PluginHostRequestSchema / PluginHostResponseSchema', () => {
  it('validates a well-formed analyze request', () => {
    const parsed = PluginHostRequestSchema.safeParse({
      type: 'analyze',
      jobId: 'job-1',
      pluginId: 'product.plugin.vb6',
      workspaceRoot: 'D:/workspace',
      filePaths: ['src/Module1.bas'],
    });
    expect(parsed.success).toBe(true);
  });

  it('validates both completed and failed response variants', () => {
    expect(
      PluginHostResponseSchema.safeParse({ type: 'analyze/completed', jobId: 'job-1', result: { symbols: [], relations: [] } }).success
    ).toBe(true);
    expect(PluginHostResponseSchema.safeParse({ type: 'analyze/failed', jobId: 'job-1', errorMessage: 'boom' }).success).toBe(true);
  });

  it('rejects a response missing the discriminant', () => {
    expect(PluginHostResponseSchema.safeParse({ jobId: 'job-1' }).success).toBe(false);
  });
});

describe('PluginAnalysisResultSchema', () => {
  it('accepts a relation with no toId (unresolved target) and no metadata', () => {
    const parsed = PluginAnalysisResultSchema.safeParse({
      symbols: [{ id: 'Module1#Foo:function', kind: 'function', name: 'Foo', filePath: 'Module1.bas' }],
      relations: [{ kind: 'calls', fromId: 'Module1#Foo:function', status: 'unresolved', reasonCode: 'VB6_UNRESOLVED_CALL' }],
    });
    expect(parsed.success).toBe(true);
  });
});
