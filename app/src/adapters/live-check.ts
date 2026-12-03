/**
 * Live check adapter: the only third-party request the main page makes (Req 25).
 *
 * For each reference the index did not have, asks https://archive.org/wayback/available. The
 * request carries no cookies and no referrer. At most 100 references are checked per paste,
 * 4 at a time, each request ending after 10 seconds. Everything else is decided by the pure
 * functions in core/src/live-check.ts.
 */

import {
  LIVE_CHECK_CONCURRENCY,
  LIVE_CHECK_MAX_REFERENCES,
  LIVE_CHECK_ORIGIN,
  LIVE_CHECK_TIMEOUT_MS,
  applyLiveOutcome,
  liveCheckReference,
  needsLiveCheck,
  type AvailabilityFetch,
} from "../../../core/src/live-check";
import type { LookupResult } from "../../../core/src/types";

export interface LiveCheckOptions {
  /** Injectable fetch; defaults to the global fetch. */
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxReferences?: number;
  concurrency?: number;
  /** Called after each reference is finished, with the number done and the number to check. */
  onProgress?: (done: number, total: number) => void;
}

export function createAvailabilityFetch(doFetch: typeof fetch, timeoutMs: number): AvailabilityFetch {
  return async (url: string) => {
    // Never send a request anywhere but the one allowed host.
    if (!url.startsWith(`${LIVE_CHECK_ORIGIN}/wayback/available?`)) throw new Error("address not allowed");
    const res = await doFetch(url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  };
}

/** Runs the live check for every result that needs it and returns the final results, same order. */
export async function runLiveChecks(results: readonly LookupResult[], options: LiveCheckOptions = {}): Promise<LookupResult[]> {
  const doFetch = options.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init));
  const get = createAvailabilityFetch(doFetch as typeof fetch, options.timeoutMs ?? LIVE_CHECK_TIMEOUT_MS);
  const max = options.maxReferences ?? LIVE_CHECK_MAX_REFERENCES;
  const workers = Math.max(1, options.concurrency ?? LIVE_CHECK_CONCURRENCY);

  const out = results.slice();
  const todo = results.map((r, i) => (needsLiveCheck(r) ? i : -1)).filter((i) => i >= 0);
  const checked = todo.slice(0, max);
  for (const i of todo.slice(max)) {
    const r = results[i];
    if (r === undefined) continue;
    out[i] = {
      reference: r.reference,
      status: "lookup unavailable",
      basis: "live check skipped",
      liveCheckReason: `the live check is limited to ${max} embeds per paste`,
    };
  }

  let next = 0;
  let done = 0;
  async function worker(): Promise<void> {
    while (next < checked.length) {
      const i = checked[next++];
      if (i === undefined) return;
      const r = results[i];
      if (r === undefined) continue;
      out[i] = applyLiveOutcome(r, await liveCheckReference(r.reference, get));
      done += 1;
      options.onProgress?.(done, checked.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(workers, checked.length) }, () => worker()));
  return out;
}
