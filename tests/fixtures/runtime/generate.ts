/**
 * Writes tests/fixtures/runtime/captures/<name>.html for every Fidelity_Fixture.
 *   npx tsx tests/fixtures/runtime/generate.ts
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wrapLessonInCapturePage } from "../../../core/src/extract";
import { LESSON_DEFECT_FIXTURES, RUNTIME_FIXTURES } from "./index";

const dir = join(dirname(fileURLToPath(import.meta.url)), "captures");
mkdirSync(dir, { recursive: true });
for (const fx of [...RUNTIME_FIXTURES, ...LESSON_DEFECT_FIXTURES]) {
  const page = wrapLessonInCapturePage(fx.lesson, { timestamp: fx.timestamp, originalUrl: fx.originalUrl });
  writeFileSync(join(dir, `${fx.name}.html`), page, "utf8");
}
console.log(`Wrote ${RUNTIME_FIXTURES.length} runtime fixture capture page(s) to ${dir}`);
