import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  describeReplacement,
  describeRowOutcome,
  describeRowType,
  serializeReport,
} from '../../app/src/ui/batch';
import { createBatchState, referenceKey } from '../../app/src/ui/batch-state';
import { buildBatchReport } from '../../core/src/batch';
import type { IndexEntry, LookupResult } from '../../core/src/types';

const META = { captureTimestamp: '20240115123456', originalUrl: 'https://trinket.io/embed/python/x' };
const SECRET = 'SECRET_LESSON_BODY_9f3a_print("boo")';

function result(id: string, status: LookupResult['status'] = 'recoverable'): LookupResult {
  const entry: IndexEntry = {
    trinketId: id,
    type: 'python',
    newestCaptureTimestamp: '20240115123456',
    originalUrl: `https://trinket.io/embed/python/${id}`,
    httpStatus: 200,
  };
  return {
    reference: { trinketId: id, typeSegment: 'python', occurrenceCount: 2 },
    status,
    ...(status === 'recoverable' ? { entry } : {}),
  };
}

describe('batch summary from batchState', () => {
  it('counts a reference as revived only after its lesson is extracted', () => {
    const state = createBatchState();
    const a = result('aaaaaaaaaa');
    const b = result('bbbbbbbbbb');
    state.reset([a, b, result('cccccccccc', 'not captured')]);
    expect(buildBatchReport(state.rows()).summaryText).toBe('0 of 3 revived');

    state.markAwaitingCapture(referenceKey(a.reference));
    expect(buildBatchReport(state.rows()).summaryText).toBe('0 of 3 revived');

    state.markFailed(referenceKey(a.reference), { kind: 'malformed-json', message: 'x' });
    expect(buildBatchReport(state.rows()).summaryText).toBe('0 of 3 revived');

    const payload = { files: [{ name: 'main.py', content: SECRET }], name: 'n', language: 'python', ...META };
    state.markRecovered(referenceKey(b.reference), payload, 'frag');
    expect(buildBatchReport(state.rows()).summaryText).toBe('1 of 3 revived');
  });

  it('serialises a report with no lesson file content, and it round-trips', () => {
    const state = createBatchState();
    const b = result('bbbbbbbbbb');
    state.reset([b]);
    state.markRecovered(
      referenceKey(b.reference),
      { files: [{ name: 'main.py', content: SECRET }], name: 'n', language: 'python', ...META },
      'frag',
    );
    state.setReplacementUrl(referenceKey(b.reference), 'https://x.test/runner.html#frag');
    const report = buildBatchReport(state.rows());
    const text = serializeReport(report);
    expect(text).not.toContain(SECRET);
    expect(text).not.toContain('"content"');
    expect(JSON.parse(text)).toEqual(report);
  });

  it('never serialises file content, for arbitrary content', () => {
    fc.assert(
      fc.property(fc.string({ minLength: 12 }).map((s) => `@@${s}@@`), (content) => {
        const state = createBatchState();
        const r = result('dddddddddd');
        state.reset([r]);
        state.markRecovered(
          referenceKey(r.reference),
          { files: [{ name: 'main.py', content }], name: 'n', language: 'python', ...META },
          'frag',
        );
        const text = serializeReport(buildBatchReport(state.rows()));
        expect(JSON.stringify(JSON.parse(text))).not.toContain(JSON.stringify(content).slice(1, -1));
      }),
    );
  });
});

describe('row descriptions', () => {
  const base = { typeSegment: 'python' as const, trinketId: 'a', occurrenceCount: 1, status: 'recoverable' as const };
  it('describes outcomes and replacement presence', () => {
    expect(describeRowOutcome({ ...base, extraction: 'awaiting-capture' })).toBe('Awaiting a capture');
    expect(describeRowOutcome({ ...base, extraction: { ok: true, fileCount: 2 } })).toBe('Extracted (2 files)');
    expect(describeRowOutcome({ ...base, extraction: { ok: false, error: { kind: 'truncated-input', message: 'm' } } })).toBe(
      'Failed: truncated-input',
    );
    expect(describeReplacement({ ...base, extraction: 'not-attempted' })).toBe('No');
    expect(describeReplacement({ ...base, extraction: 'not-attempted', replacementUrl: 'u' })).toBe('Yes');
    expect(describeRowType({ ...base, typeSegment: 'unspecified', extraction: 'not-attempted' })).toBe('type not stated');
  });
});
