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
  it('keeps the 60 / 41 / 9 sample as one observation with its scope, and no random-sample claim (Req 26.2)', () => {
    expect(readme).toMatch(/\*\*One sample of embed IDs\.\*\*[^\n]*\n?[^\n]*60 embed IDs sampled[\s\S]*?9 of those 41/);
    expect(readme).toContain("The 41 aren't a random sample");
    expect(readme).not.toMatch(/22\s?%/);
  });
  it('states no recovery rate for embeds in general (Req 26.1, 26.3)', () => {
    expect(readme).not.toMatch(/most (dead )?embeds|cannot be recovered|can't be recovered|were not kept/i);
    const template = readFileSync(`${root}docs/README.template.md`, 'utf8');
    expect(template).not.toMatch(/most (dead )?embeds|cannot be recovered|can't be recovered|were not kept/i);
  });
  it('describes the one-press first run and the fallback (Req 59)', () => {
    expect(readme).toContain('Bring back a real worksheet');
    expect(readme).toContain('Try the real worksheet again');
    expect(readme).toContain('core/src/worksheet-sample.ts');
  });
  it('carries the rights statement and the Internet Archive credit', () => {
    expect(readme).toContain("Internet Archive's terms of use govern");
    expect(readme).toContain('responsible for having the right to reuse it');
    expect(readme).toContain('Thank you to the Internet Archive');
    expect(readme).toContain('fflate');
  });
});
