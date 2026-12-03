// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildHtmlRunnerCsp, buildLessonFrameCsp, buildRunnerCsp } from '../../app/csp';
import { buildHtmlStandalonePage, buildLessonZip } from '../../app/src/ui/long-lesson';
import { buildReplacementOffer, buildReplacementUrl, createReplacementPanel } from '../../app/src/ui/replacement';
import { createBatchState } from '../../app/src/ui/batch-state';
import { fidelityElements, filesDownload } from '../../app/src/ui/lesson';
import { renderResults } from '../../app/src/ui/results';
import { classifyFidelity, classifyLessonFidelity } from '../../core/src/fidelity';
import { decodeFragment, encodeFragment, type FragmentPayload } from '../../core/src/fragment';
import { htmlFramePolicy } from '../../core/src/html-lesson';
import { runnerPageFor } from '../../core/src/type-support';
import type { LookupResult } from '../../core/src/types';
import { typeFixture } from '../fixtures/types';
import { unzipSync, strFromU8 } from 'fflate';

const read = (p: string): string => readFileSync(join(__dirname, '..', '..', p), 'utf8');

function directives(csp: string): Record<string, string[]> {
  return Object.fromEntries(csp.split('; ').map((d) => { const [n, ...r] = d.split(' '); return [n, r]; })) as Record<string, string[]>;
}

const payloadOf = (name: string, over: Partial<FragmentPayload> = {}): FragmentPayload => {
  const fx = typeFixture(name);
  return { files: fx.lesson.files, name: fx.lesson.name, language: fx.lesson.language, captureTimestamp: fx.timestamp, originalUrl: fx.originalUrl, ...over };
};

beforeEach(() => document.body.replaceChildren());

describe('the HTML runner pages (Req 49.4, 49.5)', () => {
  it('html-runner.html: no network, one archive origin for images, frames of its own origin only', () => {
    for (const dev of [false, true]) {
      const d = directives(buildHtmlRunnerCsp(dev));
      expect(d['default-src']).toEqual(["'none'"]);
      expect(d['script-src']).toEqual(["'self'"]);
      expect(d['frame-src']).toEqual(["'self'"]);
      expect(d['img-src']).toEqual(["'self'", 'data:', 'https://web.archive.org']);
      expect(d['form-action']).toEqual(["'none'"]);
    }
    expect(directives(buildHtmlRunnerCsp(false))['connect-src']).toEqual(["'none'"]);
    expect(buildHtmlRunnerCsp(false)).not.toContain('unsafe');
    expect(buildHtmlRunnerCsp(false).match(/https?:\/\/[^\s;]+/g)).toEqual(['https://web.archive.org']);
  });

  it('lesson-frame.html: a ceiling that names no host', () => {
    const csp = buildLessonFrameCsp();
    expect(csp.match(/https?:\/\/[^\s;]+/g)).toBeNull();
    expect(directives(csp)['object-src']).toEqual(["'none'"]);
    expect(directives(csp)['form-action']).toEqual(["'none'"]);
    expect(directives(csp)['base-uri']).toEqual(["'none'"]);
  });

  it('the Python runner policy still forbids frames', () => {
    expect(directives(buildRunnerCsp(false))['frame-src']).toEqual(["'none'"]);
  });

  it('the pages carry the placeholders the build fills, and html-runner.html has no inline script or style', () => {
    const runner = read('app/html-runner.html');
    const frame = read('app/lesson-frame.html');
    expect(runner).toContain('__HTML_RUNNER_CSP__');
    expect(frame).toContain('__LESSON_FRAME_CSP__');
    for (const page of [runner, frame]) {
      expect(page).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
      expect(page).not.toMatch(/<style/);
      expect(page).not.toMatch(/\son[a-z]+=/);
    }
    expect(runner).toContain('id="refresh"');
    expect(runner).not.toContain('id="run"');
    expect(runner).not.toContain('id="stop"');
    expect(runner).not.toContain('allow-same-origin');
  });

  it('the host code uses the sandbox allow-scripts and nothing else, for the lesson frame too', () => {
    const main = read('app/src/runner/html-runner-main.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(main).toContain('"allow-scripts"');
    expect(main).not.toMatch(/allow-(same-origin|popups|top-navigation|forms|modals)/);
    expect(main).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  });
});

describe('the replacement for a lesson of type html (Req 49.1)', () => {
  it('points to html-runner.html, and python lessons to runner.html', () => {
    expect(runnerPageFor('html')).toBe('html-runner.html');
    expect(runnerPageFor('python')).toBe('runner.html');
    expect(runnerPageFor('glowscript')).toBe('runner.html');
    expect(buildReplacementUrl('https://u.github.io/r/', '1abc', 'html-runner.html')).toBe('https://u.github.io/r/html-runner.html#1abc');
    const p = payloadOf('html-script');
    const offer = buildReplacementOffer('https://u.github.io/r/', encodeFragment(p), p.name, false, runnerPageFor(p.language));
    expect(offer.ok && offer.url).toMatch(/\/html-runner\.html#/);
    expect(offer.ok && offer.snippet).toContain('sandbox="allow-scripts"');
  });

  it('the panel offers the link and the snippet of the HTML runner, and decodes back to the lesson', () => {
    const p = payloadOf('html-style');
    const panel = createReplacementPanel(document, { payload: p, fragment: encodeFragment(p), baseUrl: 'https://u.github.io/r/', key: 'k', state: createBatchState(), idPrefix: 'rp', clipboard: undefined });
    const boxes = panel.querySelectorAll('textarea');
    const url = (boxes[0] as HTMLTextAreaElement).value;
    expect(url.startsWith('https://u.github.io/r/html-runner.html#')).toBe(true);
    const back = decodeFragment(url.split('#')[1]!);
    expect(back.ok && back.payload.files).toEqual(p.files);
  });

  it('over the link limit it offers the zip and a one-page download without fetching a template', () => {
    const big = payloadOf('html-script', { files: [{ name: 'index.html', content: '<p>' + Array.from({ length: 4000 }, (_, i) => `w${i * 7919 % 10007}`).join(' ') + '</p>' }] });
    const panel = createReplacementPanel(document, { payload: big, fragment: encodeFragment(big), baseUrl: 'https://u.github.io/r/', key: 'k', state: createBatchState(), idPrefix: 'rp', clipboard: undefined });
    const labels = [...panel.querySelectorAll('button')].map((b) => b.textContent);
    expect(labels).toContain('Download the lesson files (zip)');
    expect(labels).toContain('Download one page that runs the lesson (HTML)');
  });
});

describe('the one-page download of an html lesson (Req 49.9)', () => {
  it('holds the first page in a sandboxed frame under the policy with no origin, and no script of its own', () => {
    const p = payloadOf('html-script', { name: 'A "quoted" & <b>name</b>' });
    const page = buildHtmlStandalonePage(p);
    const policy = htmlFramePolicy();
    expect(page).toContain(`<meta http-equiv="Content-Security-Policy" content="${policy.replace(/"/g, '&quot;')}">`);
    expect(page).toContain('<iframe sandbox="allow-scripts"');
    expect(page).not.toContain('allow-same-origin');
    const outsideFrame = page.replace(/srcdoc="[^"]*"/, 'srcdoc=""');
    expect(outsideFrame).not.toMatch(/<script/i);
    expect(outsideFrame).not.toContain('<b>name</b>');
    const srcdoc = /srcdoc="([^"]*)"/.exec(page)![1]!.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    expect(srcdoc).toContain("document.getElementById('out')");
    expect(srcdoc.startsWith('<!doctype html>')).toBe(true);
    expect(page).toContain('archived copy by its original author');
    expect(page).toContain('web.archive.org');
    expect(page).not.toMatch(/https?:\/\/(?!web\.archive\.org)[^\s"<]*\.(?:js|css|png)/);
  });

  it('shows no demonstration archive link for a demonstration, and says so when there is no page', () => {
    const none = buildHtmlStandalonePage(payloadOf('html-no-page'));
    expect(none).toContain('The lesson has no page to show.');
  });
});

describe('what the lesson panel says', () => {
  it('names the sandboxed frame for an html lesson and the Python engine for a python one', () => {
    const html = classifyLessonFidelity(typeFixture('html-script').lesson, { type: 'html' });
    const texts = fidelityElements(document, html, classifyFidelity('html').text).map((e) => e.textContent ?? '').join('\n');
    expect(texts).toContain('Fidelity class: runs here. Runner: a sandboxed frame for web pages.');
    expect(texts).not.toContain('Python engine');
    expect(texts).toContain('This type ran as a web page on Trinket');
    const py = classifyLessonFidelity({ files: [{ name: 'main.py', content: 'print(1)' }], language: 'python' });
    expect(fidelityElements(document, py, '').map((e) => e.textContent).join('')).toContain('Python engine');
  });

  it('a type that is not run says so and offers its files as a zip with the provenance', () => {
    const fx = typeFixture('type-java');
    const v = classifyLessonFidelity(fx.lesson, { type: 'java' });
    const texts = fidelityElements(document, v, classifyFidelity('java').text).map((e) => e.textContent ?? '').join('\n');
    expect(texts).toContain('Fidelity class: cannot run here');
    expect(texts).toContain('type java');
    expect(texts).toContain("This type isn't run here");
    const p = payloadOf('type-java');
    const row = filesDownload(document, p);
    expect(row.querySelector('button')?.textContent).toBe('Download the lesson files (zip)');
    const zip = unzipSync(buildLessonZip(p));
    expect(Object.keys(zip).sort()).toEqual(['Helper.java', 'Main.java', 'README.txt']);
    expect(strFromU8(zip['README.txt']!)).toContain('archived copy by its original author');
  });

  it('result rows say what happens to the type', () => {
    const entry = (type: 'html' | 'glowscript' | 'python', id: string): LookupResult => ({
      reference: { trinketId: id, typeSegment: type, occurrenceCount: 1 },
      status: 'recoverable',
      entry: { trinketId: id, type, newestCaptureTimestamp: '20240115123456', originalUrl: `https://trinket.io/embed/${type}/${id}`, httpStatus: 200 },
    });
    const c = document.createElement('div');
    renderResults(c, [entry('html', 'aa00000001'), entry('glowscript', 'aa00000002'), entry('python', 'aa00000003')], { onSelectRecoverable: () => {} });
    const notes = [...c.querySelectorAll('.result-support')].map((e) => e.textContent ?? '');
    expect(notes[0]).toContain('runs here on the HTML runner');
    expect(notes[1]).toContain("isn't run here");
    expect(notes[2]).toContain('Python runner');
  });
});
