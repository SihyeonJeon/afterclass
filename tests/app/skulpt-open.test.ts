// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { initSkulpt, runProgram } from '../../app/src/runner/skulpt-wrapper';

// Regression: with a document present, Skulpt 1.2.0 open() looks up a DOM element by id
// (Sk.inBrowser) and never calls Sk.read, so a lesson's sibling text files were not found
// in the real browser. runProgram must make open() read the lesson files.
// Parameterized over every shipped engine (Req 16.7): the stock engine and the fork.
const vendor = (dir: string, f: string): string =>
  readFileSync(join(process.cwd(), 'app/public/vendor', dir, f), 'utf8');

const ENGINES = [
  { name: 'stock (Skulpt 1.2.0)', dir: 'skulpt' },
  { name: 'fork (skulpt-dist 0.11.1.34)', dir: 'skulpt-dist' },
] as const;

describe.each(ENGINES)('open() of a sibling lesson file with a document present: $name', ({ dir }) => {
  let out = '';
  beforeAll(() => {
    // Evaluate the engine into the jsdom global the way runner.html does with <script> tags.
    // Each engine script starts `var Sk = Sk || {}`, so clear the global first.
    (globalThis as { Sk?: unknown }).Sk = undefined;
    (0, eval)(vendor(dir, 'skulpt.min.js'));
    (0, eval)(vendor(dir, 'skulpt-stdlib.js'));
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

  it('imports a sibling lesson file', async () => {
    const r = await runProgram(
      [
        { name: 'main.py', content: 'import helper\nprint(helper.twice(21))\n' },
        { name: 'helper.py', content: 'def twice(n):\n    return n * 2\n' },
      ],
      'main.py',
    );
    expect(out).toBe('42\n');
    expect(r.status).toBe('ok');
  });
});
