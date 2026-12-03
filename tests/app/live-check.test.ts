import { describe, expect, it } from 'vitest';
import { createAvailabilityFetch, runLiveChecks } from '../../app/src/adapters/live-check';
import { buildCsp } from '../../app/csp';
import type { EmbedReference, LookupResult } from '../../core/src/types';

const miss = (id: string, over: Partial<EmbedReference> = {}): LookupResult => ({
  reference: { trinketId: id, typeSegment: 'python', occurrenceCount: 1, ...over },
  status: 'not captured',
});
const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `00000000${String(i).padStart(2, '0')}`);
const answerNothing = async (): Promise<Response> => new Response(JSON.stringify({ archived_snapshots: {} }), { status: 200 });

describe('live check adapter', () => {
  it('requests only archive.org/wayback/available, with no cookies and no referrer', async () => {
    const seen: { url: string; init: RequestInit | undefined }[] = [];
    await runLiveChecks([miss('007ce36640')], {
      fetch: (async (u: string, init?: RequestInit) => { seen.push({ url: u, init }); return answerNothing(); }) as unknown as typeof fetch,
    });
    expect(seen.length).toBeGreaterThan(0);
    for (const s of seen) {
      expect(s.url.startsWith('https://archive.org/wayback/available?')).toBe(true);
      expect(s.init?.credentials).toBe('omit');
      expect(s.init?.referrerPolicy).toBe('no-referrer');
    }
  });

  it('refuses any other address', async () => {
    const get = createAvailabilityFetch((async () => answerNothing()) as unknown as typeof fetch, 1000);
    await expect(get('https://example.org/')).rejects.toThrow();
    await expect(get('https://archive.org/other')).rejects.toThrow();
  });

  it('does not check references that are not index misses', async () => {
    let calls = 0;
    const results: LookupResult[] = [
      { reference: miss('a').reference, status: 'recoverable' },
      { reference: miss('b').reference, status: 'lookup unavailable' },
      { ...miss('c'), capturedType: 'python3' },
    ];
    const out = await runLiveChecks(results, { fetch: (async () => { calls++; return answerNothing(); }) as unknown as typeof fetch });
    expect(calls).toBe(0);
    expect(out).toEqual(results);
  });

  it('checks at most 100 references and marks the rest as not checked', async () => {
    const results = ids(103).map((id) => miss(id));
    const out = await runLiveChecks(results, { fetch: (async () => answerNothing()) as unknown as typeof fetch });
    expect(out.slice(0, 100).every((r) => r.status === 'not captured' && r.basis === 'live check nothing')).toBe(true);
    expect(out.slice(100).every((r) => r.status === 'lookup unavailable' && r.basis === 'live check skipped')).toBe(true);
  });

  it('keeps at most 4 requests in flight', async () => {
    let now = 0;
    let peak = 0;
    await runLiveChecks(ids(20).map((id) => miss(id)), {
      fetch: (async () => {
        now++;
        peak = Math.max(peak, now);
        await new Promise((r) => setTimeout(r, 3));
        now--;
        return answerNothing();
      }) as unknown as typeof fetch,
    });
    expect(peak).toBeLessThanOrEqual(4);
    expect(peak).toBeGreaterThan(1);
  });

  it('a failed request or an HTTP error makes that reference unavailable and the others carry on', async () => {
    const results = [miss('0000000001'), miss('0000000002'), miss('0000000003')];
    const out = await runLiveChecks(results, {
      fetch: (async (u: string) => {
        if (u.includes('0000000001')) throw new TypeError('offline');
        if (u.includes('0000000002')) return new Response('x', { status: 503 });
        return answerNothing();
      }) as unknown as typeof fetch,
    });
    expect(out.map((r) => r.status)).toEqual(['lookup unavailable', 'lookup unavailable', 'not captured']);
  });

  it('a request that takes too long is abandoned', async () => {
    const out = await runLiveChecks([miss('0000000001')], {
      timeoutMs: 20,
      fetch: ((_u: string, init?: RequestInit) =>
        new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('t', 'TimeoutError'))))) as unknown as typeof fetch,
    });
    expect(out[0]?.status).toBe('lookup unavailable');
  });

  it('finds a capture and returns it as recoverable with its entry', async () => {
    const out = await runLiveChecks([miss('007ce36640')], {
      fetch: (async () =>
        new Response(JSON.stringify({
          archived_snapshots: { closest: { status: '200', available: true, timestamp: '20250211183314', url: 'http://web.archive.org/web/20250211183314/https://trinket.io/embed/python/007ce36640' } },
        }))) as unknown as typeof fetch,
    });
    expect(out[0]).toMatchObject({ status: 'recoverable', basis: 'live check found', entry: { newestCaptureTimestamp: '20250211183314' } });
  });
});

describe('page CSP (Req 25.7)', () => {
  it('connect-src allows the app, and archive.org for the live check, and no other host', () => {
    const csp = buildCsp(undefined, false);
    const connect = csp.split('; ').find((d) => d.startsWith('connect-src')) ?? '';
    expect(connect).toBe("connect-src 'self' https://archive.org");
    expect(csp.match(/https?:\/\/[^\s;]+/g)).toEqual(['https://archive.org']);
  });
  it('adds the configured proxy origin as well, and nothing else', () => {
    const connect = buildCsp('https://proxy.example/fetch', false).split('; ').find((d) => d.startsWith('connect-src'));
    expect(connect).toBe("connect-src 'self' https://archive.org https://proxy.example");
  });
});
