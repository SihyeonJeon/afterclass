import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import { ARCHIVED_IMAGE_ORIGIN, build, buildAssetImageUrl, validate } from '../../core/src/wayback-url';

const ts = fc.string({ unit: fc.constantFrom(...'0123456789'.split('')), minLength: 14, maxLength: 14 });
const tailChar = fc.constantFrom(
  ...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_~'.split(''),
);
// Plain embed tails like `python/007ce36640` with an optional query string.
const tail = fc
  .tuple(
    fc.array(fc.string({ unit: tailChar, minLength: 1, maxLength: 12 }), { minLength: 1, maxLength: 3 }),
    fc.option(fc.string({ unit: tailChar, minLength: 1, maxLength: 10 }), { nil: undefined }),
  )
  .map(([segs, q]) => segs.join('/') + (q ? `?toggleCode=${q}` : ''));
const original = tail.map((t) => `https://trinket.io/embed/${t}`);

describe('wayback-url properties', () => {
  // Feature: embed-resurrection, Property 8: Wayback URL build/validate round trip
  // **Validates: Requirements 3.9, 12.1, 12.3, 12.4**
  it('validate accepts every built URL', () => {
    fc.assert(
      fc.property(ts, original, (t, o) => {
        const url = build(t, o);
        expect(url).toBe(`https://web.archive.org/web/${t}id_/${o}`);
        expect(validate(url)).toEqual({ ok: true });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 8: Wayback URL build/validate round trip (rejections)
  // **Validates: Requirements 3.9, 12.1, 12.3, 12.4**
  it('validate rejects every malformed shape', () => {
    const good = (t: string, o: string) => `https://web.archive.org/web/${t}id_/${o}`;
    const bad = fc
      .tuple(ts, original, fc.integer({ min: 0, max: 9 }), fc.integer({ min: 1, max: 13 }))
      .map(([t, o, kind, n]) => {
        switch (kind) {
          case 0: return good(t, o).replace('web.archive.org', 'evil.example');
          case 1: return good(t.slice(0, n), o);
          case 2: return good(t + '5', o);
          case 3: return good(t, o).replace('id_/', '/');
          case 4: return good(t, o.replace('trinket.io', 'evil.example'));
          case 5: return good(t, o.replace('https://trinket.io', 'https://user@trinket.io'));
          case 6: return good(t, o.replace('trinket.io', 'trinket.io:8080'));
          case 7: return good(t, o.replace('https:', 'http:'));
          case 8: return good(t, o).replace('https://web', 'http://web');
          default: return good(t, o).replace('web.archive.org', 'user@web.archive.org');
        }
      });
    fc.assert(
      fc.property(bad, (u) => {
        expect(validate(u).ok).toBe(false);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 8: Wayback URL build/validate round trip (arbitrary input)
  // **Validates: Requirements 3.9, 12.1, 12.3, 12.4**
  it('validate never throws on arbitrary strings and build only returns accepted URLs', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'binary' }), fc.string({ unit: 'binary' }), (a, b) => {
        expect(() => validate(a)).not.toThrow();
        try {
          expect(validate(build(a, b)).ok).toBe(true);
        } catch (e) {
          expect(e).toBeInstanceOf(RangeError);
        }
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 21: Archived image URL has the im_ capture shape
  // **Validates: Requirements 19.1, 19.6**
  it('buildAssetImageUrl returns web.archive.org/web/<ts>im_/<url> with both inputs unmodified', () => {
    fc.assert(
      fc.property(ts, fc.string({ unit: 'binary' }), (stamp, assetUrl) => {
        const url = buildAssetImageUrl(stamp, assetUrl);
        expect(url).toBe(`${ARCHIVED_IMAGE_ORIGIN}/web/${stamp}im_/${assetUrl}`);
        expect(url.startsWith('https://web.archive.org/web/')).toBe(true);
        expect(url.slice('https://web.archive.org/web/'.length + 14)).toBe(`im_/${assetUrl}`);
      }),
      { numRuns: 100 },
    );
  });

  it('buildAssetImageUrl rejects a timestamp that is not exactly 14 digits', () => {
    fc.assert(
      fc.property(
        fc.string({ unit: 'binary' }).filter((t) => !/^\d{14}$/.test(t)),
        fc.string(),
        (stamp, assetUrl) => {
          expect(() => buildAssetImageUrl(stamp, assetUrl)).toThrow(RangeError);
        },
      ),
      { numRuns: 100 },
    );
  });
});
