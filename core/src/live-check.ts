/**
 * Live check against the Wayback availability API (Req 25). Pure: this file builds the request
 * URL, reads the response and combines outcomes. The request itself is made by the app.
 *
 * The API is known to miss captures whose original URL had a query string, and an answer of
 * "nothing" is not proof that no capture exists. An `error` member in the answer (for example a
 * server-side timeout) means the API did not answer, not that nothing was found.
 */

import { CAPTURE_CUTOFF, decideRow } from "./index-build";
import type { EmbedReference, IndexEntry, LookupResult, TypeSegment } from "./types";

export const AVAILABILITY_ENDPOINT = "https://archive.org/wayback/available";
/** The single third-party origin the main page may contact (Req 25.7). */
export const LIVE_CHECK_ORIGIN = "https://archive.org";
export const LIVE_CHECK_MAX_REFERENCES = 100;
export const LIVE_CHECK_CONCURRENCY = 4;
export const LIVE_CHECK_TIMEOUT_MS = 10_000;

export type LiveCheckOutcome =
  | { kind: "found"; entry: IndexEntry }
  | { kind: "nothing found" }
  | { kind: "unavailable"; reason: string };


/**
 * Which closest-capture date the query asks for. `near cutoff` asks for the capture closest to
 * the shutdown date, which is normally the last good one. `earliest` is the second try when the
 * closest capture was taken after the shutdown (a notice page, no lesson).
 */
export type AvailabilityAim = "near cutoff" | "earliest";

export function buildAvailabilityUrl(originalUrl: string, aim: AvailabilityAim = "near cutoff"): string {
  const ts = aim === "near cutoff" ? "20260830235959" : "20140101000000";
  return `${AVAILABILITY_ENDPOINT}?url=${encodeURIComponent(originalUrl)}&timestamp=${ts}`;
}

/** The embed addresses to ask about for one reference. Empty when no check is made. */
export function liveCheckTargets(ref: EmbedReference): { type: TypeSegment; url: string }[] {
  const make = (type: TypeSegment): { type: TypeSegment; url: string } => ({
    type,
    url: `https://trinket.io/embed/${type}/${ref.trinketId}`,
  });
  if (ref.typeSegment === "unrecognized") return [];
  if (ref.typeSegment === "unspecified") return [make("python"), make("python3")];
  return [make(ref.typeSegment)];
}

export type AvailabilityReading =
  | { kind: "snapshot"; entry: IndexEntry }
  /** A snapshot exists but was taken at or after the cutoff: it is the shutdown notice, not a lesson. */
  | { kind: "post-cutoff" }
  | { kind: "none" }
  | { kind: "unavailable"; reason: string };

/** Read one availability answer for `type` and `trinketId`. Never throws. */
export function readAvailability(json: unknown, type: TypeSegment, trinketId: string): AvailabilityReading {
  try {
    if (typeof json !== "object" || json === null) return { kind: "unavailable", reason: "the answer was not a JSON object" };
    const o = json as Record<string, unknown>;
    if (o.error !== undefined && o.error !== null) return { kind: "unavailable", reason: "the archive reported an error" };
    const snaps = o.archived_snapshots;
    if (typeof snaps !== "object" || snaps === null) return { kind: "unavailable", reason: "the answer had no archived_snapshots" };
    const closest = (snaps as Record<string, unknown>).closest;
    if (closest === undefined) return { kind: "none" };
    if (typeof closest !== "object" || closest === null) return { kind: "unavailable", reason: "the snapshot entry was malformed" };
    const c = closest as Record<string, unknown>;
    if (c.available !== true) return { kind: "none" };
    if (String(c.status) !== "200") return { kind: "none" };
    const ts = c.timestamp;
    const url = c.url;
    if (typeof ts !== "string" || !/^\d{14}$/.test(ts) || typeof url !== "string") {
      return { kind: "unavailable", reason: "the snapshot entry was malformed" };
    }
    if (ts >= CAPTURE_CUTOFF) return { kind: "post-cutoff" };
    const m = /^https?:\/\/web\.archive\.org\/web\/(\d{14})[a-z_]*\/(.+)$/.exec(url);
    if (m === null || m[1] !== ts || m[2] === undefined) return { kind: "unavailable", reason: "the snapshot address was malformed" };
    // The archive may echo the address we sent over http; the index and the runner use https.
    const original = m[2].replace(/^http:\/\//, "https://");
    const d = decideRow({ original, timestamp: ts, statusCode: "200", mimeType: "text/html" });
    if (!d.ok || d.entry.trinketId !== trinketId || d.entry.type !== type) return { kind: "unavailable", reason: "the snapshot is not for this embed" };
    return { kind: "snapshot", entry: { ...d.entry, foundBy: "live check" } };
  } catch {
    return { kind: "unavailable", reason: "the answer could not be read" };
  }
}

/** Fetch of one availability URL; resolves with parsed JSON or rejects. Injected by the app. */
export type AvailabilityFetch = (url: string) => Promise<unknown>;

/**
 * Check one reference: for each target type ask for the capture nearest the shutdown date; if
 * that one is post-shutdown ask for the earliest capture. First usable snapshot wins. Any
 * unanswered question makes the result `unavailable` unless a snapshot was found.
 */
export async function liveCheckReference(ref: EmbedReference, get: AvailabilityFetch): Promise<LiveCheckOutcome> {
  const targets = liveCheckTargets(ref);
  if (targets.length === 0) return { kind: "unavailable", reason: "this type is not checked" };
  let unanswered: string | undefined;
  for (const t of targets) {
    for (const aim of ["near cutoff", "earliest"] as const) {
      let reading: AvailabilityReading;
      try {
        reading = readAvailability(await get(buildAvailabilityUrl(t.url, aim)), t.type, ref.trinketId);
      } catch {
        reading = { kind: "unavailable", reason: "the request failed or timed out" };
      }
      if (reading.kind === "snapshot") return { kind: "found", entry: reading.entry };
      if (reading.kind === "unavailable") {
        unanswered = reading.reason;
        break;
      }
      if (reading.kind === "none") break;
      // post-cutoff: ask again for the earliest capture
    }
  }
  return unanswered === undefined ? { kind: "nothing found" } : { kind: "unavailable", reason: unanswered };
}

/** Which results get a live check: the ID is not in a loaded shard. Pure. */
export function needsLiveCheck(result: LookupResult): boolean {
  if (result.status !== "not captured") return false;
  if (result.capturedType !== undefined) return false; // the index holds the ID under another type
  return liveCheckTargets(result.reference).length > 0;
}

/** Combine an index result with its live outcome. Result keeps exactly one status. */
export function applyLiveOutcome(result: LookupResult, outcome: LiveCheckOutcome): LookupResult {
  switch (outcome.kind) {
    case "found":
      return { reference: result.reference, status: "recoverable", entry: outcome.entry, basis: "live check found" };
    case "nothing found":
      return { ...result, status: "not captured", basis: "live check nothing" };
    case "unavailable":
      return { reference: result.reference, status: "lookup unavailable", basis: "live check unavailable", liveCheckReason: outcome.reason };
  }
}
