import './theme/tokens.css';
import './theme/base.css';

import { parseReferences } from '../../core/src/parse-refs';
import { describeDiagnosis, diagnoseInput, manualSteps, detectPlatform } from '../../core/src/capture-input';
import { extractLesson } from '../../core/src/extract';
import { decodeHandoff, describeHandoffError, HANDOFF_KEY } from '../../core/src/handoff';
import { pageOwnId } from '../../core/src/identity';
import { decodeSavedPage } from '../../core/src/saved-page';
import { resolveReferences } from '../../core/src/index-lookup';
import type { Lesson, LookupResult } from '../../core/src/types';
import { createIndexSource } from './adapters/index-source';
import { runLiveChecks } from './adapters/live-check';
import { needsLiveCheck } from '../../core/src/live-check';
import { announce } from './ui/live-region';
import { mountPaste } from './ui/paste';
import { mountDemo } from './ui/demo';
import { renderBringBack } from './ui/bring-back';
import { batchState, referenceKey } from './ui/batch-state';
import { mountBatchSummary } from './ui/batch';
import { createLessonWorkspace } from './ui/lesson';
import { mountWorksheet, type Worksheet } from './ui/worksheet';
import { proxyAdapterFromConfig } from './adapters/proxy';
import { PROXY_URL } from './config';
import { PARTIAL_INDEX_ADVICE, partialIndexSentence, renderResults, summarizeStatuses } from './ui/results';

/** Called when the visitor picks a recoverable result. Set in boot() to the lesson workspace. */
let onSelectRecoverable: (result: LookupResult) => void = () => {};

export function setSelectRecoverableHandler(fn: (result: LookupResult) => void): void {
  onSelectRecoverable = fn;
}

let resetLessons: () => void = () => {};

function boot(): void {
  const pasteMount = document.getElementById('paste-mount');
  const resultsMount = document.getElementById('results-mount');
  const emptyState = document.getElementById('empty-state');
  if (!pasteMount || !resultsMount || !emptyState) return;

  const source = createIndexSource();
  /** Everything the results list shows now, so a page treated as its own entry can be added to it. */
  let currentResults: LookupResult[] = [];
  let renderCurrent: () => void = () => {};
  let openLesson: (r: LookupResult, init?: { lesson?: Lesson }) => void = () => {};

  /** A pasted page that is for another lesson, opened as its own entry (Req 35.4). */
  async function openOwnEntry(id: string, lesson: Lesson): Promise<{ ok: true } | { ok: false; message: string }> {
    const refs = parseReferences(id);
    if (refs.length === 0) return { ok: false, message: `${id} isn't an ID this page can look up. The page wasn't used.` };
    let [found] = await resolveReferences(refs, source);
    if (found !== undefined && needsLiveCheck(found)) [found] = await runLiveChecks([found]);
    if (found === undefined || found.status !== 'recoverable' || found.entry === undefined) {
      const why = found?.status === 'lookup unavailable' ? 'The lookup could not be completed.' : 'It has no capture in the index and the live check found none.';
      return { ok: false, message: `${why} So there is no capture address to cite for ${id}, and the page wasn't used.` };
    }
    const key = batchState.add(found);
    if (!currentResults.some((r) => referenceKey(r.reference) === key)) currentResults = [...currentResults, found];
    renderCurrent();
    openLesson(batchState.get(key)?.result ?? found, { lesson });
    return { ok: true };
  }

  const lessonMount = document.getElementById('lesson-mount');
  if (lessonMount) {
    const workspace = createLessonWorkspace({ mount: lessonMount, state: batchState, openOwnEntry });
    setSelectRecoverableHandler((r) => workspace.select(r));
    openLesson = (r, init) => workspace.select(r, init);
    resetLessons = () => workspace.reset();
  }

  // A whole worksheet: the count always; "Recover all" only when this build has a proxy address.
  const worksheetMount = document.getElementById('worksheet-mount');
  const worksheet: Worksheet | null =
    worksheetMount !== null ? mountWorksheet({ mount: worksheetMount, state: batchState, adapter: proxyAdapterFromConfig(PROXY_URL), baseUrl: document.baseURI }) : null;

  const summaryMount = document.getElementById('batch-summary-mount');
  if (summaryMount) mountBatchSummary({ mount: summaryMount, state: batchState });

  const demoStart = document.getElementById('demo-start-mount');
  const demoSection = document.getElementById('demo-section');
  const demoStages = document.getElementById('demo-stages-mount');
  const demoPanel = document.getElementById('demo-mount');
  const demoFrame = document.getElementById('demo-frame');
  const demoSlot = document.getElementById('demo-slot');
  if (demoStart && demoSection && demoStages && demoPanel && demoFrame && demoSlot) {
    mountDemo({
      startMount: demoStart,
      section: demoSection,
      stagesMount: demoStages,
      panelMount: demoPanel,
      frame: demoFrame,
      slot: demoSlot,
      firstScreen: document.getElementById('first-screen'),
    });
  }

  // What the page can bring back, per type: the words are fixed, the numbers come from the manifest.
  const bringList = document.getElementById('bring-back-list');
  const bringSummary = document.getElementById('bring-back-summary');
  if (bringList && bringSummary) renderBringBack(bringList, bringSummary);

  // State what the shipped index holds, from its own manifest (never a figure written into the page).
  const facts = document.getElementById('index-facts');
  if (facts) {
    void source.loadManifest().then((m) => {
      if (!m.ok) return;
      if (bringList && bringSummary && m.manifest.totalsByType !== undefined) renderBringBack(bringList, bringSummary, m.manifest.totalsByType);
      const when = m.manifest.captureCutoff !== undefined ? ` before ${m.manifest.captureCutoff.slice(0, 4)}-${m.manifest.captureCutoff.slice(4, 6)}-${m.manifest.captureCutoff.slice(6, 8)}` : '';
      facts.textContent = `The index shipped with this page lists ${m.manifest.entryCount.toLocaleString('en-US')} embed IDs that the Wayback Machine captured${when} (built ${m.manifest.buildDate}). A listed ID has a capture. Whether that capture still holds the lesson is only known once it is read, and each embed is checked on its own.`;
    });
  }
  const message = document.createElement('p');
  message.className = 'hint';
  message.setAttribute('role', 'status');
  const indexNotice = document.createElement('p');
  indexNotice.className = 'panel index-notice';
  indexNotice.id = 'index-notice';
  indexNotice.hidden = true;
  const resultsBody = document.createElement('div');
  resultsMount.append(message, indexNotice, resultsBody);

  let seq = 0;
  let indexMissing: string[] = [];
  renderCurrent = () =>
    renderResults(resultsBody, currentResults, {
      onSelectRecoverable: (r) => onSelectRecoverable(r),
      indexPartial: indexMissing,
    });

  const paste = mountPaste(pasteMount, {
    onSubmit: (text) => {
      void lookUp(text);
    },
  });

  async function lookUp(text: string): Promise<void> {
    const mine = ++seq;
    const refs = parseReferences(text);
    if (refs.length === 0) {
      resetLessons();
      batchState.reset([]);
      worksheet?.update(text, []);
      resultsBody.replaceChildren();
      resultsMount!.hidden = false;
      emptyState!.hidden = false;
      message.textContent =
        'No Trinket embeds or IDs were found in that text. Paste an address like https://trinket.io/embed/python/007ce36640 or a 10, 12 or 24 character ID.';
      announce('No embeds found.');
      return;
    }
    paste.setBusy(true);
    message.textContent = `Checking ${refs.length} ${refs.length === 1 ? 'embed' : 'embeds'} against the archive index...`;
    announce(message.textContent);
    resultsMount!.hidden = false;
    const indexResults = await resolveReferences(refs, source);
    if (mine !== seq) return; // a newer lookup superseded this one
    const manifest = await source.loadManifest();
    const missing = manifest.ok && manifest.manifest.complete === false ? (manifest.manifest.missing ?? []) : [];
    if (missing.length > 0) {
      indexNotice.textContent = partialIndexSentence(missing) + ' ' + PARTIAL_INDEX_ADVICE;
      indexNotice.hidden = false;
    } else {
      indexNotice.hidden = true;
    }
    const toCheck = indexResults.filter(needsLiveCheck).length;
    if (toCheck > 0) {
      message.textContent = `${toCheck} ${toCheck === 1 ? 'embed is' : 'embeds are'} not in the index. Asking archive.org whether it has a capture...`;
      announce(message.textContent);
    }
    const results = toCheck > 0 ? await runLiveChecks(indexResults) : indexResults;
    if (mine !== seq) return;
    resetLessons();
    batchState.reset(results);
    paste.setBusy(false);
    emptyState!.hidden = true;
    currentResults = [...results];
    indexMissing = missing;
    renderCurrent();
    worksheet?.update(text, results);
    message.textContent = summarizeStatuses(results);
    announce(message.textContent);
  }

  // A capture sent by the bookmark from the archive's own page (Requirement 43). It is untrusted text:
  // the address is cleared first, then the text goes through the same checks as a pasted page.
  void takeHandoff();

  async function takeHandoff(): Promise<void> {
    if (!location.hash.startsWith(`#${HANDOFF_KEY}`)) return;
    const hash = location.hash;
    history.replaceState(null, '', `${location.pathname}${location.search}`);
    resultsMount!.hidden = false;
    emptyState!.hidden = true;
    const say = (text: string): void => {
      message.textContent = text;
      announce(text);
    };
    const decoded = decodeHandoff(hash);
    if (!decoded.ok) return say(describeHandoffError(decoded.error));
    const page = decodeSavedPage(decoded.text);
    const read = extractLesson(page.text);
    const steps = manualSteps(detectPlatform({ userAgent: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints }));
    if (!read.ok) {
      return say(`The bookmark sent a page with no lesson in it. ${describeDiagnosis(diagnoseInput(page.text, page.container), `${steps.copyStep} ${steps.saveStep}`)}`);
    }
    const id = pageOwnId(read.lesson);
    if (id === undefined) return say('The bookmark sent a lesson, but the page names no embed ID, so this page cannot look up where it came from. Paste the embed address in the box above first, then paste or drop the page.');
    say(`Reading the page the bookmark sent: ${id}...`);
    const opened = await openOwnEntry(id, read.lesson);
    say(opened.ok ? `The bookmark sent the page for ${id}. It was read and is shown below as its own entry.` : opened.message);
  }
}

boot();
