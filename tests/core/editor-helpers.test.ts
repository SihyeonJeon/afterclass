import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  countLines,
  clampLine,
  lineStartOffset,
  lineRange,
  gutterText,
  nextTabIndex,
} from '../../app/src/runner/editor';

describe('editor pure helpers', () => {
  it('counts lines', () => {
    expect(countLines('')).toBe(1);
    expect(countLines('a')).toBe(1);
    expect(countLines('a\nb\n')).toBe(3);
  });

  it('maps line to offsets', () => {
    const t = 'ab\ncde\n\nf';
    expect(lineRange(t, 1)).toEqual({ start: 0, end: 2 });
    expect(lineRange(t, 2)).toEqual({ start: 3, end: 6 });
    expect(lineRange(t, 3)).toEqual({ start: 7, end: 7 });
    expect(lineRange(t, 4)).toEqual({ start: 8, end: 9 });
    expect(lineRange(t, 99)).toEqual({ start: 8, end: 9 });
    expect(lineStartOffset(t, 0)).toBe(0);
    expect(clampLine(t, NaN)).toBe(1);
  });

  it('gutter has one number per line', () => {
    expect(gutterText('a\nb\nc')).toBe('1\n2\n3');
  });

  it('wraps arrow-key tab navigation', () => {
    expect(nextTabIndex(2, 3, 'ArrowRight')).toBe(0);
    expect(nextTabIndex(0, 3, 'ArrowLeft')).toBe(2);
    expect(nextTabIndex(1, 3, 'Home')).toBe(0);
    expect(nextTabIndex(1, 3, 'End')).toBe(2);
    expect(nextTabIndex(1, 3, 'a')).toBeNull();
    expect(nextTabIndex(0, 0, 'Home')).toBeNull();
  });

  it('line ranges are consistent for any text and line', () => {
    fc.assert(
      fc.property(fc.string(), fc.integer({ min: -5, max: 50 }), (text, line) => {
        const { start, end } = lineRange(text, line);
        expect(start).toBeLessThanOrEqual(end);
        expect(end).toBeLessThanOrEqual(text.length);
        expect(text.slice(start, end)).not.toContain('\n');
        expect(text.slice(start, end)).toBe(text.split('\n')[clampLine(text, line) - 1]);
        expect(gutterText(text).split('\n')).toHaveLength(countLines(text));
      }),
    );
  });
});
