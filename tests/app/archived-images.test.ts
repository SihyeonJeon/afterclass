import { describe, expect, it, vi } from 'vitest';
import {
  assetsUsedBy,
  createAssetLookup,
  modeStateText,
  preloadArchivedImages,
} from '../../app/src/runner/archived-images';
import { planReplacement } from '../../app/src/ui/replacement';
import { assetAvailability } from '../../core/src/fidelity';
import { decodeFragment, FRAGMENT_LENGTH_LIMIT } from '../../core/src/fragment';

const refs = [
  { name: 'sprite.png', url: 'https://assets.example.invalid/a/sprite.png' },
  { name: 'unused.png', url: 'https://assets.example.invalid/a/unused.png' },
];

describe('no request before opt-in (Req 19.7)', () => {
  it('mode off: neither the image loader nor fetch is called', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const loader = vi.fn(() => Promise.resolve({}));
    const r = await preloadArchivedImages(false, refs, '20200102030405', loader, () => Promise.resolve('blank'), () => {});
    expect(loader).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(r.requested).toEqual([]);
    expect(r.images.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('mode on: only used assets are requested, as im_ capture URLs', async () => {
    const loader = vi.fn((url: string) => Promise.resolve({ url }));
    const used = assetsUsedBy("screen.addshape('sprite.png')", refs);
    expect(used.map((u) => u.name)).toEqual(['sprite.png']);
    const r = await preloadArchivedImages(true, used, '20200102030405', loader, () => Promise.resolve('blank'), () => {});
    expect(r.requested).toEqual([
      'https://web.archive.org/web/20200102030405im_/https://assets.example.invalid/a/sprite.png',
    ]);
    expect(createAssetLookup(r.images)('sprite.png')).toEqual({ url: r.requested[0] });
  });
});

describe('failed image (Req 19.8)', () => {
  it('names the asset, substitutes a blank image and keeps going', async () => {
    const failures: string[] = [];
    const loader = (url: string) => (url.includes('unused') ? Promise.reject(new Error('x')) : Promise.resolve('ok'));
    const r = await preloadArchivedImages(true, refs, '20200102030405', loader, () => Promise.resolve('blank'), (n) => failures.push(n));
    expect(failures).toEqual(['unused.png']);
    expect(r.failed).toEqual(['unused.png']);
    expect(r.images.get('unused.png')).toBe('blank');
    expect(r.images.get('sprite.png')).toBe('ok');
  });

  it('a bad capture timestamp counts as a failed asset without a request', async () => {
    const loader = vi.fn();
    const r = await preloadArchivedImages(true, refs, 'not-a-timestamp', loader, () => Promise.resolve('blank'), () => {});
    expect(loader).not.toHaveBeenCalled();
    expect(r.failed).toEqual(['sprite.png', 'unused.png']);
  });
});

describe('over-limit fallback (Req 19.13)', () => {
  const base = { files: [{ name: 'main.py', content: 'print(1)' }], name: 'n', language: 'python', captureTimestamp: '20200102030405', originalUrl: '' };

  it('keeps references and the flag when they fit', () => {
    const plan = planReplacement({ ...base, assetReferences: refs }, true);
    expect(plan.droppedReferences).toBe(false);
    const d = decodeFragment(plan.fragment);
    expect(d.ok && d.payload.archivedImageMode).toBe(true);
    expect(d.ok && d.payload.assetReferences).toEqual(refs);
  });

  it('mode off is not recorded', () => {
    const d = decodeFragment(planReplacement({ ...base, assetReferences: refs }, false).fragment);
    expect(d.ok && d.payload.archivedImageMode).toBeUndefined();
  });

  it('too long: reports both lengths and offers the link without references and with the mode off', () => {
    // Incompressible-looking addresses so 20 of them push the fragment over the limit.
    let seed = 12345;
    const rnd = (): string => {
      let s = '';
      for (let i = 0; i < 70; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        s += 'abcdefghijklmnopqrstuvwxyz0123456789'[seed % 36];
      }
      return s;
    };
    const many = Array.from({ length: 20 }, (_, i) => ({ name: `a${i}.png`, url: `https://x.invalid/${rnd()}` }));
    const plan = planReplacement({ ...base, assetReferences: many }, true, 1200);
    expect(plan.droppedReferences).toBe(true);
    expect(plan.note).toMatch(/the link is \d+ characters and the limit is 1200 characters/);
    expect(plan.note).toMatch(/\(\d+ characters\)/);
    const d = decodeFragment(plan.fragment);
    expect(d.ok && d.payload.assetReferences).toBeUndefined();
    expect(d.ok && d.payload.archivedImageMode).toBeUndefined();
    expect(plan.fragment.length).toBeLessThanOrEqual(FRAGMENT_LENGTH_LIMIT);
  });
});

describe('availability text (Req 19.2)', () => {
  const idx = { archived: new Set(['https://a.invalid/1']), noCapture: new Set(['https://a.invalid/2']) };
  it('has one text per case and never needs a request', () => {
    expect(assetAvailability('https://a.invalid/1', idx)).toBe('archived copy available');
    expect(assetAvailability('https://a.invalid/2', idx)).toBe('no archived copy found');
    expect(assetAvailability('https://a.invalid/3', idx)).toBe('availability unknown');
    expect(assetAvailability('https://a.invalid/1', null)).toBe('availability unknown');
  });
});

describe('mode text', () => {
  it('says whether requests happen', () => {
    expect(modeStateText(false)).toContain('off');
    expect(modeStateText(true)).toContain('on');
  });
});
