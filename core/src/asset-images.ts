/**
 * The rule for finding a usable archived image of an asset (Req 32.1). Pure.
 *
 * `https://web.archive.org/web/<timestamp>im_/<asset-url>` makes the archive redirect to its
 * capture of the asset nearest in time to the timestamp. The nearest capture can be an error
 * page (an HTTP 500 `text/html` capture from the lesson's day was measured), which the browser
 * blocks, and an `<img>` can only tell load from error. So the Runner tries a fixed list of
 * timestamps in order and keeps the first that loads:
 *
 *   1. `2`                     the archive's latest capture,
 *   2. the lesson's timestamp  the capture nearest the lesson capture,
 *   3. the Capture_Cutoff      the capture nearest the shutdown.
 */

import { CAPTURE_CUTOFF } from "./index-build";
import { LATEST_TIMESTAMP, buildAssetImageUrl, buildLatestAssetImageUrl } from "./wayback-url";

export type AttemptKind = "latest" | "lesson" | "shutdown";

export interface ImageAttempt {
  kind: AttemptKind;
  /** Words for the interface. */
  label: string;
  /** Timestamp in the address. */
  timestamp: string;
  url: string;
}

export const ATTEMPT_LABEL: Record<AttemptKind, string> = {
  latest: "latest capture",
  lesson: "capture from the lesson's date",
  shutdown: "capture nearest the shutdown",
};

/** At most 3 attempts, in order, without repeats. Never throws. */
export function imageAttempts(captureTimestamp: string, assetUrl: string): ImageAttempt[] {
  const out: ImageAttempt[] = [];
  const seen = new Set<string>();
  const add = (kind: AttemptKind, timestamp: string): void => {
    if (seen.has(timestamp)) return;
    try {
      const url = timestamp === LATEST_TIMESTAMP ? buildLatestAssetImageUrl(assetUrl) : buildAssetImageUrl(timestamp, assetUrl);
      seen.add(timestamp);
      out.push({ kind, label: ATTEMPT_LABEL[kind], timestamp, url });
    } catch {
      // a timestamp that is not 14 digits is left out
    }
  };
  add("latest", LATEST_TIMESTAMP);
  add("lesson", captureTimestamp);
  add("shutdown", CAPTURE_CUTOFF);
  return out;
}
