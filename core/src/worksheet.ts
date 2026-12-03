/**
 * Working through a whole worksheet (Req 56). Pure apart from the functions it is given: no DOM,
 * no network. `recoverQueue` takes one item at a time, so there is never more than one request in
 * flight; it waits `WORKSHEET_PAUSE_MS` after each item that was fetched; it stops after the item in
 * hand when the signal is aborted. `buildWorksheetBlock` writes the one block the author copies.
 */

/** The pause after each request, in milliseconds. At 2 s apart at most 30 requests fall in a minute, which is the proxy's limit per client even when every answer comes from its cache. */
export const WORKSHEET_PAUSE_MS = 2000;

export type ItemPhase = "waiting" | "fetching" | "read" | "failed" | "skipped" | "cancelled";

export interface ItemState {
  phase: ItemPhase;
  /** Why it failed or was skipped, in words. */
  reason?: string;
}

export interface QueueItem {
  key: string;
}

export type FetchOutcome = { ok: true } | { ok: false; reason: string };

export interface QueueOptions<T extends QueueItem> {
  items: readonly T[];
  /** Fetches and reads one lesson. Called for one item at a time. May reject; that counts as a failure. */
  fetchOne(item: T): Promise<FetchOutcome>;
  onState(item: T, state: ItemState): void;
  signal?: AbortSignal;
  /** Defaults to `setTimeout`. A test passes its own. */
  sleep?(ms: number): Promise<void>;
  pauseMs?: number;
}

export interface QueueSummary {
  read: number;
  failed: number;
  cancelled: number;
  /** True when the signal was aborted before the queue was finished. */
  stopped: boolean;
}

const realSleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Sleeps `ms` but returns early when `signal` aborts. */
function interruptible(sleep: (ms: number) => Promise<void>, ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal === undefined) return sleep(ms);
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = (): void => {
      signal.removeEventListener("abort", done);
      resolve();
    };
    signal.addEventListener("abort", done, { once: true });
    void sleep(ms).then(done);
  });
}

export async function recoverQueue<T extends QueueItem>(options: QueueOptions<T>): Promise<QueueSummary> {
  const { items, fetchOne, onState, signal } = options;
  const sleep = options.sleep ?? realSleep;
  const pause = options.pauseMs ?? WORKSHEET_PAUSE_MS;
  const summary: QueueSummary = { read: 0, failed: 0, cancelled: 0, stopped: false };
  const aborted = (): boolean => signal?.aborted === true;
  for (const item of items) onState(item, { phase: "waiting" });
  for (let i = 0; i < items.length; i++) {
    const item = items[i] as T;
    if (aborted()) {
      summary.stopped = true;
      for (const rest of items.slice(i)) {
        onState(rest, { phase: "cancelled", reason: "Cancelled before it was asked for." });
        summary.cancelled += 1;
      }
      return summary;
    }
    onState(item, { phase: "fetching" });
    let outcome: FetchOutcome;
    try {
      outcome = await fetchOne(item);
    } catch (e) {
      outcome = { ok: false, reason: e instanceof Error ? e.message : "The request failed." };
    }
    if (outcome.ok) {
      summary.read += 1;
      onState(item, { phase: "read" });
    } else {
      summary.failed += 1;
      onState(item, { phase: "failed", reason: outcome.reason });
    }
    if (i < items.length - 1 && !aborted()) await interruptible(sleep, pause, signal);
  }
  return summary;
}

export interface BlockEntry {
  /** The embed address as it was written in the document. */
  address: string;
  /** The replacement address, when the lesson was read and fits a link. */
  replacementUrl?: string;
  /** The replacement iframe, when `replacementUrl` is set. */
  snippet?: string;
  /** What to do when there is no replacement, in words. */
  note?: string;
}

/** The block the author copies: each original address with its replacement, or with what to do instead. */
export function buildWorksheetBlock(entries: readonly BlockEntry[]): string {
  const parts = entries.map((e) => {
    if (e.replacementUrl !== undefined && e.snippet !== undefined) {
      return `${e.address}\n  replacement address: ${e.replacementUrl}\n  replacement iframe: ${e.snippet}`;
    }
    return `${e.address}\n  no replacement: ${e.note ?? "needs a manual step"}`;
  });
  return parts.join("\n\n") + (parts.length > 0 ? "\n" : "");
}

/** One sentence for the count line above the list. */
export function worksheetCountText(distinct: number, recoverable: number): string {
  const embeds = distinct === 1 ? "1 distinct embed" : `${distinct} distinct embeds`;
  return `${embeds} found; ${recoverable} ${recoverable === 1 ? "has" : "have"} a capture to read.`;
}
