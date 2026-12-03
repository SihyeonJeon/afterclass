import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLesson } from "../../core/src/extract";
import { FIXTURES } from "../fixtures/index";

/** Requirements 4.4, 4.7, 4.9, 4.10 */
const CAPTURES_DIR = join(__dirname, "..", "fixtures", "captures");

describe("extractLesson on fixture captures", () => {
  for (const fixture of FIXTURES) {
    it(`${fixture.name}: ${fixture.expectedExtraction}`, () => {
      const text = readFileSync(join(CAPTURES_DIR, fixture.captureFile), "utf8");
      const result = extractLesson(text);
      if (fixture.expectedExtraction === "ok") {
        // The page names its embed: shortCode is the ID and the made-up 24-character id is derived from it.
        expect(result).toEqual({
          ok: true,
          lesson: { ...fixture.lesson, shortCode: fixture.id, objectId: (fixture.id.repeat(3) + "000000").slice(0, 24) },
        });
      } else {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.error.kind).toBe(fixture.expectedExtraction);
      }
    });
  }

  it("covers both failure kinds and at least one success", () => {
    const kinds = new Set(FIXTURES.map((f) => f.expectedExtraction));
    expect(kinds).toEqual(new Set(["ok", "truncated-input", "no-lesson-object"]));
  });
});
