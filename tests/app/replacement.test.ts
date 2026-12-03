import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  buildReplacementOffer,
  buildReplacementUrl,
  buildSnippet,
  copyToClipboard,
  escapeAttribute,
  reportLength,
  snippetTitle,
} from '../../app/src/ui/replacement';
import { FRAGMENT_LENGTH_LIMIT, decodeFragment, encodeFragment } from '../../core/src/fragment';

const SNIPPET_SHAPE =
  /^<iframe src="[^"<>]*" title="([^"<>]*)" width="100%" height="640" sandbox="allow-scripts" loading="lazy"><\/iframe>$/;

function unescapeAttribute(v: string): string {
  return v.replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&');
}

describe('buildReplacementUrl', () => {
  it('resolves against a GitHub Pages sub-path and drops query and hash', () => {
    expect(buildReplacementUrl('https://user.github.io/repo/?x=1#old', '1abc')).toBe(
      'https://user.github.io/repo/runner.html#1abc',
    );
    expect(buildReplacementUrl('https://user.github.io/repo/index.html', '#1abc')).toBe(
      'https://user.github.io/repo/runner.html#1abc',
    );
    expect(buildReplacementUrl('http://localhost:5173/', '1abc')).toBe('http://localhost:5173/runner.html#1abc');
  });

  it('keeps the fragment byte for byte and decodes back to the payload', () => {
    const payload = {
      files: [{ name: 'main.py', content: 'print("é ✓")\n' }],
      name: 'N',
      language: 'python',
      captureTimestamp: '20240115123456',
      originalUrl: 'https://trinket.io/embed/python/007ce36640',
    };
    const fragment = encodeFragment(payload);
    const url = buildReplacementUrl('https://x.test/app/', fragment);
    expect(new URL(url).hash).toBe('#' + fragment);
    const r = decodeFragment(new URL(url).hash.slice(1));
    expect(r.ok && r.payload.files).toEqual(payload.files);
  });
});

describe('snippet', () => {
  const url = 'https://x.test/app/runner.html#1abc';

  it('has a title naming the lesson, sandbox allow-scripts only, and size', () => {
    const s = buildSnippet(url, 'Turtle spiral');
    const m = SNIPPET_SHAPE.exec(s);
    expect(m?.[1]).toBe('Turtle spiral (archived Trinket lesson)');
    expect(s).not.toContain('allow-same-origin');
  });

  it('escapes hostile lesson names', () => {
    const hostile = '"><script>alert(1)</script> & \' onload="x" \n\t end';
    const s = buildSnippet(url, hostile);
    const m = SNIPPET_SHAPE.exec(s);
    expect(m).not.toBeNull();
    expect(m![1]).toContain('&quot;&gt;&lt;script&gt;');
    expect(m![1]).not.toMatch(/[\n\t]/);
    expect(s.match(/</g)?.length).toBe(2); // only the iframe open and close tags
  });

  it('falls back to a default title for a blank name', () => {
    expect(snippetTitle('  \n ')).toBe('Archived Trinket lesson');
  });

  it('escapeAttribute handles the four characters, & first', () => {
    expect(escapeAttribute('&lt;"<>')).toBe('&amp;lt;&quot;&lt;&gt;');
  });

  it('property: any name yields one well-formed iframe whose title unescapes to snippetTitle', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), (name) => {
        const s = buildSnippet(url, name);
        const m = SNIPPET_SHAPE.exec(s);
        expect(m).not.toBeNull();
        expect(unescapeAttribute(m![1]!)).toBe(snippetTitle(name));
      }),
    );
  });
});

describe('length limit', () => {
  const frag = (n: number): string => '1' + 'A'.repeat(n - 1);

  it('offers the URL within the limit and shows both numbers', () => {
    const o = buildReplacementOffer('https://x.test/', frag(FRAGMENT_LENGTH_LIMIT), 'L');
    expect(o.ok).toBe(true);
    expect(o.report.text).toContain(`${FRAGMENT_LENGTH_LIMIT} characters. Limit: ${FRAGMENT_LENGTH_LIMIT}`);
  });

  it('over the limit reports both numbers and offers nothing', () => {
    const o = buildReplacementOffer('https://x.test/', frag(FRAGMENT_LENGTH_LIMIT + 1), 'L');
    expect(o.ok).toBe(false);
    expect('url' in o).toBe(false);
    expect(o.report.text).toContain(String(FRAGMENT_LENGTH_LIMIT + 1));
    expect(o.report.text).toContain(`Limit: ${FRAGMENT_LENGTH_LIMIT}`);
  });

  it('does not count a leading #', () => {
    expect(reportLength('#' + frag(10)).length).toBe(10);
  });
});

describe('copyToClipboard', () => {
  it('returns true on success, false when missing, rejected, or throwing', async () => {
    let written = '';
    expect(await copyToClipboard('t', { writeText: async (x) => void (written = x) })).toBe(true);
    expect(written).toBe('t');
    expect(await copyToClipboard('t', undefined)).toBe(false);
    expect(await copyToClipboard('t', { writeText: () => Promise.reject(new Error('denied')) })).toBe(false);
    expect(
      await copyToClipboard('t', {
        writeText: () => {
          throw new Error('sync');
        },
      }),
    ).toBe(false);
  });
});
