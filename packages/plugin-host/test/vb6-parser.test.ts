import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseVb6SourceFile, parseVb6ProjectFile } from '../src/vb6/parser';

const FIXTURES = path.join(__dirname, 'fixtures');
function read(name: string): string {
  return fs.readFileSync(path.join(FIXTURES, name), 'utf8');
}

describe('parseVb6SourceFile', () => {
  it('parses a standard Module (.bas): name, Sub, Const, Declare', () => {
    const parsed = parseVb6SourceFile('Module1.bas', read('Module1.bas'));
    expect(parsed).not.toBeNull();
    expect(parsed?.vb6Kind).toBe('Module');
    expect(parsed?.kind).toBe('module');
    expect(parsed?.name).toBe('Module1');

    const byName = new Map(parsed!.members.map((m) => [m.name, m]));
    expect(byName.get('MaxRadius')).toMatchObject({ kind: 'constant', vb6Kind: 'Const' });
    expect(byName.get('Main')).toMatchObject({ kind: 'function', vb6Kind: 'Sub' });
    expect(byName.get('ShowArea')).toMatchObject({ kind: 'function', vb6Kind: 'Sub' });
    expect(byName.get('GetTickCount')).toMatchObject({ kind: 'function', vb6Kind: 'Declare' });
  });

  it('parses a Class (.cls): Implements, Property Get/Let, Private field', () => {
    const parsed = parseVb6SourceFile('Circle.cls', read('Circle.cls'));
    expect(parsed?.vb6Kind).toBe('Class');
    expect(parsed?.kind).toBe('class');
    expect(parsed?.name).toBe('Circle');
    expect(parsed?.implementsNames).toEqual(['Shape']);

    const byName = new Map(parsed!.members.map((m) => [m.name, m]));
    expect(byName.get('Radius')).toMatchObject({ kind: 'property' }); // Get and Let share the name; last one wins in the map but both should exist in the array
    expect(parsed!.members.filter((m) => m.name === 'Radius')).toHaveLength(2);
    expect(byName.get('mRadius')).toMatchObject({ kind: 'field', vb6Kind: 'Variable' });
    expect(byName.get('Shape_Area')).toMatchObject({ kind: 'method' }); // inside a Class -> 'method', not 'function'
  });

  it('parses a Form (.frm): control declarations and Sub, recognizes an event-handler name', () => {
    const parsed = parseVb6SourceFile('Form1.frm', read('Form1.frm'));
    expect(parsed?.vb6Kind).toBe('Form');
    expect(parsed?.name).toBe('Form1');
    expect(parsed?.controls).toEqual([{ controlType: 'CommandButton', name: 'Command1', startLine: expect.any(Number), startColumn: expect.any(Number) }]);

    const click = parsed!.members.find((m) => m.name === 'Command1_Click');
    expect(click?.eventHandler).toEqual({ controlName: 'Command1', eventName: 'Click' });
    const formLoad = parsed!.members.find((m) => m.name === 'Form_Load');
    expect(formLoad?.eventHandler).toEqual({ controlName: 'Form', eventName: 'Load' });
  });

  it('returns null for an unrecognized extension', () => {
    expect(parseVb6SourceFile('readme.txt', 'hello')).toBeNull();
  });
});

describe('parseVb6ProjectFile', () => {
  it('extracts the project name and its Module/Class/Form references', () => {
    const parsed = parseVb6ProjectFile('Project1.vbp', read('Project1.vbp'), '');
    expect(parsed.name).toBe('Project1');
    expect(parsed.referencedFiles.sort()).toEqual(['Circle.cls', 'Form1.frm', 'Module1.bas', 'Shape.cls'].sort());
  });
});
