import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { decodeFragment, encodeFragment, type FragmentPayload } from "../../core/src/fragment";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const wellFormed = (s: string): string => s.replace(LONE_SURROGATE, "\uFFFD");

// Well-formed Unicode: mixes ASCII, full code points, binary units (made well-formed) and awkward characters.
const text = fc
  .oneof(
    fc.string({ unit: "grapheme" }),
    fc.string({ unit: "binary" }).map(wellFormed),
    fc.constantFrom('"', "\\", "<script>", "&amp;", "\u0000", "\u2028", "\r\n", "日本語", "🐍"),
  );

const fileArb = fc.record({ name: text, content: text });

const payloadArb: fc.Arbitrary<FragmentPayload> = fc
  .record(
    {
      files: fc.array(fileArb, { maxLength: 5 }),
      name: text,
      language: text,
      lastUpdated: text,
      captureTimestamp: text,
      originalUrl: text,
    },
    { requiredKeys: ["files", "name", "language", "captureTimestamp", "originalUrl"] },
  ) as fc.Arbitrary<FragmentPayload>;

describe("fragment properties", () => {
  it("round-trips well-formed Unicode payloads", () => {
    // Feature: embed-resurrection, Property 13: Fragment round trip for well-formed Unicode payloads
    // **Validates: Requirements 7.11, 8.6**
    fc.assert(
      fc.property(payloadArb, (payload) => {
        const r = decodeFragment(encodeFragment(payload));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.payload).toEqual(payload);
      }),
      { numRuns: 100 },
    );
  });

  it("always produces a URL-safe fragment, even for ill-formed strings", () => {
    // Feature: embed-resurrection, Property 14: Encoded fragment is always URL-safe
    // **Validates: Requirements 7.7**
    const anyText = fc.oneof(text, fc.string({ unit: "binary" }));
    const anyPayload = fc.record({
      files: fc.array(fc.record({ name: anyText, content: anyText }), { maxLength: 5 }),
      name: anyText,
      language: anyText,
      captureTimestamp: anyText,
      originalUrl: anyText,
    });
    fc.assert(
      fc.property(anyPayload, (payload) => {
        const f = encodeFragment(payload);
        expect(f).toMatch(/^1[A-Za-z0-9_-]*$/);
        expect(encodeURIComponent(f)).toBe(f);
      }),
      { numRuns: 100 },
    );
  });

  it("never throws on encode or decode and always returns a typed result", () => {
    // Feature: embed-resurrection, Property 15: Encoder never throws; decoder never throws and always returns a typed result
    // **Validates: Requirements 7.10, 7.12, 7.13**
    const junk = fc.oneof(
      fc.string({ unit: "binary" }),
      fc.string({ unit: "grapheme" }),
      fc.stringMatching(/^1[A-Za-z0-9_-]{0,200}$/),
      fc.uint8Array({ maxLength: 100 }).map((b) => "1" + Buffer.from(b).toString("base64url")),
      payloadArb.map((p) => encodeFragment(p)).chain((f) =>
        fc.nat({ max: f.length }).map((n) => f.slice(0, n)),
      ),
    );
    fc.assert(
      fc.property(junk, (s) => {
        const r = decodeFragment(s);
        if (r.ok) {
          expect(Array.isArray(r.payload.files)).toBe(true);
        } else {
          expect([
            "bad-version", "bad-base64url", "inflate-failed", "bad-json", "invalid-shape",
          ]).toContain(r.error.kind);
        }
      }),
      { numRuns: 100 },
    );
    const arbitraryInput = fc.anything();
    fc.assert(
      fc.property(arbitraryInput, (x) => {
        expect(() => encodeFragment(x as FragmentPayload)).not.toThrow();
        expect(() => decodeFragment(x as string)).not.toThrow();
        const r = decodeFragment(x as string);
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 100 },
    );
  });
});
