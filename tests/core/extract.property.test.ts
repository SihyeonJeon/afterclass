import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  extractLesson,
  wrapLessonInCapturePage,
  decodeFilesVariant,
  FIXTURE_PAGE_TRAILER,
  type WrapOptions,
} from "../../core/src/extract";
import type { Lesson } from "../../core/src/types";

// Strings that stress escaping: entities, quotes, backslashes, Unicode escapes, braces,
// semicolons, script-closing text (raw and JSON-escaped), non-ASCII.
const tricky = fc.constantFrom(
  "&amp;", "&quot;", "&lt;", "&gt;", "&#39;", "&#x41;", "&amp;quot;", "&amp;lt;", "&", ";",
  '"', "'", "\\", "\\n", "\\u0041", "\\\\", "{", "}", "};", "</script>", "<\\/script>", "<", "\\u003c",
  "é", "日本", "😀", "\n", "\t", "trinketObject", "trinketObject = {", "draftObject = undefined;",
);
const text = fc.oneof(
  fc.string({ maxLength: 40 }),
  fc.array(fc.oneof(tricky, fc.string({ maxLength: 6 })), { maxLength: 12 }).map((a) => a.join("")),
);

const optionalUpdated = { requiredKeys: ["files" as const, "name" as const, "language" as const, "assetReferences" as const] };
// Zero to three assets, each with a name and a url (Req 19.1). Names and urls are arbitrary text.
const assetRefs = fc.array(fc.record({ name: text, url: text }), { maxLength: 3 });
const withAssets = <T extends object>(l: T & { assetReferences?: { name: string; url: string }[] }): T & { assetNames: string[]; assetReferences: { name: string; url: string }[] } => {
  const refs = l.assetReferences ?? [];
  return { ...l, assetNames: refs.map((r) => r.name), assetReferences: refs };
};

/** Variant A: the lesson's single source file as plain text. Never a string that variant B would claim. */
const plainLessonArb: fc.Arbitrary<Lesson> = fc
  .record(
    {
      content: text.filter((c) => decodeFilesVariant(c) === undefined),
      name: text,
      language: fc.constantFrom("python", "python3"),
      lastUpdated: text,
      assetReferences: assetRefs,
    },
    { requiredKeys: ["content", "name", "language", "assetReferences"] },
  )
  .map(({ content, ...rest }) => withAssets({ files: [{ name: "main.py", content }], ...rest }) as unknown as Lesson);

/** Variant B: one or more named files, any language string. */
const multiLessonArb: fc.Arbitrary<Lesson> = fc
  .record(
    {
      files: fc.array(fc.record({ name: text, content: text }), { minLength: 1, maxLength: 4 }),
      name: text,
      language: text,
      lastUpdated: text,
      assetReferences: assetRefs,
    },
    optionalUpdated,
  )
  .map((l) => withAssets(l) as unknown as Lesson);

interface Case {
  lesson: Lesson;
  options: WrapOptions;
}
const layoutArb = fc.record({
  assign: fc.constantFrom("=", " = ", "   =  ", "\t=\n  ", " =\n"),
  jsonEscapes: fc.constantFrom("none" as const, "slash" as const, "u003c" as const),
});
const caseArb: fc.Arbitrary<Case> = fc.oneof(
  fc.tuple(plainLessonArb, layoutArb).map(([lesson, l]) => ({ lesson, options: { ...l, variant: "plain" as const } })),
  fc.tuple(multiLessonArb, layoutArb).map(([lesson, l]) => ({ lesson, options: { ...l, variant: "files" as const } })),
);
const lessonArb: fc.Arbitrary<Lesson> = caseArb.map((c) => c.lesson);

const prov = { timestamp: "20240101000000", originalUrl: "https://trinket.io/embed/python/007ce36640?toggleCode=true" };

describe("extract properties", () => {
  it("Property 9: Extractor never throws", () => {
    // Feature: embed-resurrection, Property 9: Extractor never throws
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string({ maxLength: 200 }),
          fc.string({ maxLength: 200 }).map((s) => `trinketObject = ${s}`),
          fc.array(fc.constantFrom("trinketObject", "{", "}", '"', "\\", "&quot;", "&#x;", "&#99999999;", ":", "="), { maxLength: 30 }).map((a) => a.join("")),
          caseArb.chain((c) => {
            const page = wrapLessonInCapturePage(c.lesson, prov, c.options);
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

  it("Property 10: Extraction round trip, both code variants, observed layout", () => {
    // Feature: embed-resurrection, Property 10: Extraction round trip
    fc.assert(
      fc.property(caseArb, ({ lesson, options }) => {
        const r = extractLesson(wrapLessonInCapturePage(lesson, prov, options));
        if (!r.ok) throw new Error(`${r.error.kind}: ${r.error.message}`);
        // The page carries the identity of its embed ID (shortCode, and a made-up 24-character id).
        expect(r.lesson).toEqual({ ...lesson, shortCode: "007ce36640", objectId: "007ce36640007ce36640007c" });
      }),
      { numRuns: 300 },
    );
  });

  it("Property 20: plain-text code is never entity-decoded", () => {
    // Feature: embed-resurrection, Property 20: Plain-text code is returned untouched
    const entityish = fc
      .array(fc.constantFrom("&lt;", "&gt;", "&quot;", "&#39;", "&amp;", "&#x41;", "&amp;lt;", "&", "x", " ", "\n"), {
        minLength: 1,
        maxLength: 12,
      })
      .map((a) => a.join(""))
      .filter((c) => decodeFilesVariant(c) === undefined);
    fc.assert(
      fc.property(entityish, (content) => {
        const lesson: Lesson = { files: [{ name: "main.py", content }], name: "n", language: "python", assetNames: [], assetReferences: [] };
        const r = extractLesson(wrapLessonInCapturePage(lesson, prov, { variant: "plain" }));
        if (!r.ok) throw new Error(r.error.message);
        expect(r.lesson.files).toEqual(lesson.files);
      }),
      { numRuns: 200 },
    );
  });

  it("Property 11: Truncation always produces an error, never a false success", () => {
    // Feature: embed-resurrection, Property 11: Truncation always produces an error, never a false success
    fc.assert(
      fc.property(caseArb, fc.nat(), ({ lesson, options }, seed) => {
        const page = wrapLessonInCapturePage(lesson, prov, options);
        const end = page.indexOf(";" + FIXTURE_PAGE_TRAILER) - 1; // index of the object's closing brace
        const cut = seed % (end + 1); // 0..end: the closing brace is always cut off
        const r = extractLesson(page.slice(0, cut));
        if (r.ok) throw new Error(`false success at cut ${cut}`);
      }),
      { numRuns: 200 },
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
    const body = fc.string({ maxLength: 30 }).map((s) => s.replace(/[{}"\\]/g, ""));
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
