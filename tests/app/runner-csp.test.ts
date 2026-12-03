import { describe, expect, it } from 'vitest';
import { buildRunnerCsp } from '../../app/csp';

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
});
