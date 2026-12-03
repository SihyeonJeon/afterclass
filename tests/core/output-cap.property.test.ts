import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { OutputTail, cutNote, OUTPUT_CAP_CHARS } from "../../core/src/output-cap";

const chunk = fc.oneof(fc.string({ maxLength: 30 }), fc.constantFrom("😀", "\n", "é", "x".repeat(50)));

describe("OutputTail", () => {
  it("keeps a suffix of the whole output, within the cap, and counts every dropped character", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 60 }), fc.array(chunk, { maxLength: 60 }), (cap, chunks) => {
        const t = new OutputTail(cap);
        for (const c of chunks) t.append(c);
        const all = chunks.join("");
        const s = t.snapshot();
        expect(s.text.length).toBeLessThanOrEqual(cap);
        expect(all.endsWith(s.text)).toBe(true);
        expect(s.dropped + s.text.length).toBe(all.length);
        // No lone low surrogate at the start.
        if (s.text.length > 0) expect(/^[\udc00-\udfff]/.test(s.text)).toBe(false);
        // Nothing is dropped while the output fits.
        if (all.length <= cap) expect(s.dropped).toBe(0);
      }),
      { numRuns: 300 },
    );
  });

  it("reads the same whether it is asked once or after every append", () => {
    fc.assert(
      fc.property(fc.array(chunk, { maxLength: 40 }), (chunks) => {
        const a = new OutputTail(20);
        const b = new OutputTail(20);
        for (const c of chunks) {
          a.append(c);
          b.append(c);
          b.snapshot();
        }
        const sa = a.snapshot();
        const sb = b.snapshot();
        expect(sa.dropped + sa.text.length).toBe(sb.dropped + sb.text.length);
        expect(sa.text.endsWith(sb.text.slice(-10))).toBe(true);
      }),
      { numRuns: 200 },
    );
  });

  it("handles a flood of 735,000 characters quickly and keeps the last cap characters", () => {
    const t = new OutputTail();
    const started = Date.now();
    for (let i = 0; i < 105_000; i++) t.append("line " + String(i % 10) + "\n");
    const s = t.snapshot();
    expect(s.text.length).toBeLessThanOrEqual(OUTPUT_CAP_CHARS);
    expect(s.dropped + s.text.length).toBe(105_000 * 7);
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("clear starts over; the note names both numbers and is empty with nothing dropped", () => {
    const t = new OutputTail(4);
    t.append("abcdefgh");
    t.snapshot();
    t.clear();
    expect(t.snapshot()).toEqual({ text: "", dropped: 0 });
    expect(cutNote(0, 4)).toBe("");
    expect(cutNote(1234567, 100000)).toBe("Output cut: the first 1,234,567 characters were dropped and the last 100,000 are shown.");
    expect(() => new OutputTail(1)).toThrow(RangeError);
  });
});
