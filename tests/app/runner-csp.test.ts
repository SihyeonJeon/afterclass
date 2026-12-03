import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { buildCsp, buildRunnerCsp, PROCESSING_STYLE_HASH } from '../../app/csp';

describe('runner CSP (Req 19.10)', () => {
  for (const dev of [false, true]) {
    it(`allows exactly one new origin, web.archive.org, in img-src only (dev=${dev})`, () => {
      const csp = buildRunnerCsp(dev);
      const directives = Object.fromEntries(
        csp.split('; ').map((d) => {
          const [name, ...rest] = d.split(' ');
          return [name, rest];
        }),
      ) as Record<string, string[]>;
      expect(directives['img-src']).toEqual(["'self'", 'data:', 'https://web.archive.org']);
      // No host name or scheme-origin appears anywhere else in production.
      const hosts = csp.match(/https?:\/\/[^\s;]+/g) ?? [];
      expect(hosts).toEqual(['https://web.archive.org']);
      expect(directives['frame-src']).toEqual(["'none'"]);
      expect(directives['default-src']).toEqual(["'none'"]);
      expect(directives['script-src']).toEqual(["'self'", "'unsafe-eval'"]);
    });
  }

  it('production connect-src stays none', () => {
    expect(buildRunnerCsp(false)).toContain("connect-src 'none'");
  });

  it('production style-src has no unsafe-inline and allows exactly one inline element by hash (Req 33.2)', () => {
    const csp = buildRunnerCsp(false);
    const style = csp.split('; ').find((d) => d.startsWith('style-src '));
    expect(style).toBe(`style-src 'self' ${PROCESSING_STYLE_HASH}`);
    expect(csp).not.toContain("'unsafe-inline'");
    expect(buildCsp(undefined, false)).not.toContain("'unsafe-inline'");
  });

  it('the hash is the hash of the style text Processing.js inserts', () => {
    const src = readFileSync('app/public/vendor/processing-sk/processing.min.js', 'utf8');
    const m = /\.innerHTML=('@font-face[\s\S]*?\}")\s*,\s*\w+\.head\.appendChild/.exec(src);
    expect(m).not.toBeNull();
    // The vendored file holds a string expression; evaluate only that expression.
    const text = new Function(`return ${m![1]}`)() as string;
    expect(text.startsWith('@font-face')).toBe(true);
    expect(`'sha256-${createHash('sha256').update(text).digest('base64')}'`).toBe(PROCESSING_STYLE_HASH);
  });
});
