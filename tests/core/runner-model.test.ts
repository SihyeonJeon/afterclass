import { describe, expect, it } from 'vitest';
import { assetNamesForNote, chooseMainFile, formatCaptureTimestamp } from '../../app/src/runner/runner-model';

const f = (name: string) => ({ name, content: '' }) as never;

describe('chooseMainFile', () => {
  it('prefers main.py, then first .py, then first file, else null', () => {
    expect(chooseMainFile([f('a.py'), f('main.py')])).toBe('main.py');
    expect(chooseMainFile([f('notes.txt'), f('B.PY'), f('c.py')])).toBe('B.PY');
    expect(chooseMainFile([f('notes.txt'), f('x.html')])).toBe('notes.txt');
    expect(chooseMainFile([])).toBeNull();
  });
});

describe('formatCaptureTimestamp', () => {
  it('formats valid timestamps', () => {
    expect(formatCaptureTimestamp('20240115123456')).toBe('2024-01-15 12:34:56 UTC');
  });
  it('rejects malformed or implausible values', () => {
    for (const t of ['', '2024', '20240115123456x', '20241315123456', '20240015123456', '20240100123456', '20240115243456', '20240115126056', 'abcdefghijklmn']) {
      expect(formatCaptureTimestamp(t)).toBeNull();
    }
  });
});

describe('assetNamesForNote', () => {
  it('pads omitted names with empty strings so the count stays true', () => {
    expect(assetNamesForNote(['a.png'], 2)).toEqual(['a.png', '', '']);
    expect(assetNamesForNote(undefined, undefined)).toEqual([]);
    expect(assetNamesForNote(['a'], -3)).toEqual(['a']);
    expect(assetNamesForNote(['a'], NaN)).toEqual(['a']);
  });
});
