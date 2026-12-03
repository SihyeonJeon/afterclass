import { describe, it, expect } from 'vitest';
import * as fc from 'fast-check';
import {
  resolveReferences,
  shardPrefixOf,
  type IndexManifest,
  type IndexSource,
} from '../../core/src/index-lookup';
import { RECOGNIZED_TYPE_SEGMENTS } from '../../core/src/limits';
import type { EmbedReference, IndexEntry, TypeSegment } from '../../core/src/types';

type ShardState = { kind: 'ok'; entries: IndexEntry[] } | { kind: 'fail' };

/** In-memory fake IndexSource. A prefix in `manifestPrefixes` without a state fails. */
function fakeSource(opts: {
  manifestOk: boolean;
  manifestPrefixes: string[];
  shards: Map<string, ShardState>;
}): IndexSource {
  const manifest: IndexManifest = {
    shardPrefixes: opts.manifestPrefixes,
    entryCount: 0,
    buildDate: '2026-01-01',
  };
  return {
    async loadManifest() {
      return opts.manifestOk ? { ok: true, manifest } : { ok: false };
    },
    async loadShard(prefix) {
      const s = opts.shards.get(prefix);
      return s && s.kind === 'ok' ? { ok: true, entries: s.entries } : { ok: false };
    },
  };
}

// Small alphabets force prefix and ID collisions.
const PREFIXES = ['a0', 'a1', 'b0', 'b1'];
const prefixArb = fc.constantFrom(...PREFIXES);
const restArb = fc.string({ unit: fc.constantFrom('0', '1', '2'), minLength: 8, maxLength: 8 });
const idArb = fc.tuple(prefixArb, restArb).map(([p, r]) => p + r);
const typeArb = fc.constantFrom(...(RECOGNIZED_TYPE_SEGMENTS as readonly TypeSegment[]));
const timestampArb = fc.string({
  unit: fc.constantFrom(...'0123456789'.split('')),
  minLength: 14,
  maxLength: 14,
});

const entryArb: fc.Arbitrary<IndexEntry> = fc.record({
  trinketId: idArb,
  type: typeArb,
  newestCaptureTimestamp: timestampArb,
  originalUrl: fc.constant('https://trinket.io/embed/python/x'),
  httpStatus: fc.constant(200),
});

const refArb: fc.Arbitrary<EmbedReference> = fc.record({
  trinketId: idArb,
  typeSegment: fc.oneof(
    typeArb,
    fc.constant('unrecognized' as const),
    fc.constant('unspecified' as const),
  ),
  occurrenceCount: fc.integer({ min: 1, max: 5 }),
});

/** Shard contents: unique IDs, each entry placed in the shard of its own prefix. */
const entriesArb = fc.uniqueArray(entryArb, {
  maxLength: 12,
  selector: (e) => e.trinketId,
});

describe('index-lookup properties', () => {
  // Feature: embed-resurrection, Property 6: Index lookup assigns exactly one status, and it is the right one
  // **Validates: Requirements 2.1, 2.2, 2.3, 2.6, 2.7, 2.12**
  it('assigns the right single status for any simulated index source', async () => {
    const scenario = fc.record({
      manifestOk: fc.boolean(),
      manifestPrefixes: fc.subarray(PREFIXES),
      failing: fc.subarray(PREFIXES),
      entries: entriesArb,
      refs: fc.array(refArb, { maxLength: 10 }),
    });

    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const shards = new Map<string, ShardState>();
        for (const p of s.manifestPrefixes) {
          shards.set(
            p,
            s.failing.includes(p)
              ? { kind: 'fail' }
              : { kind: 'ok', entries: s.entries.filter((e) => shardPrefixOf(e.trinketId) === p) },
          );
        }
        const source = fakeSource({
          manifestOk: s.manifestOk,
          manifestPrefixes: s.manifestPrefixes,
          shards,
        });

        const results = await resolveReferences(s.refs, source);

        expect(results).toHaveLength(s.refs.length);
        results.forEach((r, i) => {
          const ref = s.refs[i]!;
          expect(r.reference).toBe(ref);
          const prefix = shardPrefixOf(ref.trinketId);
          const shard = shards.get(prefix);
          const entry = s.entries.find((e) => e.trinketId === ref.trinketId);

          if (!s.manifestOk) {
            expect(r.status).toBe('lookup unavailable');
          } else if (shard && shard.kind === 'fail') {
            expect(r.status).toBe('lookup unavailable');
          } else if (!shard || !entry) {
            expect(r.status).toBe('not captured');
            expect(r.capturedType).toBeUndefined();
          } else if (ref.typeSegment === 'unspecified' || ref.typeSegment === entry.type) {
            expect(r.status).toBe('recoverable');
            expect(r.entry).toEqual(entry);
          } else {
            // User-decided behaviour: type mismatch is "not captured", with the captured type exposed.
            expect(r.status).toBe('not captured');
            expect(r.capturedType).toBe(entry.type);
          }
          if (r.status !== 'recoverable') expect(r.entry).toBeUndefined();
        });
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 7: Shard failure isolation
  // **Validates: Requirements 2.4, 2.5**
  it('a single failing shard only affects references mapped to it', async () => {
    const scenario = fc
      .record({
        failed: prefixArb,
        entries: entriesArb,
        refs: fc.array(refArb, { minLength: 1, maxLength: 12 }),
      })
      .map((s) => ({ ...s }));

    await fc.assert(
      fc.asyncProperty(scenario, async (s) => {
        const shards = new Map<string, ShardState>();
        for (const p of PREFIXES) {
          shards.set(
            p,
            p === s.failed
              ? { kind: 'fail' }
              : { kind: 'ok', entries: s.entries.filter((e) => shardPrefixOf(e.trinketId) === p) },
          );
        }
        const source = fakeSource({ manifestOk: true, manifestPrefixes: PREFIXES, shards });

        const results = await resolveReferences(s.refs, source);

        results.forEach((r, i) => {
          const onFailed = shardPrefixOf(s.refs[i]!.trinketId) === s.failed;
          if (onFailed) {
            expect(r.status).toBe('lookup unavailable');
          } else {
            expect(r.status).not.toBe('lookup unavailable');
          }
        });
      }),
      { numRuns: 100 },
    );
  });
});
