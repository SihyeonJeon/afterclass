// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { CaptureAdapter } from '../../core/src/adapter';
import type { IndexSource } from '../../core/src/index-lookup';
import { ORIENTATION_SAMPLE_ID, WORKSHEET_SAMPLE_IDS } from '../../core/src/worksheet-sample';
import { fallbackSentence, mountFirstRun, FIRST_RUN_LABEL, FIRST_RUN_RETRY_LABEL } from '../../app/src/ui/first-run';
import { SENSE_HAT_FIXTURES, senseHatCaptureFile } from '../fixtures/sensehat';

const fixture = SENSE_HAT_FIXTURES.find((f) => f.name === 'orientation')!;
const captureText = readFileSync(join(process.cwd(), 'tests/fixtures/captures', senseHatCaptureFile(fixture)), 'utf8');
/** The same fixture capture under any ID: the page's own ID is what the identity check reads. */
const captureFor = (id: string): string => captureText.replaceAll(fixture.id, id);

/** An index source that lists every ID of the sample, as the shipped index does. */
const source: IndexSource = {
  async loadManifest() {
    return { ok: true, manifest: { entryCount: 14, buildDate: '2026-12-04', shardPrefixes: [...new Set(WORKSHEET_SAMPLE_IDS.map((id) => id.slice(0, 2)))] } };
  },
  async loadShard(prefix) {
    const entries = WORKSHEET_SAMPLE_IDS.filter((id) => id.startsWith(prefix)).map((id) => ({
      trinketId: id,
      type: 'python',
      newestCaptureTimestamp: '20210101000000',
      originalUrl: `https://trinket.io/embed/python/${id}`,
      httpStatus: 200,
    }));
    return { ok: true, entries: entries as never };
  },
};

const tick = (ms = 10): Promise<void> => new Promise((r) => setTimeout(r, ms));

function setup(adapter: CaptureAdapter | undefined, fastTilt = false) {
  document.body.innerHTML = `
    <div id="first-screen"><section id="first-run"></section>
      <section id="side" class="first-side"><p id="status"></p><div id="ws"></div><div id="strip" hidden></div><div id="tools" hidden></div>
        <div id="frame" data-state="dead"><div id="slot"></div></div><div id="frames" hidden></div></section></div>
    <section id="panel" hidden><div id="lesson"></div><div id="out"></div><p id="credit" hidden></p><div id="cmp"></div></section>
    <section id="own" hidden></section>`;
  const g = (id: string): HTMLElement => document.getElementById(id)!;
  g("own").id = "own-embeds";
  const demoCalls: string[] = [];
  const run = mountFirstRun({
    mounts: {
      actions: g('first-run'), status: g('status'), worksheetMount: g('ws'), frame: g('frame'), slot: g('slot'), firstScreen: g('first-screen'),
      panel: g('panel'), lessonMount: g('lesson'), outputMount: g('out'), credit: g("credit"), compare: g("cmp"), strip: g('strip'), tools: g('tools'), framesMount: g('frames'), ownEmbeds: g('own-embeds'),
    },
    adapter,
    source,
    baseUrl: 'https://example.org/afterclass/',
    demo: () => ({
      start: async () => void demoCalls.push('start'),
      stop: () => void demoCalls.push('stop'),
      stages: undefined as never,
    }),
    pauseMs: 0,
    sleep: async () => {},
    ...(fastTilt ? { tiltPauseMs: 0 } : {}),
  });
  return { run, g, demoCalls };
}

function proxy(log: string[], failFirst = false, failId?: string): CaptureAdapter {
  return {
    kind: 'proxy',
    async fetchCapture(entry) {
      log.push(entry.trinketId);
      await tick(2);
      if ((failFirst && log.length === 1) || entry.trinketId === failId) return { ok: false, error: { kind: 'network-error', message: 'HTTP 502' } };
      return { ok: true, text: captureFor(entry.trinketId) };
    },
  };
}

describe('the first run (Req 59)', () => {
  it('offers one primary action and the paste box one control away', () => {
    const { g } = setup(proxy([]));
    expect(g('first-run-start').textContent).toBe(FIRST_RUN_LABEL);
    expect(g('first-run-start').className).toContain('primary');
    expect(g('own-embeds-toggle').getAttribute('aria-expanded')).toBe('false');
    expect(g('own-embeds').hidden).toBe(true);
    g('own-embeds-toggle').click();
    expect(g('own-embeds').hidden).toBe(false);
    expect(g('own-embeds-toggle').getAttribute('aria-expanded')).toBe('true');
  });

  it('brings the 14 frames back one at a time, opens the first lesson, and ends with the block', async () => {
    const log: string[] = [];
    const { run, g, demoCalls } = setup(proxy(log));
    await run.start();
    expect(log).toEqual([...WORKSHEET_SAMPLE_IDS]); // in the order of the sample, one at a time
    const frames = [...g('frames').querySelectorAll('li.worksheet-frame')];
    expect(frames).toHaveLength(14);
    expect(frames.every((f) => (f as HTMLElement).dataset.state === 'read')).toBe(true);
    expect(frames[0]!.querySelector('.worksheet-state')!.textContent).toBe('back');
    expect(frames[0]!.querySelector('.worksheet-when')!.textContent).toBe('capture 2021-01-01');
    expect(g('panel').hidden).toBe(false);
    expect(g('lesson').querySelector('.how')).not.toBeNull();
    expect(g('lesson').textContent).toContain(WORKSHEET_SAMPLE_IDS[0]!);
    expect(g('out').querySelectorAll('textarea').length).toBeGreaterThanOrEqual(2); // the block and the rewritten document
    expect(g('credit').hidden).toBe(false);
    expect(g('credit').textContent).toContain('CC BY-SA 4.0');
    expect(g('status').textContent).toContain('14 of 14 embeds read from the archive');
    expect(demoCalls).toEqual(['stop']); // the demonstration was only put away
    expect(g('first-run-start').textContent).toBe('Bring it back again');
    const bar = g('ws').querySelector('progress.worksheet-bar') as HTMLProgressElement;
    expect([bar.value, bar.max]).toEqual([14, 14]); // progress is a bar and a count (Req 62.5)
  });

  it('counts the frames back while they come, in short sentences (Req 62.5)', async () => {
    const seen: string[] = [];
    const slow = proxy([]);
    const { run, g } = setup({
      kind: 'proxy',
      async fetchCapture(entry) {
        seen.push(g('ws').querySelector('.worksheet-status')?.textContent ?? '');
        return slow.fetchCapture(entry);
      },
    });
    await run.start();
    expect(seen.slice(0, 3)).toEqual(['0 of 14 back.', '1 of 14 back.', '2 of 14 back.']);
    expect(g('status').textContent!.split(/\s+/).length).toBeLessThan(30);
  });

  it('offers the same lesson on both engines, side by side, each forced to its own engine (Req 60.5)', async () => {
    const { run, g } = setup(proxy([]));
    await run.start();
    const button = g('engine-compare-start') as HTMLButtonElement;
    expect(g('tools').hidden).toBe(false);
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe('Run on both engines');
    button.click();
    const frames = [...g('cmp').querySelectorAll('iframe')];
    expect(frames.map((f) => f.getAttribute('src'))).toEqual(['runner.html?engine=stock', 'runner.html?engine=fork']);
    expect(frames.every((f) => f.getAttribute('sandbox') === 'allow-scripts')).toBe(true);
    expect([...g('cmp').querySelectorAll('h4')].map((h) => h.textContent)).toEqual([
      'Skulpt 1.2.0',
      "Trinket's Skulpt fork 0.11.1.34 (skulpt-dist) (the engine this page chose for the lesson)",
    ]);
  });

  it('offers two plain actions, each enabled once its lesson is read, and no paragraph of IDs (Req 62.3)', async () => {
    const { run, g } = setup(proxy([]));
    expect(g('tools').hidden).toBe(true);
    await run.start();
    const tilt = g('tilt-start') as HTMLButtonElement;
    expect(tilt.textContent).toBe('Tilt the board');
    expect(tilt.disabled).toBe(false);
    expect(g('tools').textContent).not.toMatch(/[0-9a-f]{10}/);
    expect(g('strip').hidden).toBe(false);
  });

  it('"Tilt the board" opens the orientation lesson, then sets Yaw through the runner host, labelled emulated', async () => {
    const { run, g } = setup(proxy([]), true);
    await run.start();
    (g('tilt-start') as HTMLButtonElement).click();
    expect(g('lesson').textContent).toContain(ORIENTATION_SAMPLE_ID);
    await tick(30);
    expect(g('status').textContent).toMatch(/Yaw set to 200 degrees \(emulated value\)/);
  });

  it('shows the strip of the two stages for the lesson in the frame, from its own facts (Req 62.2)', async () => {
    const { run, g } = setup(proxy([]));
    await run.start();
    const strip = g('strip').textContent!;
    expect(strip).toMatch(/Found: capture of 1 January 2021 on the Internet Archive/);
    expect(strip).toMatch(/Read: 1 file/);
    expect(strip).toMatch(/Running: .*Sense HAT emulator/);
    expect(strip).toMatch(/Replacement: [\d,]+ characters/);
    expect(g('strip').querySelector('button')!.textContent).toBe('Full card');
  });

  it('opens another lesson when its frame is pressed', async () => {
    const { run, g } = setup(proxy([]));
    await run.start();
    const open = g('frames').querySelectorAll('li.worksheet-frame')[3]!.querySelector('button') as HTMLButtonElement;
    expect(open.getAttribute('aria-label')).toBe(`Open lesson ${WORKSHEET_SAMPLE_IDS[3]}`);
    open.click();
    expect(g('lesson').textContent).toContain(WORKSHEET_SAMPLE_IDS[3]!);
  });

  it('a failure on a later embed marks only its own frame', async () => {
    const { run, g, demoCalls } = setup(proxy([], false, WORKSHEET_SAMPLE_IDS[5]));
    await run.start();
    const frames = [...g('frames').querySelectorAll('li.worksheet-frame')] as HTMLElement[];
    expect(frames[5]!.dataset.state).toBe('failed');
    expect(frames.filter((f) => f.dataset.state === 'read')).toHaveLength(13);
    expect(demoCalls).not.toContain('start');
    expect(g('status').textContent).toContain('13 of 14 embeds read');
    expect(g('status').textContent).toContain('1 failed');
  });

  it('shows the bundled demonstration and says so when the first embed fails (Req 59.6)', async () => {
    const { run, g, demoCalls } = setup(proxy([], true));
    await run.start();
    await tick(20);
    expect(demoCalls).toContain('start');
    expect(g('status').textContent).toBe(fallbackSentence("The proxy couldn't be reached."));
    expect(g('status').textContent).toMatch(/real worksheet couldn't be read/);
    expect(g('status').textContent).toMatch(/bundled demonstration/);
    expect(g('status').textContent).toMatch(/written for this project/);
    expect(g('first-run-start').textContent).toBe(FIRST_RUN_RETRY_LABEL);
    expect(g('ws').hidden).toBe(true);
    expect(g('panel').hidden).toBe(true);
  });

  it('shows the bundled demonstration when the build has no proxy', async () => {
    const { run, g, demoCalls } = setup(undefined);
    await run.start();
    expect(demoCalls).toContain('start');
    expect(g('status').textContent).toMatch(/no proxy/);
    expect(g('first-run-start').textContent).toBe(FIRST_RUN_RETRY_LABEL);
  });
});
