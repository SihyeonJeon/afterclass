// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { initSkulpt, runProgram } from '../../app/src/runner/skulpt-wrapper';

// Regression: with a document present, Skulpt 1.2.0 open() looks up a DOM element by id
// (Sk.inBrowser) and never calls Sk.read, so a lesson's sibling text files were not found
// in the real browser. runProgram must make open() read the lesson files.
const vendor = (f: string): string =>
  readFileSync(join(process.cwd(), 'app/public/vendor/skulpt', f), 'utf8');

describe('open() of a sibling lesson file with a document present', () => {
  let out = '';
  beforeAll(() => {
    // Evaluate Skulpt into the jsdom global the way runner.html does with <script> tags.
    (0, eval)(vendor('skulpt.min.js'));
    (0, eval)(vendor('skulpt-stdlib.js'));
    initSkulpt({
      output: { clear: () => void (out = ''), append: (t) => void (out += t) },
      promptForInput: () => Promise.reject(new Error('no input')),
    });
  });

  it('prints the lines of colors.txt', async () => {
    expect(typeof document).toBe('object');
    const r = await runProgram(
      [
        { name: 'main.py', content: 'with open("colors.txt") as f:\n    for line in f:\n        print(line.strip())\n' },
        { name: 'colors.txt', content: 'crimson\ngoldenrod\nteal\n' },
      ],
      'main.py',
    );
    expect(out).toBe('crimson\ngoldenrod\nteal\n');
    expect(r.status).toBe('ok');
  });
});
