/**
 * Generates fixture capture pages under tests/fixtures/captures/ and a small
 * sample index (manifest + shards) under tests/fixtures/index/ from FIXTURES in
 * tests/fixtures/index.ts.
 *
 * Run by hand after editing the fixture table:
 *   npx tsx tests/fixtures/generate.ts
 *
 * Output is committed (it is test data, not a secret or a build artifact).
 * No real Trinket lesson content is ever written here.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { wrapLessonInCapturePage } from "../../core/src/extract";
import { renderIndex } from "../../core/src/index-build";
import type { IndexEntry } from "../../core/src/types";
import { FIXTURES } from "./index";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const capturesDir = join(repoRoot, "tests", "fixtures", "captures");
// The sample index is test data. The shipped index in app/public/index/ is built by `npm run build:index`.
const indexDir = join(repoRoot, "tests", "fixtures", "index");

mkdirSync(capturesDir, { recursive: true });
mkdirSync(indexDir, { recursive: true });

const entries: IndexEntry[] = [];

for (const fixture of FIXTURES) {
  const fullPage = wrapLessonInCapturePage(fixture.lesson, {
    timestamp: fixture.timestamp,
    originalUrl: fixture.originalUrl,
  });

  let pageText: string;
  if (fixture.captureKind === "ok") {
    pageText = fullPage;
  } else if (fixture.captureKind === "truncated") {
    // Cut the page well before the lesson object's closing brace, inside the object.
    const markerIndex = fullPage.indexOf("trinketObject");
    const cutPoint = markerIndex + "trinketObject = {".length + 5;
    pageText = fullPage.slice(0, cutPoint);
  } else {
    // no-marker: a plausible archived page with no trinketObject anywhere.
    pageText =
      "<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\"></head><body>\n" +
      "<!-- capture has no lesson object: __fixture: true -->\n" +
      "<p>This page intentionally has no trinketObject marker.</p>\n" +
      "</body></html>\n";
  }

  writeFileSync(join(capturesDir, fixture.captureFile), pageText, "utf8");

  // All fixtures are recorded as "captured" in the index; the capture page
  // itself may still fail extraction (truncated / no-marker), which is the
  // scenario those two fixtures exist to exercise.
  entries.push({
    trinketId: fixture.id,
    type: fixture.type,
    newestCaptureTimestamp: fixture.timestamp,
    originalUrl: fixture.originalUrl,
    httpStatus: 200,
  });
}

const sorted = entries.slice().sort((x, y) => (x.trinketId < y.trinketId ? -1 : 1));
const totals: Record<string, number> = {};
for (const e of sorted) totals[e.type] = (totals[e.type] ?? 0) + 1;
const rendered = renderIndex(sorted, totals, [], "2026-01-01");
for (const [name, text] of rendered.files) writeFileSync(join(indexDir, name), text, "utf8");
const shardPrefixes = rendered.manifest.shardPrefixes;

console.log(`Wrote ${entries.length} fixture capture page(s) to ${capturesDir}`);
console.log(`Wrote ${shardPrefixes.length} shard(s) and manifest.json to ${indexDir}`);
