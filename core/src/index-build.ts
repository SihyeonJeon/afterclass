/**
 * Pure logic of the index builder: CDX rows to index entries, shards and a manifest.
 * No DOM, no network, no file access. `scripts/build-index.ts` does the I/O.
 */

import { RECOGNIZED_TYPE_SEGMENTS } from "./limits";
import { encodeShardTuple, shardPrefixOf, type IndexManifest } from "./index-lookup";
import type { IndexEntry, TypeSegment } from "./types";
import { build as buildWaybackUrl } from "./wayback-url";

/**
 * Captures at or after this timestamp are never eligible. Trinket shut down on 31 August 2026;
 * from September 2026 the live site answers HTTP 200 with a shutdown notice that has no lesson
 * object. The cutoff is the start of 31 August, one day earlier than the first notice seen, so
 * a capture on the shutdown day itself is also left out.
 */
export const CAPTURE_CUTOFF = "20260831000000";
/** The CDX `to` parameter that matches the cutoff. */
export const CDX_TO = "20260830235959";

export interface CdxRow {
  original: string;
  timestamp: string;
  statusCode: string;
  mimeType: string;
}

export type SkipReason =
  | "malformed row"
  | "timestamp not 14 digits"
  | "status not 200"
  | "media type not text/html"
  | "after capture cutoff"
  | "not an https://trinket.io/embed/ URL"
  | "no ID in the path"
  | "ID is not 10 or 12 hex characters"
  | "path continues after the ID"
  | "type not recognized"
  | "capture URL not valid";

export type SkipCounts = Partial<Record<SkipReason, number>>;

/** `original timestamp statuscode mimetype`, space separated, as the CDX server writes it. */
export function parseCdxLine(line: string): CdxRow | null {
  const parts = line.trim().split(/\s+/);
  if (parts.length !== 4) return null;
  const [original, timestamp, statusCode, mimeType] = parts as [string, string, string, string];
  return { original, timestamp, statusCode, mimeType };
}

const EMBED_PREFIX = "https://trinket.io/embed/";
const TYPE_RE = /^[A-Za-z0-9-]+$/;
const ID_RE = /^(?:[0-9a-f]{10}|[0-9a-f]{12})$/;

export type RowDecision = { ok: true; entry: IndexEntry } | { ok: false; reason: SkipReason };

/**
 * Decide whether one row may become an entry. The type comes from the address itself, not from
 * the query that returned the row: the CDX prefix `embed/python/` also returned `python3`
 * addresses, and an address is a valid location wherever it was found.
 */
export function decideRow(row: CdxRow | null): RowDecision {
  if (row === null) return { ok: false, reason: "malformed row" };
  if (!/^\d{14}$/.test(row.timestamp)) return { ok: false, reason: "timestamp not 14 digits" };
  if (row.statusCode !== "200") return { ok: false, reason: "status not 200" };
  if (row.mimeType.toLowerCase() !== "text/html") return { ok: false, reason: "media type not text/html" };
  if (row.timestamp >= CAPTURE_CUTOFF) return { ok: false, reason: "after capture cutoff" };
  if (!row.original.startsWith(EMBED_PREFIX)) return { ok: false, reason: "not an https://trinket.io/embed/ URL" };
  const tail = row.original.slice(EMBED_PREFIX.length);
  const path = tail.split(/[?#]/, 1)[0] ?? "";
  const parts = path.split("/");
  const type = parts[0] ?? "";
  if (!TYPE_RE.test(type) || parts.length < 2 || parts[1] === "") return { ok: false, reason: "no ID in the path" };
  if (!(RECOGNIZED_TYPE_SEGMENTS as readonly string[]).includes(type)) return { ok: false, reason: "type not recognized" };
  const id = parts[1] ?? "";
  if (!ID_RE.test(id)) return { ok: false, reason: "ID is not 10 or 12 hex characters" };
  if (parts.length > 2) return { ok: false, reason: "path continues after the ID" };
  try {
    buildWaybackUrl(row.timestamp, row.original);
  } catch {
    return { ok: false, reason: "capture URL not valid" };
  }
  return {
    ok: true,
    entry: { trinketId: id, type: type as TypeSegment, newestCaptureTimestamp: row.timestamp, originalUrl: row.original, httpStatus: 200 },
  };
}

/** True when `a` is a better capture than `b`: later timestamp, then the smaller URL text. */
function better(a: IndexEntry, b: IndexEntry): boolean {
  if (a.newestCaptureTimestamp !== b.newestCaptureTimestamp) return a.newestCaptureTimestamp > b.newestCaptureTimestamp;
  if (a.originalUrl !== b.originalUrl) return a.originalUrl < b.originalUrl;
  return a.type < b.type;
}

export interface BuiltRows {
  /** The best entry per Trinket_ID, sorted by ID. */
  entries: IndexEntry[];
  rowsSeen: number;
  skipped: SkipCounts;
  /** Entries per type, after choosing the best capture per ID. */
  totalsByType: Record<string, number>;
}

/**
 * Parse rows per queried type and keep, per Trinket_ID, the eligible capture with the greatest
 * timestamp. The result does not depend on the order of rows or of types.
 */
export function buildEntries(rowsByType: ReadonlyMap<TypeSegment, readonly string[]>): BuiltRows {
  const best = new Map<string, IndexEntry>();
  const skipped: SkipCounts = {};
  let rowsSeen = 0;
  for (const [, lines] of rowsByType) {
    for (const line of lines) {
      if (line.trim() === "") continue;
      rowsSeen += 1;
      const d = decideRow(parseCdxLine(line));
      if (!d.ok) {
        skipped[d.reason] = (skipped[d.reason] ?? 0) + 1;
        continue;
      }
      const cur = best.get(d.entry.trinketId);
      if (cur === undefined || better(d.entry, cur)) best.set(d.entry.trinketId, d.entry);
    }
  }
  const entries = [...best.values()].sort((a, b) => (a.trinketId < b.trinketId ? -1 : a.trinketId > b.trinketId ? 1 : 0));
  const totalsByType: Record<string, number> = {};
  for (const t of RECOGNIZED_TYPE_SEGMENTS) totalsByType[t] = 0;
  for (const e of entries) totalsByType[e.type] = (totalsByType[e.type] ?? 0) + 1;
  return { entries, rowsSeen, skipped, totalsByType };
}

export interface IndexFiles {
  /** File name (relative to the index directory) to file text. */
  files: Map<string, string>;
  manifest: IndexManifest;
}

/** Shard and manifest text. Byte-identical for identical input. */
export function renderIndex(
  entries: readonly IndexEntry[],
  totalsByType: Record<string, number>,
  missing: readonly string[],
  buildDate: string,
): IndexFiles {
  const byPrefix = new Map<string, IndexEntry[]>();
  for (const e of entries) {
    const p = shardPrefixOf(e.trinketId);
    const list = byPrefix.get(p);
    if (list === undefined) byPrefix.set(p, [e]);
    else list.push(e);
  }
  const prefixes = [...byPrefix.keys()].sort();
  const files = new Map<string, string>();
  for (const p of prefixes) {
    const list = (byPrefix.get(p) ?? []).slice().sort((a, b) => (a.trinketId < b.trinketId ? -1 : 1));
    files.set(`${p}.json`, `[\n${list.map((e) => JSON.stringify(encodeShardTuple(e))).join(",\n")}\n]\n`);
  }
  const sortedMissing = [...missing].sort();
  const manifest: IndexManifest = {
    shardPrefixes: prefixes,
    entryCount: entries.length,
    buildDate,
    complete: sortedMissing.length === 0,
    missing: sortedMissing,
    totalsByType,
    captureCutoff: CAPTURE_CUTOFF,
  };
  files.set("manifest.json", `${JSON.stringify(manifest, null, 2)}\n`);
  return { files, manifest };
}
