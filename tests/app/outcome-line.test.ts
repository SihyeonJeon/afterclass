import { describe, expect, it } from 'vitest';
import { errorOutcome, OUTCOME_CHARS } from '../../app/src/runner/skulpt-wrapper';

describe('errorOutcome', () => {
  it('names the type, message and place on one line', () => {
    expect(errorOutcome({ type: 'TypeError', message: 'a float is required', file: 'main.py', line: 7 })).toBe(
      'TypeError: a float is required (main.py, line 7)',
    );
  });
  it('leaves out the place when there is none and cuts a long message', () => {
    expect(errorOutcome({ type: 'NameError', message: '', file: null, line: null })).toBe('NameError');
    expect(errorOutcome({ type: 'E', message: 'x'.repeat(2000), file: null, line: null }).length).toBeLessThanOrEqual(OUTCOME_CHARS);
  });
});
