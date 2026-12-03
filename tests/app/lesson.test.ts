import { describe, expect, it } from 'vitest';
import {
  ARCHIVED_STATEMENT,
  buildProvenance,
  describeExtractionError,
  describeFetchError,
  payloadFromLesson,
  runnerAvailability,
} from '../../app/src/ui/lesson';
import { createBatchState, referenceKey } from '../../app/src/ui/batch-state';
import { buildBatchReport } from '../../core/src/batch';
import { FRAGMENT_LENGTH_LIMIT, decodeFragment, encodeFragment } from '../../core/src/fragment';
import { MAX_MESSAGE_FRAGMENT_LENGTH, parseHostCommand, makeCommand } from '../../app/src/runner/messages';
import type { ExtractionErrorKind, IndexEntry, Lesson, LookupResult } from '../../core/src/types';

const entry: IndexEntry = {
  trinketId: '007ce36640',
  type: 'python',
  newestCaptureTimestamp: '20240115123456',
  originalUrl: 'https://trinket.io/embed/python/007ce36640?toggleCode=true',
  httpStatus: 200,
};
const lesson: Lesson = {
  files: [{ name: 'main.py', content: 'print("hi")' }],
  name: 'Hello',
  language: 'python',
  lastUpdated: '2020-01-01T00:00:00Z',
  assetNames: ['a.png'],
  assetReferences: [{ name: 'a.png', url: 'https://assets.invalid/a.png' }],
};
const result: LookupResult = {
  reference: { trinketId: entry.trinketId, typeSegment: 'python', occurrenceCount: 1 },
  status: 'recoverable',
  entry,
};

describe('describeExtractionError', () => {
  const kinds: ExtractionErrorKind[] = ['no-lesson-object', 'malformed-json', 'invalid-shape', 'truncated-input'];
  it('gives a distinct sentence naming each kind in words', () => {
    const texts = kinds.map((kind) => describeExtractionError({ kind, message: 'm' }));
    expect(new Set(texts).size).toBe(kinds.length);
    expect(texts[0]).toContain('no lesson object');
    expect(texts[1]).toContain('malformed JSON');
    expect(texts[2]).toContain('invalid shape');
    expect(texts[3]).toContain('truncated input');
  });
  it('names the failing field for invalid-shape', () => {
    expect(describeExtractionError({ kind: 'invalid-shape', field: 'lang', message: 'm' })).toContain('"lang"');
  });
  it('describes every fetch error kind', () => {
    for (const kind of ['network-error', 'timeout', 'not-found', 'proxy-rejected'] as const) {
      expect(describeFetchError({ kind, message: 'x' }).length).toBeGreaterThan(5);
    }
  });
});

describe('buildProvenance', () => {
  it('shows date, link, statement, last updated and assets', () => {
    const p = buildProvenance(entry, lesson);
    expect(p.captureDate).toBe('2024-01-15 12:34:56 UTC');
    expect(p.captureUrl).toBe(`https://web.archive.org/web/20240115123456id_/${entry.originalUrl}`);
    expect(p.statement).toBe(ARCHIVED_STATEMENT);
    expect(p.lastUpdated).toBe('2020-01-01T00:00:00Z');
    expect(p.assets).toContain('1 asset');
  });
  it('says "capture date unknown" for a bad timestamp and omits absent fields', () => {
    const p = buildProvenance({ ...entry, newestCaptureTimestamp: '20241345123456' }, { assetNames: [] });
    expect(p.captureDate).toBe('capture date unknown');
    expect(p.lastUpdated).toBeUndefined();
    expect(p.assets).toBe('');
  });
});

describe('fragment for the runner', () => {
  it('payload round-trips through the fragment the runner decodes', () => {
    const payload = payloadFromLesson(entry, lesson);
    const decoded = decodeFragment(`#${encodeFragment(payload)}`);
    expect(decoded.ok && decoded.payload.files).toEqual(lesson.files);
    expect(decoded.ok && decoded.payload.captureTimestamp).toBe(entry.newestCaptureTimestamp);
  });
  it('still shows the runner over the replacement limit, and the load message accepts it', () => {
    const fragment = '1' + 'A'.repeat(FRAGMENT_LENGTH_LIMIT + 500);
    expect(runnerAvailability(fragment)).toEqual({ show: true, withinLimit: false, length: fragment.length });
    expect(parseHostCommand(makeCommand('load', `#${fragment}`))).not.toBeNull();
  });
  it('does not show the runner when the load message would be refused', () => {
    const fragment = '1' + 'A'.repeat(MAX_MESSAGE_FRAGMENT_LENGTH);
    expect(runnerAvailability(fragment).show).toBe(false);
    expect(parseHostCommand(makeCommand('load', `#${fragment}`))).toBeNull();
  });
});

describe('batch state', () => {
  it('keeps references independent and feeds buildBatchReport without file content', () => {
    const other: LookupResult = {
      reference: { trinketId: 'aaaaaaaaaa', typeSegment: 'python', occurrenceCount: 2 },
      status: 'recoverable',
      entry: { ...entry, trinketId: 'aaaaaaaaaa' },
    };
    const state = createBatchState();
    let changes = 0;
    state.subscribe(() => changes++);
    state.reset([result, other, result]);
    expect(state.entries()).toHaveLength(2);
    const k1 = referenceKey(result.reference);
    const k2 = referenceKey(other.reference);
    state.markAwaitingCapture(k1);
    state.markFailed(k2, { kind: 'truncated-input', message: 'cut' });
    let report = buildBatchReport(state.rows());
    expect(report.summaryText).toBe('0 of 2 read from a capture (0 runs here, 0 runs with notes, 0 cannot run here)');
    expect(report.rows[0]!.extraction).toBe('awaiting-capture');
    expect(report.rows[1]!.extraction).toEqual({ ok: false, error: { kind: 'truncated-input', message: 'cut' } });

    const payload = payloadFromLesson(entry, lesson);
    state.markRecovered(k1, payload, encodeFragment(payload));
    report = buildBatchReport(state.rows());
    expect(report.summaryText).toBe('1 of 2 read from a capture (0 runs here, 1 runs with notes, 0 cannot run here)');
    expect(JSON.stringify(report)).not.toContain('print(');
    expect(changes).toBeGreaterThan(3);
  });
  it('ignores updates for unknown keys', () => {
    const state = createBatchState();
    state.markFailed('nope', { kind: 'malformed-json', message: 'x' });
    expect(state.entries()).toEqual([]);
  });
});
