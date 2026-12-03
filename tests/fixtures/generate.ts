/**
 * Generates fixture capture pages under tests/fixtures/captures/ and a small
 * sample index (manifest + shards) under app/public/index/ from FIXTURES in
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
import { shardPrefixOf, encodeShardTuple, type IndexManifest } from "../../core/src/index-lookup";
import type { IndexEntry } from "../../core/src/types";
import { FIXTURES } from "./index";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, "..", "..");
const capturesDir = join(repoRoot, "tests", "fixtures", "captures");
const indexDir = join(repoRoot, "app", "public", "index");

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
  });
}

const shardMap = new Map<string, IndexEntry[]>();
for (const entry of entries) {
  const prefix = shardPrefixOf(entry.trinketId);
  const list = shardMap.get(prefix) ?? [];
  list.push(entry);
  shardMap.set(prefix, list);
}

const shardPrefixes = [...shardMap.keys()].sort();
for (const prefix of shardPrefixes) {
  const tuples = shardMap
    .get(prefix)!
    .slice()
    .sort((a, b) => a.trinketId.localeCompare(b.trinketId))
    .map(encodeShardTuple);
  writeFileSync(join(indexDir, `${prefix}.json`), JSON.stringify(tuples), "utf8");
}

const manifest: IndexManifest = {
  shardPrefixes,
  entryCount: entries.length,
  buildDate: "2026-01-01",
};
writeFileSync(join(indexDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", "utf8");

console.log(`Wrote ${entries.length} fixture capture page(s) to ${capturesDir}`);
console.log(`Wrote ${shardPrefixes.length} shard(s) and manifest.json to ${indexDir}`);
