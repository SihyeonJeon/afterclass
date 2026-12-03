import { describe, expect, it } from 'vitest';
import { createProxyAdapter, proxyAdapterFromConfig } from '../../app/src/adapters/proxy';
import type { IndexEntry } from '../../core/src/types';

const entry: IndexEntry = {
  trinketId: '007ce36640',
  type: 'python',
  newestCaptureTimestamp: '20240101000000',
  originalUrl: 'https://trinket.io/embed/python/007ce36640?toggleCode=true',
  httpStatus: 200,
};
const target = `https://web.archive.org/web/20240101000000id_/${entry.originalUrl}`;

describe('proxy adapter', () => {
  it('requests the capture URL via ?url= and returns the text', async () => {
    let seen = '';
    const a = createProxyAdapter('https://p.example/fetch', {
      fetchImpl: async (u) => { seen = u; return new Response('page', { status: 200 }); },
    });
    expect(a.kind).toBe('proxy');
    expect(await a.fetchCapture(entry)).toEqual({ ok: true, text: 'page' });
    expect(new URL(seen).searchParams.get('url')).toBe(target);
  });

  it.each([[404, 'not-found'], [403, 'proxy-rejected'], [502, 'network-error']])('maps %i to %s', async (status, kind) => {
    const a = createProxyAdapter('https://p.example', { fetchImpl: async () => new Response('x', { status }) });
    const r = await a.fetchCapture(entry);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.kind).toBe(kind);
  });

  it('converts thrown errors and timeouts', async () => {
    const thrower = createProxyAdapter('https://p.example', { fetchImpl: async () => { throw new TypeError('boom'); } });
    const r1 = await thrower.fetchCapture(entry);
    expect(r1.ok === false && r1.error.kind).toBe('network-error');
    const hang = createProxyAdapter('https://p.example', {
      timeoutMs: 10,
      fetchImpl: (_u, init) => new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))),
    });
    const r2 = await hang.fetchCapture(entry);
    expect(r2.ok === false && r2.error.kind).toBe('timeout');
  });

  it('appends url= with & when the base already has a query, and encodes it', async () => {
    let seen = '';
    const a = createProxyAdapter('https://p.example/f?k=1', {
      fetchImpl: async (u) => { seen = u; return new Response('ok'); },
    });
    await a.fetchCapture(entry);
    expect(seen.startsWith('https://p.example/f?k=1&url=')).toBe(true);
    expect(new URL(seen).searchParams.get('url')).toBe(target);
  });

  it('refuses an entry whose capture URL cannot be built, without fetching', async () => {
    let called = false;
    const a = createProxyAdapter('https://p.example', { fetchImpl: async () => { called = true; return new Response(''); } });
    const r = await a.fetchCapture({ ...entry, newestCaptureTimestamp: 'bad' });
    expect(r.ok === false && r.error.kind).toBe('network-error');
    expect(called).toBe(false);
  });

  it('is unavailable without a valid configured URL', () => {
    for (const v of [undefined, '', '  ', 'not a url', 'ftp://x.example']) expect(proxyAdapterFromConfig(v)).toBeUndefined();
    expect(proxyAdapterFromConfig('https://p.example')?.kind).toBe('proxy');
  });
});
