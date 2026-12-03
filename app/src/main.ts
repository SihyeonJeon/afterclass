import './theme/tokens.css';
import './theme/base.css';

import { parseReferences } from '../../core/src/parse-refs';
import { resolveReferences } from '../../core/src/index-lookup';
import type { LookupResult } from '../../core/src/types';
import { createIndexSource } from './adapters/index-source';
import { runLiveChecks } from './adapters/live-check';
import { needsLiveCheck } from '../../core/src/live-check';
import { announce } from './ui/live-region';
import { mountPaste } from './ui/paste';
import { mountDemo } from './ui/demo';
import { batchState } from './ui/batch-state';
import { mountBatchSummary } from './ui/batch';
import { createLessonWorkspace } from './ui/lesson';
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

  const lessonMount = document.getElementById('lesson-mount');
  if (lessonMount) {
    const workspace = createLessonWorkspace({ mount: lessonMount, state: batchState });
    setSelectRecoverableHandler((r) => workspace.select(r));
    resetLessons = () => workspace.reset();
  }

  const summaryMount = document.getElementById('batch-summary-mount');
  if (summaryMount) mountBatchSummary({ mount: summaryMount, state: batchState });

  const source = createIndexSource();

  const demoStart = document.getElementById('demo-start-mount');
  const demoSection = document.getElementById('demo-section');
  const demoStages = document.getElementById('demo-stages-mount');
  const demoPanel = document.getElementById('demo-mount');
  if (demoStart && demoSection && demoStages && demoPanel) {
    mountDemo({ startMount: demoStart, section: demoSection, stagesMount: demoStages, panelMount: demoPanel });
  }

  // State what the shipped index holds, from its own manifest (never a figure written into the page).
  const facts = document.getElementById('index-facts');
  if (facts) {
    void source.loadManifest().then((m) => {
      if (!m.ok) return;
      const when = m.manifest.captureCutoff !== undefined ? ` before ${m.manifest.captureCutoff.slice(0, 4)}-${m.manifest.captureCutoff.slice(4, 6)}-${m.manifest.captureCutoff.slice(6, 8)}` : '';
      facts.textContent = `The index shipped with this page lists ${m.manifest.entryCount.toLocaleString('en-US')} embed IDs that the Wayback Machine captured${when} (built ${m.manifest.buildDate}). A listed ID has a capture. Whether that capture still holds the lesson is only known once it is read, and each embed is checked on its own.`;
    });
  }
  const message = document.createElement('p');
  message.className = 'hint';
  const indexNotice = document.createElement('p');
  indexNotice.className = 'panel index-notice';
  indexNotice.id = 'index-notice';
  indexNotice.hidden = true;
  const resultsBody = document.createElement('div');
  resultsMount.append(message, indexNotice, resultsBody);

  let seq = 0;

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
    renderResults(resultsBody, results, {
      onSelectRecoverable: (r) => onSelectRecoverable(r),
      indexPartial: missing,
    });
    message.textContent = summarizeStatuses(results);
    announce(message.textContent);
  }
}

boot();
