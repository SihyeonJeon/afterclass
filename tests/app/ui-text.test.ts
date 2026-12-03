// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { renderResults, summarizeStatuses } from '../../app/src/ui/results';
import { createReplacementPanel } from '../../app/src/ui/replacement';
import { createBatchState } from '../../app/src/ui/batch-state';
import { FRAGMENT_LENGTH_LIMIT, type FragmentPayload } from '../../core/src/fragment';
import type { EmbedReference, LookupResult, ReferenceStatus } from '../../core/src/types';

function ref(id: string, over: Partial<EmbedReference> = {}): EmbedReference {
  return { trinketId: id, typeSegment: 'python', occurrenceCount: 1, ...over };
}

const RECOVERABLE: LookupResult = {
  reference: ref('00aa000011'),
  status: 'recoverable',
  entry: {
    trinketId: '00aa000011',
    type: 'python',
    newestCaptureTimestamp: '20240115123456',
    originalUrl: 'https://trinket.io/embed/python/00aa000011',
    httpStatus: 200,
  },
};
const NOT_CAPTURED: LookupResult = { reference: ref('22cc000033'), status: 'not captured' };
const UNAVAILABLE: LookupResult = { reference: ref('55ff000066'), status: 'lookup unavailable' };

function render(results: LookupResult[], onSelect: (r: LookupResult) => void = () => {}): HTMLElement {
  const container = document.createElement('div');
  document.body.append(container);
  renderResults(container, results, { onSelectRecoverable: onSelect });
  return container;
}

beforeEach(() => {
  document.body.replaceChildren();
});

describe('renderResults', () => {
  it('shows exactly one status word per row, and its text is the status', () => {
    const c = render([RECOVERABLE, NOT_CAPTURED, UNAVAILABLE]);
    const rows = [...c.querySelectorAll('li')];
    expect(rows).toHaveLength(3);
    const statuses: ReferenceStatus[] = ['recoverable', 'not captured', 'lookup unavailable'];
    rows.forEach((row, i) => {
      const badges = row.querySelectorAll('.status-word');
      expect(badges).toHaveLength(1);
      expect(badges[0]!.textContent).toBe(statuses[i]);
      expect(row.dataset.status).toBe(statuses[i]);
    });
  });

  it('status is conveyed as text, not only by class', () => {
    const c = render([NOT_CAPTURED]);
    expect(c.querySelector('li')!.textContent).toContain('Status: not captured');
  });

  it('"not captured" never says that no archived copy exists', () => {
    for (const result of [
      NOT_CAPTURED,
      { ...NOT_CAPTURED, basis: 'live check nothing' as const },
      { ...NOT_CAPTURED, capturedType: 'python3' as const },
      { reference: ref('22cc000033', { typeSegment: 'unrecognized', rawTypeSegment: 'x' }), status: 'not captured' as const },
    ]) {
      const note = render([result]).querySelector('.result-note')!.textContent!;
      expect(note).not.toMatch(/No archived copy was found|no archived copy exists|has no archived copy/i);
    }
  });

  it('"not captured" after the live check found nothing says what was checked and what that does not show', () => {
    const note = render([{ ...NOT_CAPTURED, basis: 'live check nothing' }]).querySelector('.result-note')!.textContent!;
    expect(note).toContain('Not in our index, and the live check found nothing.');
    expect(note).toContain('misses captures whose original address had a query string');
    expect(note).toContain("isn't proof that no capture exists");
    expect(note).toContain('cannot recover this lesson from what it found');
  });

  it('"not captured" without a live check says the live check was not made', () => {
    const note = render([NOT_CAPTURED]).querySelector('.result-note')!.textContent!;
    expect(note).toContain("Not in our index. The live check wasn't made for this embed.");
  });

  it('a partial index is named in the miss text', () => {
    const container = document.createElement('div');
    renderResults(container, [{ ...NOT_CAPTURED, basis: 'live check nothing' }], { onSelectRecoverable: () => {}, indexPartial: ['html: page 1 (last status 502)'] });
    expect(container.textContent).toContain('The shipped index is partial (missing: html: page 1 (last status 502))');
  });

  it('"recoverable" found by live check says so and that it is not in the shipped index', () => {
    const live: LookupResult = { ...RECOVERABLE, basis: 'live check found' };
    const c = render([live]);
    expect(c.querySelector('.result-note')!.textContent).toContain('Found by live check');
    expect(c.querySelector('.result-note')!.textContent).toContain("isn't in our shipped index");
    expect(c.textContent).toContain('Capture found by live check: 2024-01-15.');
    expect(c.querySelector('.status-word')!.textContent).toBe('recoverable');
  });

  it('"lookup unavailable" after a live check that could not finish says we do not know', () => {
    const note = render([{ reference: ref('55ff000066'), status: 'lookup unavailable', basis: 'live check unavailable', liveCheckReason: 'the request failed or timed out' }])
      .querySelector('.result-note')!.textContent!;
    expect(note).toContain('Not in our index, and the live check could not be completed (the request failed or timed out).');
    expect(note).toContain("We don't know whether a capture exists.");
  });

  it('"lookup unavailable" for an embed past the live check limit says why', () => {
    const note = render([{ reference: ref('55ff000066'), status: 'lookup unavailable', basis: 'live check skipped', liveCheckReason: 'the live check is limited to 100 embeds per paste' }])
      .querySelector('.result-note')!.textContent!;
    expect(note).toContain('limited to 100 embeds per paste');
    expect(note).toContain("We don't know whether a capture exists.");
  });

  it('"not captured" with a type mismatch names the captured type', () => {
    const note = render([{ ...NOT_CAPTURED, capturedType: 'python3' }])
      .querySelector('.result-note')!.textContent!;
    expect(note).toContain('type "python3"');
  });

  it('"lookup unavailable" copy says the embed was not checked and does not claim it is uncaptured', () => {
    const note = render([UNAVAILABLE]).querySelector('.result-note')!.textContent!;
    expect(note).toContain("wasn't checked");
    expect(note).toContain("doesn't mean it has no archived copy");
    expect(note).not.toContain('No archived copy was found');
  });

  it('offers a recover button only on recoverable rows, and it reports the chosen result', () => {
    const picked: LookupResult[] = [];
    const c = render([RECOVERABLE, NOT_CAPTURED, UNAVAILABLE], (r) => picked.push(r));
    const buttons = c.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.closest('li')!.dataset.status).toBe('recoverable');
    expect(buttons[0]!.getAttribute('aria-label')).toBe('Recover this lesson: 00aa000011');
    buttons[0]!.click();
    expect(picked).toEqual([RECOVERABLE]);
  });

  it('shows the capture date for a recoverable row, formatted as a date', () => {
    expect(render([RECOVERABLE]).textContent).toContain('Newest indexed capture: 2024-01-15.');
  });

  it('inserts hostile values as text, never as elements', () => {
    const hostile = ref('<img src=x onerror=alert(1)>', {
      typeSegment: 'unrecognized',
      rawTypeSegment: '<script>x</script>',
    });
    const c = render([{ reference: hostile, status: 'not captured' }]);
    expect(c.querySelector('img, script')).toBeNull();
    expect(c.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(c.textContent).toContain('unrecognized type "<script>x</script>"');
  });

  it('replaces earlier results on re-render', () => {
    const c = render([RECOVERABLE]);
    renderResults(c, [NOT_CAPTURED], { onSelectRecoverable: () => {} });
    expect(c.querySelectorAll('li')).toHaveLength(1);
  });

  it('summarizeStatuses counts each status', () => {
    expect(summarizeStatuses([RECOVERABLE, NOT_CAPTURED, NOT_CAPTURED, UNAVAILABLE])).toBe(
      'Found 4 embeds: 1 recoverable, 2 not captured, 1 lookup unavailable.',
    );
    expect(summarizeStatuses([])).toBe('No embeds found.');
  });
});

describe('createReplacementPanel (DOM)', () => {
  const payload: FragmentPayload = {
    files: [{ name: 'main.py', content: 'print("hi")\n' }],
    name: 'Hello',
    language: 'python',
    captureTimestamp: '20240115123456',
    originalUrl: 'https://trinket.io/embed/python/00aa000011',
  };
  const BASE = 'https://user.github.io/repo/';

  function panel(opts: { fragment?: string; clipboard?: { writeText(t: string): Promise<void> } | undefined }) {
    const state = createBatchState();
    state.reset([RECOVERABLE]);
    const key = state.entries()[0]!.result.reference;
    const root = createReplacementPanel(document, {
      payload,
      baseUrl: BASE,
      key: `${key.typeSegment}:${key.rawTypeSegment ?? ''}:${key.trinketId}`,
      state,
      idPrefix: 'rp',
      ...opts,
    });
    document.body.append(root);
    return { root, state };
  }
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('shows the URL and snippet in read-only boxes and records the URL in state', () => {
    const { root, state } = panel({ clipboard: { writeText: async () => {} } });
    const url = root.querySelector<HTMLTextAreaElement>('#rp-url')!;
    const snippet = root.querySelector<HTMLTextAreaElement>('#rp-snippet')!;
    expect(url.readOnly).toBe(true);
    expect(url.value.startsWith('https://user.github.io/repo/runner.html#')).toBe(true);
    expect(snippet.value).toContain(`<iframe src="${url.value}"`);
    expect(state.entries()[0]!.replacementUrl).toBe(url.value);
  });

  it('copy success: writes the text, says so in the status line', async () => {
    const written: string[] = [];
    const { root } = panel({ clipboard: { writeText: async (t) => void written.push(t) } });
    root.querySelectorAll('button')[0]!.click();
    await flush();
    expect(written).toEqual([root.querySelector<HTMLTextAreaElement>('#rp-url')!.value]);
    expect(root.querySelector('#rp-url-status')!.textContent).toBe('Replacement link copied to the clipboard.');
  });

  it('copy fallback: with no clipboard the box is selected and the message says to copy by hand', async () => {
    const { root } = panel({ clipboard: undefined });
    root.querySelectorAll('button')[1]!.click();
    await flush();
    const box = root.querySelector<HTMLTextAreaElement>('#rp-snippet')!;
    expect(document.activeElement).toBe(box);
    expect(box.selectionStart).toBe(0);
    expect(box.selectionEnd).toBe(box.value.length);
    expect(root.querySelector('#rp-snippet-status')!.textContent).toContain('copy it by hand');
  });

  it('copy fallback: a rejected clipboard write behaves the same', async () => {
    const { root } = panel({ clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    root.querySelectorAll('button')[0]!.click();
    await flush();
    expect(document.activeElement).toBe(root.querySelector('#rp-url'));
    expect(root.querySelector('#rp-url-status')!.textContent).toContain('Could not use the clipboard');
  });

  it('over the limit: shows both numbers in an alert, offers no link boxes or state URL, and offers the two downloads', () => {
    const length = FRAGMENT_LENGTH_LIMIT + 1;
    const { root, state } = panel({ fragment: '1' + 'A'.repeat(length - 1) });
    const line = root.querySelector('.replacement-length')!;
    expect(line.getAttribute('role')).toBe('alert');
    expect(line.textContent).toContain(`Encoded length: ${length} characters`);
    expect(line.textContent).toContain(`Limit: ${FRAGMENT_LENGTH_LIMIT} characters`);
    expect(root.querySelector('textarea')).toBeNull();
    expect(state.entries()[0]!.replacementUrl).toBeUndefined();
    expect(Array.from(root.querySelectorAll('button')).map((b) => b.textContent)).toEqual([
      'Download the lesson files (zip)',
      'Download one page that runs the lesson (HTML)',
    ]);
    expect(root.querySelector('.replacement-downloads')!.textContent).toContain('Why there is no link');
  });
});
