import './theme/tokens.css';
import './theme/base.css';

import { parseReferences } from '../../core/src/parse-refs';
import { resolveReferences } from '../../core/src/index-lookup';
import type { LookupResult } from '../../core/src/types';
import { createIndexSource } from './adapters/index-source';
import { announce } from './ui/live-region';
import { mountPaste } from './ui/paste';
import { batchState } from './ui/batch-state';
import { mountBatchSummary } from './ui/batch';
import { createLessonWorkspace } from './ui/lesson';
import { renderResults, summarizeStatuses } from './ui/results';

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
  const message = document.createElement('p');
  message.className = 'hint';
  const resultsBody = document.createElement('div');
  resultsMount.append(message, resultsBody);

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
        'No Trinket embeds or IDs were found in that text. Paste an address like https://trinket.io/embed/python/007ce36640 or a 10 or 12 character ID.';
      announce('No embeds found.');
      return;
    }
    paste.setBusy(true);
    message.textContent = `Checking ${refs.length} ${refs.length === 1 ? 'embed' : 'embeds'} against the archive index...`;
    announce(message.textContent);
    resultsMount!.hidden = false;
    const results = await resolveReferences(refs, source);
    if (mine !== seq) return; // a newer lookup superseded this one
    resetLessons();
    batchState.reset(results);
    paste.setBusy(false);
    emptyState!.hidden = true;
    renderResults(resultsBody, results, {
      onSelectRecoverable: (r) => onSelectRecoverable(r),
    });
    message.textContent = summarizeStatuses(results);
    announce(message.textContent);
  }
}

boot();
