import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { buildBatchReport, type BatchRow } from "../../core/src/batch";
import { extractLesson, wrapLessonInCapturePage } from "../../core/src/extract";
import type { ExtractionResult, Lesson, ReferenceStatus } from "../../core/src/types";

const statusArb: fc.Arbitrary<ReferenceStatus> = fc.constantFrom(
  "recoverable" as const,
  "not captured" as const,
  "lookup unavailable" as const,
);

const lessonArb: fc.Arbitrary<Lesson> = fc.record({
  files: fc.array(fc.record({ name: fc.string({ minLength: 1, maxLength: 8 }), content: fc.string({ maxLength: 40 }) }), {
    minLength: 1,
    maxLength: 3,
  }),
  name: fc.string({ maxLength: 12 }),
  language: fc.constantFrom("python", "python3"),
  assetNames: fc.constant([] as string[]),
  assetReferences: fc.constant([] as { name: string; url: string }[]),
});

const errorKindArb = fc.constantFrom(
  "no-lesson-object" as const,
  "malformed-json" as const,
  "invalid-shape" as const,
  "truncated-input" as const,
);

const extractionResultArb: fc.Arbitrary<ExtractionResult> = fc.oneof(
  lessonArb.map((lesson) => ({ ok: true as const, lesson })),
  fc.record({ kind: errorKindArb, message: fc.string({ maxLength: 20 }) }).map((error) => ({ ok: false as const, error })),
  fc
    .record({ field: fc.string({ maxLength: 8 }), message: fc.string({ maxLength: 20 }) })
    .map(({ field, message }) => ({ ok: false as const, error: { kind: "invalid-shape" as const, field, message } })),
);

const rowArb: fc.Arbitrary<BatchRow> = fc.record(
  {
    typeSegment: fc.constantFrom("python" as const, "python3" as const, "html" as const, "unspecified" as const),
    trinketId: fc.stringMatching(/^[0-9a-f]{10}$/),
    occurrenceCount: fc.integer({ min: 1, max: 5 }),
    status: statusArb,
    extraction: fc.oneof(fc.constant("not-attempted" as const), fc.constant("awaiting-capture" as const), extractionResultArb),
    replacementUrl: fc.webUrl(),
  },
  { requiredKeys: ["typeSegment", "trinketId", "occurrenceCount", "status", "extraction"] },
);

describe("batch properties", () => {
  // Feature: embed-resurrection, Property 17: Batch status counts are consistent
  // **Validates: Requirements 9.2, 9.8, 9.9**
  it("Property 17: Batch status counts are consistent", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 30 }), (rows) => {
        const report = buildBatchReport(rows);
        const count = (s: ReferenceStatus) => report.rows.filter((r) => r.status === s).length;
        const sum = count("recoverable") + count("not captured") + count("lookup unavailable");
        return (
          sum === rows.length &&
          report.totalCount === rows.length &&
          report.readCount <= count("recoverable") &&
          report.readCount === Object.values(report.classCounts).reduce((a, b) => a + b, 0) &&
          report.summaryText ===
            `${report.readCount} of ${report.totalCount} read from a capture (${report.classCounts["runs here"]} runs here, ${report.classCounts["runs with notes"]} runs with notes, ${report.classCounts["cannot run here"]} cannot run here)`
        );
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 18: Batch report round trip
  // **Validates: Requirements 9.10**
  it("Property 18: Batch report round trip", () => {
    fc.assert(
      fc.property(fc.array(rowArb, { maxLength: 30 }), (rows) => {
        const report = buildBatchReport(rows);
        const back = JSON.parse(JSON.stringify(report));
        expect(back).toStrictEqual(report);
        return true;
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 19: One failing capture does not block the rest of a batch
  // **Validates: Requirements 9.6**
  it("Property 19: One failing capture does not block the rest of a batch", () => {
    const badTextArb = fc.oneof(
      fc.string({ maxLength: 60 }).filter((s) => !s.includes("trinketObject")),
      fc.constant("var trinketObject = {&quot;files&quot;: [{"),
      fc.constant("var trinketObject = {not json};"),
    );
    fc.assert(
      fc.property(
        fc.array(lessonArb, { minLength: 1, maxLength: 8 }),
        badTextArb,
        fc.nat(),
        (lessons, badText, pos) => {
          const prov = { timestamp: "20240101000000", originalUrl: "https://trinket.io/embed/python/007ce36640" };
          const texts = lessons.map((l) => wrapLessonInCapturePage(l, prov));
          const failIndex = pos % (lessons.length + 1);
          texts.splice(failIndex, 0, badText);

          const rows: BatchRow[] = texts.map((t, i) => ({
            typeSegment: "python",
            trinketId: i.toString(16).padStart(10, "0"),
            occurrenceCount: 1,
            status: "recoverable",
            extraction: extractLesson(t),
          }));
          const report = buildBatchReport(rows);

          if (report.rows.length !== texts.length) return false;
          const failed = report.rows[failIndex]!.extraction;
          if (typeof failed !== "object" || failed.ok) return false;
          let li = 0;
          for (let i = 0; i < texts.length; i++) {
            if (i === failIndex) continue;
            const ex = report.rows[i]!.extraction;
            const expected = lessons[li++]!;
            if (typeof ex !== "object" || !ex.ok || ex.fileCount !== expected.files.length) return false;
          }
          return report.readCount === lessons.length && report.totalCount === texts.length;
        },
      ),
      { numRuns: 100 },
    );
  });
});
