// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createLessonWorkspace } from '../../app/src/ui/lesson';
import { createBatchState, referenceKey } from '../../app/src/ui/batch-state';
import { createProxyAdapter } from '../../app/src/adapters/proxy';
import type { CaptureAdapter } from '../../core/src/adapter';
import type { IndexEntry, LookupResult } from '../../core/src/types';

const entryOf = (id: string): IndexEntry => ({
  trinketId: id,
  type: 'python',
  newestCaptureTimestamp: '20240115123456',
  originalUrl: `https://trinket.io/embed/python/${id}`,
  httpStatus: 200,
});
const resultOf = (id: string): LookupResult => ({
  reference: { trinketId: id, typeSegment: 'python', occurrenceCount: 1 },
  status: 'recoverable',
  entry: entryOf(id),
});
const tick = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms));

function setup(proxy: CaptureAdapter) {
  const mount = document.createElement('div');
  document.body.append(mount);
  const state = createBatchState();
  const a = resultOf('007ce36640');
  const b = resultOf('0123456789');
  state.reset([a, b]);
  const ws = createLessonWorkspace({ mount, state, proxy, platform: { kind: 'linux', touch: false } as never });
  return { mount, state, ws, a, b };
}

const panelText = (mount: HTMLElement, id: string): string => {
  const heading = [...mount.querySelectorAll('h2, h3')].find((h) => h.textContent?.includes(id));
  return heading?.parentElement?.textContent ?? '';
};
const manualVisible = (mount: HTMLElement, id: string): boolean => {
  const root = [...mount.querySelectorAll('h2, h3')].find((h) => h.textContent?.includes(id))?.parentElement;
  const area = root?.querySelector('textarea');
  return area !== null && area !== undefined && !area.closest('[hidden]');
};

describe('the proxy fails for one lesson (Req 53.4)', () => {
  it.each([
    ['an error status', async () => new Response('bad gateway', { status: 502 }), /The proxy returned HTTP 502/],
    ['a refused request', async () => new Response('no', { status: 403 }), /The proxy refused the request/],
    ['a thrown network error', async () => { throw new TypeError('Failed to fetch'); }, /The proxy could not be reached/],
  ])('%s: shows the manual step for that lesson and says why', async (_n, fetchImpl, reason) => {
    const { mount, ws, a } = setup(createProxyAdapter('https://p.example/', { fetchImpl: fetchImpl as never }));
    ws.select(a);
    await tick();
    const text = panelText(mount, a.reference.trinketId);
    expect(text).toMatch(reason);
    expect(text).toMatch(/Switched to the Manual source/);
    expect(text).toMatch(/The proxy failed, so the Manual source is active/);
    expect(manualVisible(mount, a.reference.trinketId)).toBe(true);
  });

  it('a timeout shows the manual step and says the proxy did not answer in time', async () => {
    const hang = (_u: string, init?: { signal?: AbortSignal }): Promise<Response> =>
      new Promise((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError'))));
    const { mount, ws, a } = setup(createProxyAdapter('https://p.example/', { fetchImpl: hang, timeoutMs: 20 }));
    ws.select(a);
    await tick(60);
    expect(panelText(mount, a.reference.trinketId)).toMatch(/The proxy did not answer in time/);
    expect(manualVisible(mount, a.reference.trinketId)).toBe(true);
  });

  it('leaves another lesson that is still waiting unchanged', async () => {
    const calls: string[] = [];
    const adapter: CaptureAdapter = {
      kind: 'proxy',
      fetchCapture(entry) {
        calls.push(entry.trinketId);
        if (entry.trinketId === '007ce36640') return Promise.resolve({ ok: false, error: { kind: 'network-error', message: 'x' } });
        return new Promise(() => {});
      },
    };
    const { mount, ws, a, b, state } = setup(adapter);
    ws.select(a);
    ws.select(b);
    await tick();
    expect(manualVisible(mount, a.reference.trinketId)).toBe(true);
    expect(manualVisible(mount, b.reference.trinketId)).toBe(false);
    expect(panelText(mount, b.reference.trinketId)).toMatch(/Fetching the capture through the proxy/);
    expect(state.get(referenceKey(a.reference))?.outcome.phase).toBe('awaiting-capture');
  });
});
