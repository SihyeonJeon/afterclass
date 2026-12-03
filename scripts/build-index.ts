/**
 * Builds the capture index from the Wayback CDX API: `npm run build:index`.
 *
 * Locations only: Trinket ID, type, capture timestamp, exact original URL, HTTP status.
 * Pages are fetched one at a time through the polite client, cached under scripts/.cache/,
 * so a re-run resumes without repeating a request. After the time budget the script writes
 * what it has and records what is missing in the manifest.
 *
 *   npm run build:index -- [--budget-minutes 25] [--types python,html] [--date YYYY-MM-DD] [--out <dir>]
 */

import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { buildEntries, renderIndex, CDX_TO } from "../core/src/index-build";
import { RECOGNIZED_TYPE_SEGMENTS } from "../core/src/limits";
import type { TypeSegment } from "../core/src/types";
import { buildUserAgent, CACHE_DIR, loadConfig, REPO_ROOT } from "./config";
import { createIaClient, IaRequestError } from "./ia-client";

const CDX = "https://web.archive.org/cdx/search/cdx";

/**
 * One query per type. `collapse=urlkey` keeps the first row per URL key in the order the server
 * walks them: with `sort=reverse` that is the newest capture below `to`, without it the oldest.
 * `to` keeps the post-shutdown notice captures out before they can hide an earlier capture.
 */
export function cdxUrl(type: string, page: number | "count"): string {
  const base =
    `${CDX}?url=trinket.io/embed/${type}/&matchType=prefix&filter=statuscode:200&filter=mimetype:text/html` +
    `&to=${CDX_TO}&collapse=urlkey`;
  if (page === "count") return `${base}&showNumPages=true`;
  return `${base}&sort=reverse&fl=original,timestamp,statuscode,mimetype&page=${page}`;
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const config = loadConfig();
  const budgetMs = Number(arg("budget-minutes") ?? "25") * 60_000;
  const outDir = resolve(arg("out") ?? join(REPO_ROOT, "app", "public", "index"));
  const date = arg("date") ?? new Date().toISOString().slice(0, 10);
  const wanted = (arg("types")?.split(",") ?? [...RECOGNIZED_TYPE_SEGMENTS]) as TypeSegment[];
  const started = Date.now();
  const expired = (): boolean => Date.now() - started > budgetMs;
  const log = (m: string): void => console.log(`[${Math.round((Date.now() - started) / 1000)}s] ${m}`);

  const client = createIaClient({
    userAgent: buildUserAgent(config.contactUrl),
    maxInFlight: 1,
    cacheDir: CACHE_DIR,
    isExpired: expired,
    onRetry: (i) => log(`retry ${i.attempt} after ${i.status}, waiting ${Math.round(i.delayMs / 1000)}s`),
  });
  log(`User-Agent: ${buildUserAgent(config.contactUrl)}`);

  const rowsByType = new Map<TypeSegment, string[]>();
  const missing: string[] = [];
  const pageRows: Record<string, number[]> = {};

  for (const type of wanted) {
    rowsByType.set(type, []);
    pageRows[type] = [];
    let pages: number;
    try {
      const r = await client.getText(cdxUrl(type, "count"));
      pages = Number.parseInt(r.text.trim(), 10);
      if (!Number.isInteger(pages) || pages < 0) throw new Error(`unexpected page count: ${r.text.slice(0, 40)}`);
      log(`${type}: ${pages} page${pages === 1 ? "" : "s"}${r.fromCache ? " (cached)" : ""}`);
    } catch (e) {
      missing.push(`${type}: page count unavailable (${e instanceof IaRequestError ? `last status ${e.lastStatus}` : String(e)})`);
      log(`${type}: no page count, skipped`);
      continue;
    }
    for (let page = 0; page < pages; page++) {
      try {
        const r = await client.getText(cdxUrl(type, page));
        const lines = r.text.split("\n").filter((l) => l.trim() !== "");
        rowsByType.get(type)?.push(...lines);
        pageRows[type]?.push(lines.length);
        log(`${type} page ${page}: ${lines.length} rows${r.fromCache ? " (cached)" : ""}`);
      } catch (e) {
        const why = e instanceof IaRequestError ? `last status ${e.lastStatus}` : String(e);
        missing.push(`${type}: page ${page} (${expired() ? "time budget used" : why})`);
        log(`${type} page ${page}: FAILED (${why})`);
      }
    }
  }

  const built = buildEntries(rowsByType);
  const files = renderIndex(built.entries, built.totalsByType, missing, date);
  mkdirSync(outDir, { recursive: true });
  for (const f of readdirSync(outDir)) if (f.endsWith(".json")) rmSync(join(outDir, f));
  for (const [name, text] of files.files) writeFileSync(join(outDir, name), text, "utf8");

  const stats = {
    buildDate: date,
    complete: missing.length === 0,
    missing,
    pageRows,
    rowsSeen: built.rowsSeen,
    skipped: built.skipped,
    entries: built.entries.length,
    totalsByType: built.totalsByType,
    shards: files.manifest.shardPrefixes.length,
    requestsSent: client.requestsSent,
  };
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(join(CACHE_DIR, "last-build.json"), `${JSON.stringify(stats, null, 2)}\n`, "utf8");
  log(`wrote ${built.entries.length} entries in ${files.manifest.shardPrefixes.length} shards to ${outDir}`);
  log(`complete: ${stats.complete}${missing.length > 0 ? `; missing: ${missing.join("; ")}` : ""}`);
  log(`rows seen ${built.rowsSeen}; skipped ${JSON.stringify(built.skipped)}`);
  log(`entries per type ${JSON.stringify(built.totalsByType)}`);
}

// Run only when started as a script, not when a test imports `cdxUrl`.
if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
