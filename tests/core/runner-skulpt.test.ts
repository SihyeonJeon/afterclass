import { describe, expect, it } from 'vitest';
import {
  formatRunError,
  importErrorStatement,
  isImportErrorType,
  lessonFileForFrame,
  lookupFile,
  mapSkulptError,
  missingModuleFromMessage,
  normalizeReadPath,
  readFileOrThrow,
} from '../../app/src/runner/skulpt-wrapper';

// Skulpt exceptions mocked as plain objects.
const pyExc = (name: string, msg: string, traceback: unknown[] = []) => ({
  tp$name: name,
  args: { v: [{ v: msg }] },
  traceback,
});

describe('mapSkulptError (Req 5.7)', () => {
  it('maps type, message, file and line from the innermost lesson frame', () => {
    const e = pyExc('NameError', "name 'x' is not defined", [
      { filename: '<stdin>.py', lineno: 7 },
      { filename: '<stdin>.py', lineno: 2 },
    ]);
    expect(mapSkulptError(e, ['main.py'], 'main.py')).toEqual({
      type: 'NameError',
      message: "name 'x' is not defined",
      file: 'main.py',
      line: 7,
    });
  });

  it('skips non-lesson frames and resolves helper modules by name', () => {
    const e = pyExc('ValueError', 'bad', [
      { filename: 'src/lib/random.js', lineno: 3 },
      { filename: './helper.py', lineno: 12 },
      { filename: '<stdin>', lineno: 1 },
    ]);
    const r = mapSkulptError(e, ['main.py', 'helper.py'], 'main.py');
    expect(r.file).toBe('helper.py');
    expect(r.line).toBe(12);
  });

  it('gives null file and line without a lesson frame', () => {
    const r = mapSkulptError(pyExc('KeyError', 'k', [{ filename: 'x/y.js', lineno: 4 }]), ['main.py'], 'main.py');
    expect(r.file).toBeNull();
    expect(r.line).toBeNull();
  });

  it('gives null line for invalid line numbers', () => {
    for (const lineno of [0, -1, NaN, '3', undefined]) {
      const r = mapSkulptError(pyExc('E', 'm', [{ filename: '<stdin>', lineno }]), ['main.py'], 'main.py');
      expect(r.file).toBe('main.py');
      expect(r.line).toBeNull();
    }
  });

  it('falls back through ob$type, constructor name and message', () => {
    expect(mapSkulptError({ ob$type: { tp$name: 'TypeError' }, message: 'm' }, [], 'main.py')).toMatchObject({
      type: 'TypeError',
      message: 'm',
    });
    class Custom extends Error {}
    expect(mapSkulptError(new Custom('boom'), [], 'main.py')).toMatchObject({ type: 'Custom', message: 'boom' });
    expect(mapSkulptError({}, [], 'main.py')).toMatchObject({ type: 'Error', message: 'unknown error' });
  });

  it('handles non-object throws (Skulpt can throw strings)', () => {
    expect(mapSkulptError('File not found: x', [], 'main.py')).toEqual({
      type: 'Error',
      message: 'File not found: x',
      file: null,
      line: null,
    });
    expect(mapSkulptError(undefined, [], 'm.py').message).toBe('undefined');
  });

  it('accepts plain-string args and ignores malformed traceback', () => {
    const r = mapSkulptError({ tp$name: 'E', args: { v: ['plain'] }, traceback: 'nope' }, [], 'main.py');
    expect(r.message).toBe('plain');
    expect(r.file).toBeNull();
    expect(mapSkulptError({ tp$name: 'E', traceback: [null, 5, { filename: '<stdin>', lineno: 9 }] }, [], 'main.py').line).toBe(9);
  });

  it('floors fractional line numbers', () => {
    expect(mapSkulptError(pyExc('E', 'm', [{ filename: '<stdin>', lineno: 4.9 }]), [], 'main.py').line).toBe(4);
  });
});

describe('import errors (Req 6.6)', () => {
  it('extracts the module name', () => {
    expect(missingModuleFromMessage('No module named numpy')).toBe('numpy');
    expect(missingModuleFromMessage("No module named 'matplotlib.pyplot'")).toBe('matplotlib.pyplot');
    expect(missingModuleFromMessage('something else')).toBeUndefined();
    expect(missingModuleFromMessage('')).toBeUndefined();
  });

  it('recognises import error types', () => {
    expect(isImportErrorType('ImportError')).toBe(true);
    expect(isImportErrorType('ModuleNotFoundError')).toBe(true);
    expect(isImportErrorType('NameError')).toBe(false);
  });

  it('statement names the module and attributes the failure to the runtime', () => {
    const s = importErrorStatement('numpy');
    expect(s).toContain('"numpy"');
    expect(s).toContain('browser runtime');
    expect(s).toContain('Skulpt 1.2.0');
    expect(s).toContain("isn't a problem with the lesson copy");
  });

  it('mapSkulptError adds missingModule and runtimeNote for import errors only', () => {
    const r = mapSkulptError(pyExc('ImportError', 'No module named numpy', [{ filename: '<stdin>', lineno: 1 }]), [], 'main.py');
    expect(r.missingModule).toBe('numpy');
    expect(r.runtimeNote).toBe(importErrorStatement('numpy'));
    const odd = mapSkulptError(pyExc('ModuleNotFoundError', 'weird', []), [], 'main.py');
    expect(odd.missingModule).toBe('weird');
    expect(mapSkulptError(pyExc('NameError', 'x'), [], 'main.py').runtimeNote).toBeUndefined();
  });

  it('formatRunError includes location and runtime note', () => {
    const r = mapSkulptError(pyExc('ImportError', 'No module named numpy', [{ filename: '<stdin>', lineno: 3 }]), [], 'main.py');
    const t = formatRunError(r);
    expect(t).toContain('ImportError: No module named numpy');
    expect(t).toContain('in main.py, line 3');
    expect(t).toContain(importErrorStatement('numpy'));
    expect(formatRunError({ type: 'E', message: '', file: null, line: null })).toBe('E\n');
  });
});

describe('lessonFileForFrame', () => {
  it('maps main module names and normalised lesson names', () => {
    expect(lessonFileForFrame('<stdin>', ['a.py'], 'a.py')).toBe('a.py');
    expect(lessonFileForFrame('<stdin>.py', ['a.py'], 'a.py')).toBe('a.py');
    expect(lessonFileForFrame('/util.py', ['util.py'], 'a.py')).toBe('util.py');
    expect(lessonFileForFrame('other.py', ['util.py'], 'a.py')).toBeUndefined();
    expect(lessonFileForFrame(42, ['util.py'], 'a.py')).toBeUndefined();
  });
});

describe('file resolution', () => {
  const files = [
    { name: 'main.py', content: 'print(1)' },
    { name: 'helper.py', content: 'X = 1' },
  ];

  it('normalizes paths', () => {
    expect(normalizeReadPath('./helper.py')).toBe('helper.py');
    expect(normalizeReadPath('/helper.py')).toBe('helper.py');
    expect(normalizeReadPath('.\\sub\\a.py')).toBe('sub/a.py');
    expect(normalizeReadPath('././a.py')).toBe('a.py');
  });

  it('finds lesson files in all path spellings', () => {
    expect(lookupFile('./helper.py', files, undefined)).toBe('X = 1');
    expect(lookupFile('/helper.py', files, undefined)).toBe('X = 1');
    expect(lookupFile('helper.py', files, undefined)).toBe('X = 1');
  });

  it('does not answer ./helper.js with helper.py', () => {
    expect(lookupFile('./helper.js', files, undefined)).toBeUndefined();
    expect(lookupFile('./helper', files, undefined)).toBeUndefined();
    expect(() => readFileOrThrow('./helper.js', files, {})).toThrow();
  });

  it('prefers lesson files over builtins and uses own properties only', () => {
    const builtin = { 'src/lib/x.py': 'B', 'main.py': 'builtin' };
    expect(lookupFile('main.py', files, builtin)).toBe('print(1)');
    expect(lookupFile('src/lib/x.py', files, builtin)).toBe('B');
    expect(lookupFile('./src/lib/x.py', files, builtin)).toBe('B');
    expect(lookupFile('constructor', files, {})).toBeUndefined();
    expect(lookupFile('__proto__', files, {})).toBeUndefined();
  });

  it('readFileOrThrow throws the Skulpt-style string', () => {
    expect(readFileOrThrow('main.py', files, undefined)).toBe('print(1)');
    let thrown: unknown;
    try {
      readFileOrThrow('./nope.py', files, undefined);
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBe("File not found: './nope.py'");
  });
});
