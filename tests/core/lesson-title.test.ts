import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { idFromAddress, isBareTitle, lessonHeading } from '../../core/src/lesson-title';

const url = 'https://trinket.io/embed/python/5cab63c3da';

describe('the heading of a running lesson (Req 62.4)', () => {
  it('a bare number is named with the lesson ID and the title as stored', () => {
    expect(lessonHeading('3', url)).toBe('Lesson 5cab63c3da, titled "3" by its author');
    expect(lessonHeading(' 13 ', url)).toBe('Lesson 5cab63c3da, titled "13" by its author');
    expect(lessonHeading('#1.', url)).toBe('Lesson 5cab63c3da, titled "#1." by its author');
  });
  it('an empty title says there was none', () => {
    expect(lessonHeading('', url)).toBe('Lesson 5cab63c3da, with no title from its author');
    expect(lessonHeading('   ', url)).toBe('Lesson 5cab63c3da, with no title from its author');
  });
  it('a real title is shown unchanged', () => {
    expect(lessonHeading('Random sparkles', url)).toBe('Random sparkles');
    expect(lessonHeading('Step 3', url)).toBe('Step 3');
    expect(lessonHeading('Zahlen 3', url)).toBe('Zahlen 3');
  });
  it('without an address it still says what it is and invents nothing', () => {
    expect(lessonHeading('3', undefined)).toBe('Archived lesson, titled "3" by its author');
    expect(lessonHeading('3', 'https://example.org/x')).toBe('Archived lesson, titled "3" by its author');
  });
  it('reads the ID shapes of a Trinket address', () => {
    expect(idFromAddress('https://trinket.io/embed/python3/007ce36640?toggleCode=true')).toBe('007ce36640');
    expect(idFromAddress('https://trinket.io/embed/html/0123456789abcdef01234567')).toBe('0123456789abcdef01234567');
    expect(idFromAddress('https://trinket.io/embed/python/xyz')).toBeUndefined();
  });
  it('never throws, and a title with a letter is never changed', () => {
    fc.assert(
      fc.property(fc.anything(), fc.anything(), (a, b) => {
        expect(typeof lessonHeading(a, b)).toBe('string');
      }),
    );
    fc.assert(
      fc.property(fc.string(), (t) => {
        if (!isBareTitle(t)) expect(lessonHeading(t, url)).toBe(t.trim());
      }),
    );
  });
});
