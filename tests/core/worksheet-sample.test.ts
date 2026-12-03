import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isTrinketId } from '../../core/src/ids';
import { findEmbedRanges, rewriteDocument } from '../../core/src/rewrite';
import { parseReferences } from '../../core/src/parse-refs';
import {
  ORIENTATION_SAMPLE_ID,
  WORKSHEET_ATTRIBUTION,
  WORKSHEET_SAMPLE_IDS,
  worksheetSampleAddress,
  worksheetSampleDocument,
} from '../../core/src/worksheet-sample';

describe('the first-run worksheet (Req 59.2)', () => {
  it('lists 14 distinct Trinket IDs, the sparkles lesson first', () => {
    expect(WORKSHEET_SAMPLE_IDS).toHaveLength(14);
    expect(new Set(WORKSHEET_SAMPLE_IDS).size).toBe(14);
    expect(WORKSHEET_SAMPLE_IDS.every(isTrinketId)).toBe(true);
    expect(WORKSHEET_SAMPLE_IDS[0]).toBe('5cab63c3da');
    expect(WORKSHEET_SAMPLE_IDS).toContain(ORIENTATION_SAMPLE_ID);
  });

  it('names the author and the licence', () => {
    expect(WORKSHEET_ATTRIBUTION.author).toBe('Raspberry Pi Foundation');
    expect(WORKSHEET_ATTRIBUTION.licence).toBe('CC BY-SA 4.0');
    expect(WORKSHEET_ATTRIBUTION.licenceUrl).toBe('https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('builds a document in which the page finds exactly the 14 embeds and rewrites each', () => {
    const doc = worksheetSampleDocument();
    expect(parseReferences(doc).map((r) => r.trinketId)).toEqual([...WORKSHEET_SAMPLE_IDS]);
    const ranges = findEmbedRanges(doc);
    expect(ranges).toHaveLength(14);
    const map = new Map(ranges.map((r) => [r.key, { url: 'https://example.org/r#x', snippet: '<iframe src="https://example.org/r#x"></iframe>' }]));
    const out = rewriteDocument(doc, map);
    expect(out.replaced).toBe(14);
    expect(out.text).not.toContain('trinket.io');
  });

  it('holds only addresses and attribution: no lesson text, no title, no prose of the worksheet', () => {
    const source = readFileSync(new URL('../../core/src/worksheet-sample.ts', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '');
    const literals = [...source.matchAll(/(["`])((?:\\.|(?!\1)[^\\])*)\1/g)].map((m) => m[2]!);
    const allowed = [
      /^[0-9a-f]{10}$/, // an embed ID
      /^https:\/\/trinket\.io\/embed\/python\/\$\{id\}$/,
      /^https:\/\/github\.com\/raspberrypilearning\/[a-z-]+$/,
      /^https:\/\/creativecommons\.org\/licenses\/by-sa\/4\.0\/$/,
      /^Raspberry Pi Foundation$/,
      /^CC BY-SA 4\.0$/,
      /^Embeds from guides by the \$\{a\.author\}, \$\{a\.licence\} \(\$\{a\.licenceUrl\}\)\.$/,
      /^<iframe src="\$\{worksheetSampleAddress\(id\)\}" width="100%" height="400" frameborder="0" allowfullscreen><\/iframe>$/,
      /^\\n\\n$/,
      /^\\n$/,
    ];
    const strangers = literals.filter((t) => !allowed.some((re) => re.test(t)));
    expect(strangers).toEqual([]);
    expect(worksheetSampleAddress('5cab63c3da')).toBe('https://trinket.io/embed/python/5cab63c3da');
  });
});
