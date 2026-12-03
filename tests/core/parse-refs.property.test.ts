import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { parseReferences, formatReferences } from "../../core/src/parse-refs";
import { RECOGNIZED_TYPE_SEGMENTS } from "../../core/src/limits";
import type { EmbedReference } from "../../core/src/types";

const RUNS = 500;
const RECOGNIZED = new Set<string>(RECOGNIZED_TYPE_SEGMENTS);

// ---- generators ----------------------------------------------------------

const HEX = "0123456789abcdef".split("");
const hexRun = (min: number, max: number) =>
  fc.array(fc.constantFrom(...HEX), { minLength: min, maxLength: max }).map((a) => a.join(""));
const hexId = fc.oneof(hexRun(10, 10), hexRun(12, 12), hexRun(24, 24));

const recognizedSegment = fc.constantFrom(...RECOGNIZED_TYPE_SEGMENTS);

const unrecognizedSegment = fc
  .stringMatching(/^[a-z0-9_-]{1,12}$/)
  .filter((s) => !RECOGNIZED.has(s));

type Spec =
  | { kind: "typed"; segment: string; id: string }
  | { kind: "unrecognized"; segment: string; id: string }
  | { kind: "bare"; id: string };

const specArb: fc.Arbitrary<Spec> = fc.oneof(
  fc.record({ kind: fc.constant("typed" as const), segment: recognizedSegment, id: hexId }),
  fc.record({ kind: fc.constant("unrecognized" as const), segment: unrecognizedSegment, id: hexId }),
  fc.record({ kind: fc.constant("bare" as const), id: hexId }),
);

const keyOf = (s: Spec): string =>
  s.kind === "bare" ? `b::${s.id}` : `${s.kind === "typed" ? "t" : "u"}:${s.segment}:${s.id}`;

const distinctSpecs = (max: number) =>
  fc.uniqueArray(specArb, { selector: keyOf, minLength: 1, maxLength: max });

const urlOf = (s: { segment: string; id: string }, scheme = "https") =>
  `${scheme}://trinket.io/embed/${s.segment}/${s.id}`;

const textOf = (s: Spec): string => (s.kind === "bare" ? s.id : urlOf(s));

const refKey = (r: EmbedReference): string =>
  r.typeSegment === "unspecified"
    ? `b::${r.trinketId}`
    : r.typeSegment === "unrecognized"
      ? `u:${r.rawTypeSegment}:${r.trinketId}`
      : `t:${r.typeSegment}:${r.trinketId}`;

// Filler words that must never be read as references.
const wrongLengthHex = fc.oneof(hexRun(1, 9), hexRun(11, 11), hexRun(13, 23), hexRun(25, 40));
const hexInsideWord = fc
  .tuple(
    fc.stringMatching(/^[g-z_]{0,3}$/),
    fc.oneof(hexRun(10, 12), hexRun(24, 24)),
    fc.stringMatching(/^[g-z_]{0,3}$/),
  )
  .filter(([a, , c]) => a.length + c.length > 0)
  .map(([a, b, c]) => a + b + c);
const upperHex = fc.stringMatching(/^[0-9A-F]{10}$/).filter((s) => /[A-F]/.test(s));
const plainWord = fc.stringMatching(/^[g-z .,;:!]{0,8}$/);
const fillerWord = fc.oneof(wrongLengthHex, hexInsideWord, upperHex, plainWord);
const filler = fc.array(fillerWord, { maxLength: 4 }).map((w) => w.join(" "));

// ---- properties ----------------------------------------------------------

describe("parseReferences properties", { timeout: 120_000 }, () => {
  it("Property 1: Embed reference round trip", () => {
    // Feature: embed-resurrection, Property 1: Embed reference round trip
    fc.assert(
      fc.property(
        distinctSpecs(8),
        fc.array(fc.integer({ min: 1, max: 4 }), { minLength: 8, maxLength: 8 }),
        (specs, counts) => {
          const refs: EmbedReference[] = specs.map((s, i) => {
            const occurrenceCount = counts[i]!;
            if (s.kind === "bare")
              return { trinketId: s.id, typeSegment: "unspecified", occurrenceCount };
            if (s.kind === "typed")
              return {
                trinketId: s.id,
                typeSegment: s.segment as EmbedReference["typeSegment"],
                occurrenceCount,
                originalUrl: urlOf(s),
              };
            return {
              trinketId: s.id,
              typeSegment: "unrecognized",
              rawTypeSegment: s.segment,
              occurrenceCount,
              originalUrl: urlOf(s),
            };
          });
          const parsed = parseReferences(formatReferences(refs));
          expect(parsed).toEqual(refs);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("Property 2: Reference parser finds every embedded reference and invents none", () => {
    // Feature: embed-resurrection, Property 2: Reference parser finds every embedded reference and invents none
    fc.assert(
      fc.property(
        distinctSpecs(6),
        fc.array(filler, { minLength: 7, maxLength: 7 }),
        (specs, fillers) => {
          let text = fillers[0]!;
          specs.forEach((s, i) => {
            text += `\n${textOf(s)}\n${fillers[i + 1]!}`;
          });
          const parsed = parseReferences(text);
          expect(parsed.map(refKey)).toEqual(specs.map(keyOf));
          expect(parsed.every((r) => r.occurrenceCount === 1)).toBe(true);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("Property 3: URL variations collapse to the same reference", () => {
    // Feature: embed-resurrection, Property 3: URL variations collapse to the same reference
    const suffix = fc.oneof(
      fc.constant(""),
      fc.stringMatching(/^\?[A-Za-z0-9=&_.-]{0,15}$/),
      fc.stringMatching(/^#[A-Za-z0-9=&_.-]{0,15}$/),
      fc.stringMatching(/^\?[A-Za-z0-9=&_.-]{0,8}#[A-Za-z0-9=&_.-]{0,8}$/),
    );
    fc.assert(
      fc.property(
        fc.oneof(
          fc.record({ segment: recognizedSegment as fc.Arbitrary<string>, id: hexId }),
          fc.record({ segment: unrecognizedSegment, id: hexId }),
        ),
        fc.constantFrom("http", "https"),
        suffix,
        fc.constantFrom("plain", "iframe", "markdown"),
        (s, scheme, suf, wrap) => {
          const canonical = parseReferences(urlOf(s));
          expect(canonical).toHaveLength(1);
          const url = urlOf(s, scheme) + suf;
          const text =
            wrap === "iframe"
              ? `<iframe src="${url}" width="100%" height="356"></iframe>`
              : wrap === "markdown"
                ? `[open lesson](${url})`
                : url;
          const parsed = parseReferences(text);
          expect(parsed).toHaveLength(1);
          expect(parsed[0]!.typeSegment).toBe(canonical[0]!.typeSegment);
          expect(parsed[0]!.trinketId).toBe(canonical[0]!.trinketId);
          expect(parsed[0]!.rawTypeSegment).toBe(canonical[0]!.rawTypeSegment);
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("Property 4: Duplicate references are counted, not multiplied", () => {
    // Feature: embed-resurrection, Property 4: Duplicate references are counted, not multiplied
    fc.assert(
      fc.property(
        distinctSpecs(6).chain((specs) =>
          fc
            .array(fc.integer({ min: 1, max: 5 }), {
              minLength: specs.length,
              maxLength: specs.length,
            })
            .chain((counts) => {
              const flat = specs.flatMap((s, i) => Array<Spec>(counts[i]!).fill(s));
              return fc
                .shuffledSubarray(flat, { minLength: flat.length, maxLength: flat.length })
                .map((shuffled) => ({ specs, counts, shuffled }));
            }),
        ),
        ({ specs, counts, shuffled }) => {
          const parsed = parseReferences(shuffled.map(textOf).join("\n"));
          expect(parsed).toHaveLength(specs.length);
          const byKey = new Map(parsed.map((r) => [refKey(r), r.occurrenceCount]));
          specs.forEach((s, i) => expect(byKey.get(keyOf(s))).toBe(counts[i]));
        },
      ),
      { numRuns: RUNS },
    );
  });

  it("Property 5: Reference parser never throws", () => {
    // Feature: embed-resurrection, Property 5: Reference parser never throws
    const junk = fc.oneof(
      fc.string({ unit: "binary" }),
      fc.string({ unit: "grapheme" }),
      fc
        .array(
          fc.constantFrom(
            "trinket.io", "/embed/", "https://", "http:", "\\/", "python", "007ce36640",
            "<iframe src=\"", "](", "?", "#", "\\", "%", "\u0000", "\ud800", "a".repeat(50),
          ),
          { maxLength: 20 },
        )
        .map((a) => a.join("")),
    );
    fc.assert(
      fc.property(junk, (s) => {
        const r = parseReferences(s);
        expect(Array.isArray(r)).toBe(true);
      }),
      { numRuns: RUNS },
    );
  });
});

describe("24-character IDs (Req 29)", () => {
  const id24 = "5bd87309252b505228f1ebe4";
  it("reads a 24-character ID in an address, with the sharePage query dropped from the reference", () => {
    const refs = parseReferences(`<iframe src="https://trinket.io/embed/python/${id24}?sharePage=true&start=result"></iframe>`);
    expect(refs).toEqual([
      { trinketId: id24, typeSegment: "python", occurrenceCount: 1, originalUrl: `https://trinket.io/embed/python/${id24}` },
    ]);
  });
  it("reads a bare 24-character ID, and still refuses runs of 22, 23 and 26 characters", () => {
    expect(parseReferences(id24)).toEqual([{ trinketId: id24, typeSegment: "unspecified", occurrenceCount: 1 }]);
    for (const n of [14, 22, 23, 25, 26]) expect(parseReferences(id24.padEnd(n, "a").slice(0, n))).toEqual([]);
  });
});
