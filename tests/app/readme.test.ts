import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../../core/src/product';
import { readReadmeInputs, renderReadme } from '../../scripts/build-docs';

const root = new URL('../../', import.meta.url).pathname;

describe('README (Req 31)', () => {
  const readme = readFileSync(`${root}README.md`, 'utf8');
  it('is the current output of `npm run build:docs`', () => {
    const { template, manifest, rows } = readReadmeInputs(root);
    expect(readme).toBe(renderReadme(template, { manifest, rows }));
  });
  it('has the live address in exactly one marked line', () => {
    expect(readme.match(/<!-- live-url -->/g)).toHaveLength(1);
    expect(readme.match(/<!-- \/live-url -->/g)).toHaveLength(1);
  });
  it('uses the product name from the one constant, and no other name', () => {
    expect(readme.startsWith(`# ${PRODUCT_NAME}\n`)).toBe(true);
    expect(readFileSync(`${root}app/index.html`, 'utf8')).toContain('__PRODUCT_NAME__');
    expect(readFileSync(`${root}app/index.html`, 'utf8')).not.toContain(PRODUCT_NAME);
  });
  it('states the measured numbers with their scope, and no random-sample claim', () => {
    expect(readme).toMatch(/60 embed IDs sampled[\s\S]*41[\s\S]*9 of those 41/);
    expect(readme).toContain('The 41 are not a random sample');
    expect(readme).not.toMatch(/22\s?%/);
  });
  it('carries the rights statement and the Internet Archive credit', () => {
    expect(readme).toContain("Internet Archive's terms of use govern");
    expect(readme).toContain('responsible for having the right to reuse it');
    expect(readme).toContain('Thank you to the Internet Archive');
    expect(readme).toContain('fflate');
  });
});
