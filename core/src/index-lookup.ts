/**
 * Index lookup: resolves embed references against the sharded capture index.
 * Pure given an IndexSource. No DOM, no network.
 */

import { isTrinketId } from "./ids";
import { RECOGNIZED_TYPE_SEGMENTS } from "./limits";
import type {
  EmbedReference,
  IndexEntry,
  LookupResult,
  TypeSegment,
} from "./types";

export interface IndexManifest {
  shardPrefixes: string[];
  entryCount: number;
  buildDate: string;
  /** False when the crawl did not finish; `missing` then names what is absent. Absent in old manifests. */
  complete?: boolean;
  /** Types or pages the crawl did not get, for example `python: page 3`. */
  missing?: string[];
  /** Entries written per type. */
  totalsByType?: Record<string, number>;
  /** Captures at or after this timestamp were never eligible. */
  captureCutoff?: string;
}

export type ShardLoadResult =
  | { ok: true; entries: IndexEntry[] }
  | { ok: false };

export interface IndexSource {
  loadManifest(): Promise<{ ok: true; manifest: IndexManifest } | { ok: false }>;
  loadShard(prefix: string): Promise<ShardLoadResult>;
}

/** Number of leading hex characters of the ID that key a shard. */
export const SHARD_PREFIX_LENGTH = 2;

export function shardPrefixOf(trinketId: string): string {
  return trinketId.slice(0, SHARD_PREFIX_LENGTH);
}

const TIMESTAMP_RE = /^\d{14}$/;

function isTypeSegment(value: unknown): value is TypeSegment {
  return (
    typeof value === "string" &&
    (RECOGNIZED_TYPE_SEGMENTS as readonly string[]).includes(value)
  );
}

/**
 * Decodes one shard tuple `[id, type, timestamp, originalUrl, httpStatus]` into an
 * IndexEntry. Returns null for anything malformed. Shared with the index builder.
 */
export function decodeShardTuple(tuple: unknown): IndexEntry | null {
  if (!Array.isArray(tuple) || tuple.length !== 5) return null;
  const [id, type, timestamp, originalUrl, httpStatus] = tuple as unknown[];
  if (typeof httpStatus !== "number" || !Number.isInteger(httpStatus) || httpStatus < 100 || httpStatus > 599) return null;
  if (typeof id !== "string" || !isTrinketId(id)) return null;
  if (!isTypeSegment(type)) return null;
  if (typeof timestamp !== "string" || !TIMESTAMP_RE.test(timestamp)) return null;
  if (typeof originalUrl !== "string" || originalUrl.length === 0) return null;
  return {
    trinketId: id,
    type,
    newestCaptureTimestamp: timestamp,
    originalUrl,
    httpStatus,
  };
}

/** Encodes an IndexEntry as a shard tuple (inverse of decodeShardTuple). */
export function encodeShardTuple(
  entry: IndexEntry,
): [string, TypeSegment, string, string, number] {
  return [entry.trinketId, entry.type, entry.newestCaptureTimestamp, entry.originalUrl, entry.httpStatus];
}

/** Decodes a parsed shard JSON value. Returns null if it is not an array of valid tuples. */
export function decodeShard(json: unknown): IndexEntry[] | null {
  if (!Array.isArray(json)) return null;
  const out: IndexEntry[] = [];
  for (const tuple of json) {
    const entry = decodeShardTuple(tuple);
    if (entry === null) return null;
    out.push(entry);
  }
  return out;
}

function unavailable(reference: EmbedReference): LookupResult {
  return { reference, status: "lookup unavailable" };
}

function resolveOne(
  reference: EmbedReference,
  entries: Map<string, IndexEntry>,
): LookupResult {
  const entry = entries.get(reference.trinketId);
  if (entry === undefined) return { reference, status: "not captured" };
  if (
    reference.typeSegment === "unspecified" ||
    reference.typeSegment === entry.type
  ) {
    return { reference, status: "recoverable", entry };
  }
  // Type conflict (including unrecognized types): not captured for that type,
  // but expose the type that is captured.
  return { reference, status: "not captured", capturedType: entry.type };
}

async function safeManifest(source: IndexSource): Promise<IndexManifest | null> {
  try {
    const r = await source.loadManifest();
    return r.ok ? r.manifest : null;
  } catch {
    return null;
  }
}

async function safeShard(
  source: IndexSource,
  prefix: string,
): Promise<Map<string, IndexEntry> | null> {
  try {
    const r = await source.loadShard(prefix);
    if (!r.ok) return null;
    const map = new Map<string, IndexEntry>();
    for (const e of r.entries) map.set(e.trinketId, e);
    return map;
  } catch {
    return null;
  }
}

/**
 * Resolves each reference to exactly one status, returned in input order.
 * Loads the manifest once and only the distinct shards needed.
 */
export async function resolveReferences(
  refs: EmbedReference[],
  source: IndexSource,
): Promise<LookupResult[]> {
  if (refs.length === 0) return [];

  const manifest = await safeManifest(source);
  if (manifest === null) return refs.map(unavailable);

  const known = new Set(manifest.shardPrefixes);
  const needed = new Set<string>();
  for (const ref of refs) {
    const prefix = shardPrefixOf(ref.trinketId);
    if (known.has(prefix)) needed.add(prefix);
  }

  const shards = new Map<string, Map<string, IndexEntry> | null>();
  await Promise.all(
    [...needed].map(async (prefix) => {
      shards.set(prefix, await safeShard(source, prefix));
    }),
  );

  return refs.map((ref) => {
    const prefix = shardPrefixOf(ref.trinketId);
    // A prefix absent from the manifest has no shard: nothing was captured under it.
    if (!known.has(prefix)) return { reference: ref, status: "not captured" as const };
    const shard = shards.get(prefix);
    if (shard === null || shard === undefined) return unavailable(ref);
    return resolveOne(ref, shard);
  });
}
