import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { imageAttempts } from '../../core/src/asset-images';
import { buildAssetImageUrl, buildLatestAssetImageUrl } from '../../core/src/wayback-url';

const URL1 = 'https://trinket.io/proxy/https://trinket-user-assets.trinket.io/aa-bb.png';

describe('imageAttempts (Req 32.1)', () => {
  it('gives latest, the lesson timestamp, then the shutdown, in that order', () => {
    const a = imageAttempts('20200102030405', URL1);
    expect(a.map((x) => x.kind)).toEqual(['latest', 'lesson', 'shutdown']);
    expect(a.map((x) => x.url)).toEqual([
      `https://web.archive.org/web/2im_/${URL1}`,
      `https://web.archive.org/web/20200102030405im_/${URL1}`,
      `https://web.archive.org/web/20260831000000im_/${URL1}`,
    ]);
    expect(a[0]!.url).toBe(buildLatestAssetImageUrl(URL1));
    expect(a[1]!.url).toBe(buildAssetImageUrl('20200102030405', URL1));
  });

  it('leaves out a repeated timestamp and a timestamp that is not 14 digits', () => {
    expect(imageAttempts('20260831000000', URL1).map((x) => x.kind)).toEqual(['latest', 'lesson']);
    expect(imageAttempts('2', URL1).map((x) => x.kind)).toEqual(['latest', 'shutdown']);
    expect(imageAttempts('', URL1).map((x) => x.kind)).toEqual(['latest', 'shutdown']);
  });

  it('property: never throws, at most 3 attempts, no repeated address, always starts with the latest capture', () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (ts, url) => {
        const a = imageAttempts(ts, url);
        expect(a.length).toBeGreaterThanOrEqual(1);
        expect(a.length).toBeLessThanOrEqual(3);
        expect(new Set(a.map((x) => x.url)).size).toBe(a.length);
        expect(a[0]!.kind).toBe('latest');
      }),
    );
  });
});
