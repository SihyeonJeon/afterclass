import { describe, expect, it } from 'vitest';
import { createIndexSource, type FetchLike } from '../../app/src/adapters/index-source';

const base = 'https://example.test/app/';
const good = [['007ce36640', 'python', '20240101000000', 'https://trinket.io/embed/python/007ce36640?toggleCode=true', 200]];
const manifest = { shardPrefixes: ['00'], entryCount: 1, buildDate: '2026-01-01' };

function setup(routes: Record<string, () => { ok?: boolean; status?: number; json?: unknown } | Error>) {
  const urls: string[] = [];
  const fetch: FetchLike = async (url) => {
    urls.push(url);
    const route = routes[url];
    if (!route) return { ok: false, status: 404, json: async () => ({}) };
    const r = route();
    if (r instanceof Error) throw r;
    return { ok: r.ok ?? true, status: r.status ?? 200, json: async () => r.json };
  };
  return { urls, source: createIndexSource({ fetch, baseUrl: base }) };
}

describe('index source', () => {
  it('loads a valid manifest and shard from same-origin paths', async () => {
    const { source, urls } = setup({
      [`${base}index/manifest.json`]: () => ({ json: manifest }),
      [`${base}index/00.json`]: () => ({ json: good }),
    });
    expect(await source.loadManifest()).toEqual({ ok: true, manifest });
    const s = await source.loadShard('00');
    expect(s.ok && s.entries[0]?.trinketId).toBe('007ce36640');
    expect(urls.every((u) => u.startsWith(base))).toBe(true);
    expect(urls.some((u) => u.includes('cdx'))).toBe(false);
  });

  it('reads the completeness fields of a partial manifest', async () => {
    const partial = { ...manifest, complete: false, missing: ['html: page 1 (last status 502)'], totalsByType: { python: 1 }, captureCutoff: '20260831000000' };
    const { source } = setup({ [`${base}index/manifest.json`]: () => ({ json: partial }) });
    expect(await source.loadManifest()).toEqual({ ok: true, manifest: partial });
  });

  it('rejects malformed completeness fields', async () => {
    const url = `${base}index/manifest.json`;
    for (const bad of [{ complete: 'no' }, { missing: 'x' }, { missing: [1] }, { totalsByType: [] }, { totalsByType: { python: 'x' } }, { captureCutoff: 5 }]) {
      expect(await setup({ [url]: () => ({ json: { ...manifest, ...bad } }) }).source.loadManifest()).toEqual({ ok: false });
    }
  });

  it('fails the manifest on HTTP error, thrown fetch, bad JSON shape', async () => {
    const url = `${base}index/manifest.json`;
    expect(await setup({ [url]: () => ({ ok: false, status: 503 }) }).source.loadManifest()).toEqual({ ok: false });
    expect(await setup({ [url]: () => new Error('offline') }).source.loadManifest()).toEqual({ ok: false });
    for (const bad of [null, [], 'x', { ...manifest, shardPrefixes: ['0'] }, { ...manifest, shardPrefixes: ['ZZ'] },
      { ...manifest, entryCount: -1 }, { ...manifest, entryCount: 1.5 }, { ...manifest, buildDate: 1 }, { shardPrefixes: [] }]) {
      expect(await setup({ [url]: () => ({ json: bad }) }).source.loadManifest()).toEqual({ ok: false });
    }
  });

  it('fails a shard on HTTP error, thrown fetch, non-200, bad shape', async () => {
    const url = `${base}index/ab.json`;
    expect(await setup({ [url]: () => ({ ok: false, status: 500 }) }).source.loadShard('ab')).toEqual({ ok: false });
    expect(await setup({ [url]: () => ({ ok: true, status: 204, json: [] }) }).source.loadShard('ab')).toEqual({ ok: false });
    expect(await setup({ [url]: () => new Error('x') }).source.loadShard('ab')).toEqual({ ok: false });
    for (const bad of [{}, [['bad']], [good[0], 5], [['007ce36640', 'python', '20240101000000', 'https://trinket.io/embed/python/007ce36640']]]) {
      expect(await setup({ [url]: () => ({ json: bad }) }).source.loadShard('ab')).toEqual({ ok: false });
    }
  });

  it('rejects bad prefixes without any request', async () => {
    const { source, urls } = setup({});
    for (const p of ['', 'a', 'abc', 'AB', 'zz', '../', '0/', 'a.']) {
      expect(await source.loadShard(p)).toEqual({ ok: false });
    }
    expect(urls).toEqual([]);
  });
});
