import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LIVE_URL, PROXY_URL } from '../../core/src/product';
import { PROXY_BLOCK_NAMES, proxyBlocks, readProxyBlocks, resolveProxyUrl } from '../../core/src/proxy-config';
import { PROXY_DOCS, liveUrlLine, liveUrlText, writeLiveUrlBlock } from '../../scripts/build-docs';
import { stripExempt } from './wording-rules';

const root = new URL('../../', import.meta.url).pathname;
const read = (f: string): string => readFileSync(`${root}${f}`, 'utf8');
const FILES = ['README.md', ...PROXY_DOCS]; // the template holds empty markers; README.md is its output
const fact = resolveProxyUrl({});

describe('the documents follow one fact about the proxy (Req 52.4)', () => {
  it('the fact is the constant when no variable is set', () => {
    expect(fact).toBe(PROXY_URL);
  });

  it('every marked block holds the text for the current fact', () => {
    const want = proxyBlocks(fact);
    let seen = 0;
    for (const f of FILES) {
      const blocks = readProxyBlocks(read(f));
      for (const name of PROXY_BLOCK_NAMES) {
        for (const body of blocks[name] ?? []) {
          seen += 1;
          expect(body, `${f} block ${name}`).toBe(want[name]);
        }
      }
    }
    expect(seen).toBe(PROXY_BLOCK_NAMES.length);
  });

  it('no document says outside a marked block that the proxy is, or is not, deployed', () => {
    const say = /(?:proxy[^.\n]{0,60}(?:is|isn't|is not|was|wasn't|was not)\s+(?:not\s+)?deployed|not deployed|isn't\s+deployed)/i;
    for (const f of ['README.md', 'docs/README.template.md', 'docs/submission.md', 'docs/kiro-usage.md', 'docs/adapter-contract.md', 'docs/runtime-fidelity.md', 'docs/fidelity.md', 'docs/html-lessons.md', 'proxy/README.md']) {
      const outside = read(f).replace(/<!-- proxy:([a-z-]+) -->[\s\S]*?<!-- \/proxy:\1 -->/g, ' ');
      const lines = stripExempt(outside).split('\n').filter((l) => say.test(l));
      expect(lines, `${f}`).toEqual([]);
    }
  });

  it('every state keeps the manual path as the fallback', () => {
    for (const url of [undefined, 'https://p.example/']) {
      for (const text of Object.values(proxyBlocks(url))) expect(text.length).toBeGreaterThan(20);
      expect(proxyBlocks(url).readme + proxyBlocks(url).submission).toMatch(/manual step/);
    }
  });
});

describe('the live address and the stale-text rules for the judge documents (Req 58.8, 58.9)', () => {
  it('README.md and docs/submission.md write the live address from LIVE_URL', () => {
    expect(read('README.md')).toContain(liveUrlLine(LIVE_URL));
    const submission = read('docs/submission.md');
    expect(submission).toContain(`<!-- live-url -->${liveUrlText(LIVE_URL)}<!-- /live-url -->`);
    expect(writeLiveUrlBlock(submission, LIVE_URL)).toBe(submission);
    expect(submission.match(/<!-- live-url -->/g)).toHaveLength(1);
    expect(liveUrlText('https://example.org/x/')).toBe('https://example.org/x/');
    expect(liveUrlText(undefined)).toMatch(/LIVE_URL/);
  });

  it('the index total in docs/submission.md is the manifest total', () => {
    const manifest = JSON.parse(read('app/public/index/manifest.json')) as { entryCount: number };
    expect(read('docs/submission.md')).toContain(`${manifest.entryCount.toLocaleString('en-US')} embed IDs with a capture`);
  });

  it('README.md, docs/submission.md and docs/kiro-usage.md hold no commit id and no count of sessions or commits', () => {
    const commitId = /\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7}\b/;
    const counted = /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\s+(?:sessions?|commits?)\b/i;
    for (const f of ['README.md', 'docs/submission.md', 'docs/kiro-usage.md']) {
      const lines = stripExempt(read(f)).split('\n');
      expect(lines.filter((l) => commitId.test(l)), `${f}: commit id`).toEqual([]);
      expect(lines.filter((l) => counted.test(l)), `${f}: count of sessions or commits`).toEqual([]);
    }
  });

  it('the first screen of README.md says what the page does and gives the steps to try it', () => {
    const top = read('README.md').split('\n').slice(0, 30).join('\n');
    expect(top).toMatch(/static\s+web page/);
    expect(top).toContain('## Try it (one press)');
    expect(top).toContain('Bring back a real worksheet');
  });
});
