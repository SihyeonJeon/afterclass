import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assetsUsedBy,
  createAssetLookup,
  describeAssetResult,
  IMAGE_ASSET_TIMEOUT_MS,
  IMAGE_ATTEMPT_TIMEOUT_MS,
  modeStateText,
  preloadArchivedImages,
  progressText,
  stallText,
  summaryLine,
  type StallInfo,
} from '../../app/src/runner/archived-images';
import { planReplacement } from '../../app/src/ui/replacement';
import { assetAvailability } from '../../core/src/fidelity';
import { decodeFragment, FRAGMENT_LENGTH_LIMIT } from '../../core/src/fragment';

const refs = [
  { name: 'sprite.png', url: 'https://assets.example.invalid/a/sprite.png' },
  { name: 'unused.png', url: 'https://assets.example.invalid/a/unused.png' },
];

const blank = () => Promise.resolve('blank');
const TS = '20200102030405';
const latest = (u: string) => `https://web.archive.org/web/2im_/${u}`;
const atLesson = (u: string) => `https://web.archive.org/web/${TS}im_/${u}`;
const atShutdown = (u: string) => `https://web.archive.org/web/20260831000000im_/${u}`;

describe('no request before opt-in (Req 19.7)', () => {
  it('mode off: neither the image loader nor fetch is called', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const loader = vi.fn(() => Promise.resolve({}));
    const r = await preloadArchivedImages({ mode: false, assets: refs, captureTimestamp: TS, loadImage: loader, blank });
    expect(loader).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(r.requested).toEqual([]);
    expect(r.images.size).toBe(0);
    vi.unstubAllGlobals();
  });

  it('mode on: the latest capture is asked first, as an im_ address, and a success stops there', async () => {
    const loader = vi.fn((url: string) => Promise.resolve({ url }));
    const r = await preloadArchivedImages({ mode: true, assets: [refs[0]!], captureTimestamp: TS, loadImage: loader, blank });
    expect(r.requested).toEqual([latest(refs[0]!.url)]);
    expect(r.results).toEqual([{ name: 'sprite.png', outcome: 'loaded', attempt: 'latest', url: r.requested[0], tried: 1 }]);
    expect(createAssetLookup(r.images)('sprite.png')).toEqual({ url: r.requested[0] });
  });
});

describe('which assets load (Req 32.3)', () => {
  it('loads every asset of the list, also those whose names are not in the source', async () => {
    const loader = vi.fn((url: string) => Promise.resolve({ url }));
    const code = "for i in range(2):\n    img = loadImage('prefix_' + str(i) + '.png')";
    const list = [0, 1, 2].map((i) => ({ name: `prefix_${i}.png`, url: `https://a.invalid/${i}.png` }));
    const r = await preloadArchivedImages({ mode: true, assets: list, captureTimestamp: TS, loadImage: loader, blank });
    expect(r.results.map((x) => x.name)).toEqual(['prefix_0.png', 'prefix_1.png', 'prefix_2.png']);
    expect([...r.images.keys()]).toEqual(['prefix_0.png', 'prefix_1.png', 'prefix_2.png']);
    // The failure note still names images when no name appears in the source.
    expect(assetsUsedBy(code, list)).toEqual(list);
  });

  it('assetsUsedBy keeps the literal matches when there are some', () => {
    expect(assetsUsedBy("screen.addshape('sprite.png')", refs).map((u) => u.name)).toEqual(['sprite.png']);
  });
});

describe('the attempt rule (Req 32.1, 32.2)', () => {
  it('the first attempt fails, the second loads, and the result says which', async () => {
    const asset = refs[0]!;
    const loader = vi.fn((url: string) => (url === latest(asset.url) ? Promise.reject(new Error('500 html')) : Promise.resolve({ url })));
    const r = await preloadArchivedImages({ mode: true, assets: [asset], captureTimestamp: TS, loadImage: loader, blank });
    expect(r.requested).toEqual([latest(asset.url), atLesson(asset.url)]);
    expect(r.results[0]).toMatchObject({ outcome: 'loaded', attempt: 'lesson', tried: 2 });
    expect(describeAssetResult(r.results[0]!)).toBe("loaded (capture from the lesson's date, attempt 2)");
  });

  it('three failures: the asset is named, a blank image is used, and 3 requests were made', async () => {
    const failures: string[] = [];
    const asset = refs[0]!;
    const r = await preloadArchivedImages({
      mode: true, assets: [asset], captureTimestamp: TS, loadImage: () => Promise.reject(new Error('x')), blank,
      onProgress: (p) => failures.push(progressText(p)),
    });
    expect(r.requested).toEqual([latest(asset.url), atLesson(asset.url), atShutdown(asset.url)]);
    expect(r.failed).toEqual(['sprite.png']);
    expect(r.images.get('sprite.png')).toBe('blank');
    expect(describeAssetResult(r.results[0]!)).toBe('not loaded (tried 3 captures)');
    expect(failures.at(-1)).toBe('0 of 1 image loaded, 1 not loaded');
  });

  it('a bad lesson timestamp leaves out that attempt only', async () => {
    const loader = vi.fn(() => Promise.reject(new Error('x')));
    const r = await preloadArchivedImages({ mode: true, assets: [refs[0]!], captureTimestamp: 'not-a-timestamp', loadImage: loader, blank });
    expect(r.requested).toEqual([latest(refs[0]!.url), atShutdown(refs[0]!.url)]);
  });

  it('summary line counts per attempt kind and names the failures', () => {
    const line = summaryLine([
      { name: 'a', outcome: 'loaded', attempt: 'latest', tried: 1 },
      { name: 'b', outcome: 'loaded', attempt: 'lesson', tried: 2 },
      { name: 'c', outcome: 'failed', tried: 3 },
    ]);
    expect(line).toBe("2 of 3 images loaded (1 from the latest capture, 1 from the capture from the lesson's date). Not loaded: c.");
  });
});

describe('parallel loading, progress and time limits (Req 32.4-32.6)', () => {
  afterEach(() => vi.useRealTimers());
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `s${i}.png`, url: `https://a.invalid/${i}.png` }));

  it('never has more than 6 in flight, loads all 21, and reports each settled asset', async () => {
    let inFlight = 0;
    let peak = 0;
    const loader = (url: string) =>
      new Promise((resolve) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        setTimeout(() => {
          inFlight--;
          resolve({ url });
        }, 5);
      });
    const seen: string[] = [];
    const r = await preloadArchivedImages({ mode: true, assets: many(21), captureTimestamp: TS, loadImage: loader, blank, onProgress: (p) => seen.push(progressText(p)) });
    expect(peak).toBe(6);
    expect(r.results.every((x) => x.outcome === 'loaded')).toBe(true);
    expect(seen[0]).toBe('0 of 21 images loaded');
    expect(seen).toContain('7 of 21 images loaded');
    expect(seen.at(-1)).toBe('21 of 21 images loaded');
  });

  it('an image that never answers fails after 30 s per attempt and 45 s in all; the others are not held up', async () => {
    vi.useFakeTimers();
    expect([IMAGE_ATTEMPT_TIMEOUT_MS, IMAGE_ASSET_TIMEOUT_MS]).toEqual([30000, 45000]);
    const hang = many(1)[0]!;
    const ok = { name: 'ok.png', url: 'https://a.invalid/ok.png' };
    const loader = (url: string) => (url.includes('/0.png') ? new Promise(() => {}) : Promise.resolve({ url }));
    const p = preloadArchivedImages({ mode: true, assets: [hang, ok], captureTimestamp: TS, loadImage: loader, blank });
    await vi.advanceTimersByTimeAsync(44999);
    let settled = false;
    void p.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1001); // 45 s: attempt 1 (30 s) and attempt 2 cut at the 45 s budget
    const r = await p;
    expect(r.results.map((x) => [x.name, x.outcome, x.tried])).toEqual([['s0.png', 'failed', 2], ['ok.png', 'loaded', 1]]);
  });

  it('a load that takes 16 s, the longest the probe measured, still loads', async () => {
    vi.useFakeTimers();
    const slow = (url: string) => new Promise((resolve) => setTimeout(() => resolve({ url }), 16900));
    const p = preloadArchivedImages({ mode: true, assets: many(1), captureTimestamp: TS, loadImage: slow, blank });
    await vi.advanceTimersByTimeAsync(16900);
    const r = await p;
    expect(r.results[0]).toMatchObject({ outcome: 'loaded', tried: 1 });
  });

  it('aborting settles everything as failed without starting new requests', async () => {
    const control = new AbortController();
    const loader = vi.fn((_url: string, signal?: AbortSignal) => new Promise((_ok, fail) => signal?.addEventListener('abort', () => fail(new Error('cancelled')))));
    const p = preloadArchivedImages({ mode: true, assets: many(10), captureTimestamp: TS, loadImage: loader, blank, signal: control.signal });
    await Promise.resolve();
    control.abort();
    const r = await p;
    expect(r.results.every((x) => x.outcome === 'failed')).toBe(true);
    expect(loader.mock.calls.length).toBeLessThanOrEqual(6);
  });
});

describe('progress text', () => {
  it('names loaded and not loaded', () => {
    expect(progressText({ loaded: 7, failed: 0, total: 21 })).toBe('7 of 21 images loaded');
    expect(progressText({ loaded: 18, failed: 3, total: 21 })).toBe('18 of 21 images loaded, 3 not loaded');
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

describe('asking before the rest when the first assets all fail (Req 37.4-37.6)', () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `s${i}.png`, url: `https://a.invalid/${i}.png` }));
  const fails = (log: string[]) => (url: string) => {
    log.push(url);
    return Promise.reject(new Error('no'));
  };

  it('stops after 3 failed assets, asks once, and sends no request for the others until answered', async () => {
    const log: string[] = [];
    let answer!: (v: boolean) => void;
    const asked: StallInfo[] = [];
    const onStall = (i: StallInfo) => {
      asked.push(i);
      return new Promise<boolean>((r) => (answer = r));
    };
    const p = preloadArchivedImages({ mode: true, assets: many(21), captureTimestamp: TS, loadImage: fails(log), blank, concurrency: 1, onStall });
    await new Promise((r) => setTimeout(r, 20));
    expect(asked).toEqual([{ settled: 3, remaining: 18 }]);
    expect(log.length).toBe(9); // 3 assets x 3 attempts, nothing for asset 4
    expect(log.some((u) => u.includes('/3.png'))).toBe(false);
    answer(true);
    const r = await p;
    expect(asked.length).toBe(1);
    expect(r.results.length).toBe(21);
    expect(log.length).toBe(63);
    expect(r.results.every((x) => x.skipped === undefined && x.tried === 3)).toBe(true);
  });

  it('skip: the rest are settled as skipped with no request', async () => {
    const log: string[] = [];
    const r = await preloadArchivedImages({ mode: true, assets: many(21), captureTimestamp: TS, loadImage: fails(log), blank, concurrency: 1, onStall: async () => false });
    expect(log.length).toBe(9);
    expect(r.results.filter((x) => x.skipped === true).length).toBe(18);
    expect(r.failed.length).toBe(21);
    expect(describeAssetResult(r.results[5]!)).toBe('not loaded (skipped, no request was made)');
    expect(describeAssetResult(r.results[0]!)).toBe('not loaded (tried 3 captures)');
  });

  it('never asks once an asset has loaded', async () => {
    const onStall = vi.fn(async () => true);
    const loader = (url: string) => (url.includes('/0.png') ? Promise.resolve({ url }) : Promise.reject(new Error('no')));
    await preloadArchivedImages({ mode: true, assets: many(10), captureTimestamp: TS, loadImage: loader, blank, concurrency: 1, onStall });
    expect(onStall).not.toHaveBeenCalled();
  });

  it('asks at most once, and not when nothing is left to try', async () => {
    const onStall = vi.fn(async () => true);
    await preloadArchivedImages({ mode: true, assets: many(8), captureTimestamp: TS, loadImage: fails([]), blank, concurrency: 2, onStall });
    expect(onStall).toHaveBeenCalledTimes(1);
    const again = vi.fn(async () => true);
    await preloadArchivedImages({ mode: true, assets: many(3), captureTimestamp: TS, loadImage: fails([]), blank, concurrency: 1, onStall: again });
    expect(again).not.toHaveBeenCalled();
  });

  it('the question names the numbers', () => {
    expect(stallText({ settled: 3, remaining: 18 })).toMatch(/first 3 images.*18 more images are still to try/);
    expect(stallText({ settled: 3, remaining: 1 })).toMatch(/1 more image is still/);
  });
});
