import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const root = (p: string): string => new URL(`../../${p}`, import.meta.url).pathname;

describe('third-party notices (Req 30.7)', () => {
  const text = readFileSync(root('THIRD_PARTY_NOTICES.md'), 'utf8');
  it('the page copy matches the root copy', () => {
    expect(readFileSync(root('app/public/THIRD_PARTY_NOTICES.md'), 'utf8')).toBe(text);
  });
  it('names each vendored typeface and fflate with a licence', () => {
    for (const name of ['Fraunces', 'Atkinson Hyperlegible', 'fflate', 'SIL Open Font License']) expect(text).toContain(name);
  });
  it('ships the font files and their licence texts, and no stylesheet names another origin', () => {
    for (const f of ['fraunces-latin-wonk-normal.woff2', 'atkinson-hyperlegible-latin-400-normal.woff2', 'atkinson-hyperlegible-latin-700-normal.woff2', 'LICENSE-Fraunces.txt', 'LICENSE-AtkinsonHyperlegible.txt']) {
      expect(existsSync(root(`app/src/theme/fonts/${f}`)), f).toBe(true);
    }
    for (const css of ['fonts.css', 'base.css', 'runner.css']) {
      expect(readFileSync(root(`app/src/theme/${css}`), 'utf8')).not.toMatch(/(?<!xmlns=')https?:\/\//);
    }
  });
});
