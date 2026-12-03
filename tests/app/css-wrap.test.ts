import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Regression: at 320 px width the hint "https://trinket.io/embed/python/007ce36640" is one
// unbreakable word and made the whole page scroll sideways (scrollWidth 383 > 320).
describe('long strings wrap at phone width', () => {
  for (const file of ['base.css', 'runner.css']) {
    it(`${file} lets body text break long words`, () => {
      const css = readFileSync(new URL(`../../app/src/theme/${file}`, import.meta.url), 'utf8');
      const body = /(^|\n)body\s*\{[^}]*\}/.exec(css)?.[0] ?? '';
      expect(body).toMatch(/overflow-wrap:\s*anywhere/);
    });
  }
});
