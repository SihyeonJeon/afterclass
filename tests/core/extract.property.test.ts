import { describe, it } from "vitest";
import fc from "fast-check";
import { extractLesson, wrapLessonInCapturePage } from "../../core/src/extract";
import type { Lesson } from "../../core/src/types";

// Strings that stress escaping: entities, quotes, backslashes, Unicode escapes, non-ASCII.
const tricky = fc.constantFrom(
  "&amp;", "&quot;", "&lt;", "&gt;", "&#39;", "&#x41;", "&amp;quot;", "&", ";",
  '"', "'", "\\", "\\n", "\\u0041", "\\\\", "{", "}", "</script>", "é", "日本", "😀", "\n", "\t",
);
const text = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.array(fc.oneof(tricky, fc.string({ maxLength: 6 })), { maxLength: 12 }).map((a) => a.join("")),
);

const lessonArb: fc.Arbitrary<Lesson> = fc
  .record(
    {
      files: fc.array(fc.record({ name: text, content: text }), { maxLength: 4 }),
      name: text,
      language: text,
      lastUpdated: text,
    },
    { requiredKeys: ["files", "name", "language"] },
  )
  .map((l) => l as Lesson);

const prov = { timestamp: "20240101000000", originalUrl: "https://trinket.io/embed/python/007ce36640" };

describe("extract properties", () => {
  it("Property 9: Extractor never throws", () => {
    // Feature: embed-resurrection, Property 9: Extractor never throws
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ maxLength: 200 }),
          fc.string({ maxLength: 200 }).map((s) => `trinketObject = ${s}`),
          fc.array(fc.constantFrom("trinketObject", "{", "}", '"', "\\", "&quot;", "&#x;", "&#99999999;", ":", "="), { maxLength: 30 }).map((a) => a.join("")),
          lessonArb.chain((l) => {
            const page = wrapLessonInCapturePage(l, prov);
            return fc.nat(page.length).map((n) => page.slice(0, n));
          }),
        ),
        (s) => {
          const r = extractLesson(s);
          return r.ok === true ? Array.isArray(r.lesson.files) : typeof r.error.kind === "string";
        },
      ),
      { numRuns: 100 },
    );
  });

  it("Property 10: Extraction round trip", () => {
    // Feature: embed-resurrection, Property 10: Extraction round trip
    fc.assert(
      fc.property(lessonArb, (lesson) => {
        const r = extractLesson(wrapLessonInCapturePage(lesson, prov));
        if (!r.ok) throw new Error(`${r.error.kind}: ${r.error.message}`);
        if (JSON.stringify(r.lesson) !== JSON.stringify(lesson)) {
          throw new Error(`mismatch: ${JSON.stringify(r.lesson)} vs ${JSON.stringify(lesson)}`);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("Property 11: Truncation always produces an error, never a false success", () => {
    // Feature: embed-resurrection, Property 11: Truncation always produces an error, never a false success
    fc.assert(
      fc.property(lessonArb, fc.nat(), (lesson, seed) => {
        const page = wrapLessonInCapturePage(lesson, prov);
        const end = page.indexOf("};</script>"); // index of the object's closing brace
        const cut = seed % (end + 1); // 0..end, strictly before the closing brace's end
        const r = extractLesson(page.slice(0, cut));
        if (r.ok) throw new Error(`false success at cut ${cut}`);
      }),
      { numRuns: 100 },
    );
  });

  it("Property 12: Missing marker and malformed JSON are classified correctly", () => {
    // Feature: embed-resurrection, Property 12: Missing marker and malformed JSON are classified correctly
    fc.assert(
      fc.property(fc.string({ maxLength: 200 }).filter((s) => !s.includes("trinketObject")), (s) => {
        const r = extractLesson(s);
        return !r.ok && r.error.kind === "no-lesson-object";
      }),
      { numRuns: 100 },
    );

    // Marker followed by a balanced brace pair whose body is not JSON (unquoted key start).
    const body = fc.string({ maxLength: 30 }).map((s) => s.replace(/[{}"&\\]/g, ""));
    fc.assert(
      fc.property(fc.string({ maxLength: 20 }).filter((s) => !s.includes("trinketObject")), body, (pre, b) => {
        const r = extractLesson(`${pre}trinketObject = {x${b}};`);
        return !r.ok && r.error.kind === "malformed-json";
      }),
      { numRuns: 100 },
    );

    // Marker followed by non-JSON text with no object at all.
    fc.assert(
      fc.property(fc.string({ maxLength: 30 }).map((s) => s.replace(/[{&]/g, "")), (b) => {
        const r = extractLesson(`trinketObject = x${b}`);
        return !r.ok && r.error.kind === "malformed-json";
      }),
      { numRuns: 100 },
    );
  });
});
