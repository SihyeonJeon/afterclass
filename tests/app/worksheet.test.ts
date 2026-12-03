// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { mountWorksheet, recoverOne } from '../../app/src/ui/worksheet';
import { createBatchState, referenceKey } from '../../app/src/ui/batch-state';
import { parseReferences } from '../../core/src/parse-refs';
import { decodeFragment } from '../../core/src/fragment';
import type { CaptureAdapter } from '../../core/src/adapter';
import type { IndexEntry, LookupResult } from '../../core/src/types';
import { SENSE_HAT_FIXTURES, senseHatCaptureFile, senseHatOriginalUrl } from '../fixtures/sensehat';

const captureOf = (id: string): string => {
  const f = SENSE_HAT_FIXTURES.find((x) => x.id === id);
  if (f === undefined) throw new Error('no fixture');
  return readFileSync(join(process.cwd(), 'tests/fixtures/captures', senseHatCaptureFile(f)), 'utf8');
};
const IDS = SENSE_HAT_FIXTURES.slice(0, 4).map((f) => f.id);
const addressOf = (id: string): string => senseHatOriginalUrl(SENSE_HAT_FIXTURES.find((f) => f.id === id)!);

function resultFor(id: string, status: LookupResult['status'] = 'recoverable'): LookupResult {
  const [reference] = parseReferences(addressOf(id));
  const entry: IndexEntry = { trinketId: id, type: 'python', newestCaptureTimestamp: '20240301101010', originalUrl: addressOf(id), httpStatus: 200 };
  return status === 'recoverable' ? { reference: reference!, status, entry } : { reference: reference!, status };
}

const BASE = 'https://example.org/afterclass/';
const text = `# Week 4 worksheet\n\nTry the first one:\n\n<iframe src="${addressOf(IDS[0]!)}?toggleCode=true" width="100%" height="356"></iframe>\n\nThen [the second](${addressOf(IDS[1]!)}) and the third ${addressOf(IDS[2]!)}.\n\nA fourth that has no capture: ${addressOf(IDS[3]!)}\n`;

function setup(adapter: CaptureAdapter | undefined, opts: { skipLast?: boolean } = {}) {
  const mount = document.createElement('section');
  document.body.append(mount);
  const state = createBatchState();
  const results = IDS.map((id, i) => resultFor(id, opts.skipLast === true && i === 3 ? 'not captured' : 'recoverable'));
  state.reset(results);
  const sleeps: number[] = [];
  const ws = mountWorksheet({ mount, state, adapter, baseUrl: BASE, clipboard: undefined, sleep: async (ms) => void sleeps.push(ms) });
  ws.update(text, results);
  return { mount, state, results, ws, sleeps };
}
const button = (m: HTMLElement, label: string): HTMLButtonElement | undefined => [...m.querySelectorAll('button')].find((b) => b.textContent === label);
const tick = (ms = 20): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!cond() && Date.now() < end) await tick(5);
  if (!cond()) throw new Error('timed out');
}

function fakeProxy(log: string[], fail: Set<string> = new Set()): { adapter: CaptureAdapter; maxInFlight: () => number } {
  let inFlight = 0;
  let max = 0;
  return {
    maxInFlight: () => max,
    adapter: {
      kind: 'proxy',
      async fetchCapture(entry) {
        inFlight += 1;
        max = Math.max(max, inFlight);
        log.push(entry.trinketId);
        await tick(5);
        inFlight -= 1;
        if (fail.has(entry.trinketId)) return { ok: false, error: { kind: 'network-error', message: 'HTTP 502' } };
        return { ok: true, text: captureOf(entry.trinketId) };
      },
    },
  };
}

describe('the worksheet panel without a proxy (Req 56.2)', () => {
  it('shows the count and has no Recover all, no Cancel and no fetch', () => {
    const { mount } = setup(undefined);
    expect(mount.hidden).toBe(false);
    expect(mount.querySelector('.worksheet-count')?.textContent).toBe('4 distinct embeds found; 4 have a capture to read.');
    expect((mount.querySelector('.worksheet-actions') as HTMLElement).hidden).toBe(true);
    const actions = mount.querySelector('.worksheet-actions') as HTMLElement;
    expect(actions.hidden).toBe(true);
    expect(mount.textContent).toContain('manual step');
  });
  it('is hidden for a single embed', () => {
    const mount = document.createElement('section');
    const ws = mountWorksheet({ mount, state: createBatchState(), adapter: undefined, baseUrl: BASE });
    ws.update(addressOf(IDS[0]!), [resultFor(IDS[0]!)]);
    expect(mount.hidden).toBe(true);
  });
});

describe('Recover all with a proxy (Req 56.2, 56.3)', () => {
  it('works through the lessons one at a time, then shows the block and the rewritten document', async () => {
    const log: string[] = [];
    const proxy = fakeProxy(log);
    const { mount, state, sleeps } = setup(proxy.adapter);
    expect((mount.querySelector('.worksheet-actions') as HTMLElement).hidden).toBe(false);
    button(mount, 'Recover all')!.click();
    await until(() => mount.querySelector('.worksheet-output')?.hasAttribute('hidden') === false);
    expect(log).toEqual(IDS);
    expect(proxy.maxInFlight()).toBe(1);
    expect(sleeps).toEqual([2000, 2000, 2000]);
    expect([...mount.querySelectorAll('.worksheet-state')].map((e) => e.textContent)).toEqual(['read', 'read', 'read', 'read']);
    expect(mount.querySelector('.worksheet-status')?.textContent).toBe('4 read, 0 failed.');

    const [block, doc] = [...mount.querySelectorAll('.worksheet-box textarea')].map((t) => (t as HTMLTextAreaElement).value);
    // The block maps each original address to its replacement.
    for (const id of IDS) {
      expect(block).toContain(addressOf(id));
    }
    expect(block).toContain(`${addressOf(IDS[0]!)}?toggleCode=true`.slice(0, addressOf(IDS[0]!).length));
    const urls = [...block!.matchAll(/replacement address: (\S+)/g)].map((m) => m[1]!);
    expect(urls).toHaveLength(4);
    for (const url of urls) {
      expect(url.startsWith(`${BASE}runner.html#`)).toBe(true);
      const payload = decodeFragment(url.slice(url.indexOf('#') + 1));
      expect(payload.ok).toBe(true);
    }
    // The document: the dead iframe became the snippet, the other embeds became addresses, the rest is as pasted.
    expect(doc).not.toContain('trinket.io/embed');
    expect(doc!.startsWith('# Week 4 worksheet\n\nTry the first one:\n\n<iframe src="https://example.org/afterclass/runner.html#')).toBe(true);
    expect(doc).toContain('sandbox="allow-scripts"');
    expect(doc).toContain('Then [the second](https://example.org/afterclass/runner.html#');
    expect(doc!.endsWith('\n')).toBe(true);
    expect(state.entries().every((e) => e.outcome.phase === 'recovered')).toBe(true);
  });

  it('a failure is shown with its reason, the rest carry on, and the failed embed stays in the document', async () => {
    const log: string[] = [];
    const { mount } = setup(fakeProxy(log, new Set([IDS[1]!])).adapter);
    button(mount, 'Recover all')!.click();
    await until(() => mount.querySelector('.worksheet-output')?.hasAttribute('hidden') === false);
    const states = [...mount.querySelectorAll('.worksheet-state')].map((e) => e.textContent ?? '');
    expect(states[0]).toBe('read');
    expect(states[1]).toMatch(/^failed: .*proxy/i);
    expect(states[2]).toBe('read');
    expect(mount.querySelector('.worksheet-status')?.textContent).toBe('3 read, 1 failed.');
    const [block, doc] = [...mount.querySelectorAll('.worksheet-box textarea')].map((t) => (t as HTMLTextAreaElement).value);
    expect(block).toMatch(new RegExp(`${addressOf(IDS[1]!)}\\n  no replacement: .*manual step`));
    expect(doc).toContain(`[the second](${addressOf(IDS[1]!)})`);
    expect(doc).not.toContain(addressOf(IDS[0]!));
  });

  it('Cancel stops after the request in progress and leaves the rest as waiting work', async () => {
    const log: string[] = [];
    const { mount } = setup(fakeProxy(log).adapter);
    const mountEl = mount;
    button(mountEl, 'Recover all')!.click();
    await until(() => log.length === 1);
    button(mountEl, 'Cancel')!.click();
    await until(() => (mountEl.querySelector('.worksheet-status')?.textContent ?? '').includes('Cancelled'));
    expect(log).toEqual([IDS[0]]);
    const states = [...mountEl.querySelectorAll('.worksheet-state')].map((e) => e.textContent ?? '');
    expect(states).toEqual(['read', 'cancelled', 'cancelled', 'cancelled']);
    expect(button(mountEl, 'Recover all')!.disabled).toBe(false);
  });

  it('only recoverable embeds are asked for, and a plain list of addresses gets no rewritten document', async () => {
    const log: string[] = [];
    const mount = document.createElement('section');
    const state = createBatchState();
    const results = [resultFor(IDS[0]!), resultFor(IDS[1]!, 'not captured')];
    state.reset(results);
    const ws = mountWorksheet({ mount, state, adapter: fakeProxy(log).adapter, baseUrl: BASE, sleep: async () => {} });
    ws.update(`${addressOf(IDS[0]!)}\n${addressOf(IDS[1]!)}\n`, results);
    button(mount, 'Recover all')!.click();
    await until(() => mount.querySelector('.worksheet-output')?.hasAttribute('hidden') === false);
    expect(log).toEqual([IDS[0]]);
    expect(mount.querySelectorAll('.worksheet-box textarea')).toHaveLength(1);
    expect((mount.querySelector('.worksheet-box textarea') as HTMLTextAreaElement).value).toMatch(/no replacement: this embed has no capture/);
  });
});

describe('recoverOne', () => {
  const state = () => {
    const s = createBatchState();
    s.reset([resultFor(IDS[0]!)]);
    return s;
  };
  it('refuses a capture that is for another embed, and one with no ID to compare', async () => {
    const wrong: CaptureAdapter = { kind: 'proxy', fetchCapture: async () => ({ ok: true, text: captureOf(IDS[1]!) }) };
    const r = await recoverOne(resultFor(IDS[0]!), wrong, state(), BASE);
    expect(r.outcome.ok).toBe(false);
    expect(r.outcome.ok === false && r.outcome.reason).toMatch(/another embed/);
    const nothing: CaptureAdapter = { kind: 'proxy', fetchCapture: async () => ({ ok: true, text: '<html>no lesson</html>' }) };
    const r2 = await recoverOne(resultFor(IDS[0]!), nothing, state(), BASE);
    expect(r2.outcome.ok).toBe(false);
  });
  it('turns a throwing adapter into a failure', async () => {
    const boom: CaptureAdapter = { kind: 'proxy', fetchCapture: async () => { throw new Error('socket'); } };
    const r = await recoverOne(resultFor(IDS[0]!), boom, state(), BASE);
    expect(r.outcome.ok).toBe(false);
    expect(referenceKey(resultFor(IDS[0]!).reference)).toBeTruthy();
  });
});
