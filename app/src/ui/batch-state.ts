/**
 * In-memory per-reference state for one batch. Shared by the lesson panels
 * (task 13.3), the replacement panel (13.4) and the batch summary (13.5).
 * Nothing here is persisted. Lesson file content lives only in memory, and
 * `buildBatchReport` drops it when it builds the report.
 */

import type { BatchRow, IdentityState } from "../../../core/src/batch";
import { classifyLessonFidelity } from "../../../core/src/fidelity";
import type { FragmentPayload } from "../../../core/src/fragment";
import type { EmbedReference, ExtractionError, LookupResult } from "../../../core/src/types";

/** Stable key for one reference within a batch. */
export function referenceKey(ref: EmbedReference): string {
  return `${ref.typeSegment}:${ref.rawTypeSegment ?? ""}:${ref.trinketId}`;
}

/** What the visitor has done so far for one recoverable reference. */
export type RecoveryOutcome =
  | { phase: "not-attempted" }
  | { phase: "awaiting-capture" }
  | { phase: "failed"; error: ExtractionError }
  | {
      phase: "recovered";
      payload: FragmentPayload;
      /** Output of encodeFragment(payload), without the leading "#". */
      fragment: string;
      /** Whether the page was matched to this embed's ID, or used after the visitor chose to (Req 35). */
      identity: IdentityState;
    };

export interface BatchEntry {
  result: LookupResult;
  outcome: RecoveryOutcome;
  /** Set by the replacement panel (13.4) when it offers a working link. */
  replacementUrl?: string;
}

export type BatchListener = () => void;

export interface BatchState {
  /** Replaces the batch with fresh lookup results. All outcomes start as not-attempted. */
  reset(results: readonly LookupResult[]): void;
  get(key: string): BatchEntry | undefined;
  entries(): BatchEntry[];
  markAwaitingCapture(key: string): void;
  markFailed(key: string, error: ExtractionError): void;
  markRecovered(key: string, payload: FragmentPayload, fragment: string, identity?: IdentityState): void;
  /** Adds one more entry (a page treated as its own entry, Req 35.4). A key that exists is kept. */
  add(result: LookupResult): string;
  setReplacementUrl(key: string, url: string | undefined): void;
  /** Rows for buildBatchReport (core/src/batch.ts). */
  rows(): BatchRow[];
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: BatchListener): () => void;
}

function toRow(entry: BatchEntry): BatchRow {
  const { reference, status } = entry.result;
  const o = entry.outcome;
  let extraction: BatchRow["extraction"];
  switch (o.phase) {
    case "not-attempted":
      extraction = "not-attempted";
      break;
    case "awaiting-capture":
      extraction = "awaiting-capture";
      break;
    case "failed":
      extraction = { ok: false, error: o.error };
      break;
    case "recovered":
      extraction = {
        ok: true,
        lesson: {
          files: o.payload.files,
          name: o.payload.name,
          language: o.payload.language,
          ...(o.payload.lastUpdated !== undefined ? { lastUpdated: o.payload.lastUpdated } : {}),
          assetNames: o.payload.assetNames ?? [],
          assetReferences: o.payload.assetReferences ?? (o.payload.assetNames ?? []).map((name) => ({ name, url: "" })),
        },
      };
      break;
  }
  const row: BatchRow = {
    typeSegment: reference.typeSegment,
    trinketId: reference.trinketId,
    occurrenceCount: reference.occurrenceCount,
    status,
    extraction,
  };
  if (entry.replacementUrl !== undefined) row.replacementUrl = entry.replacementUrl;
  if (o.phase === "recovered") {
    // The class is predicted for the type of the embed in the index, as the panel does.
    row.fidelityClass = classifyLessonFidelity(
      { files: o.payload.files, language: o.payload.language, assetNames: o.payload.assetNames ?? [], assetReferences: o.payload.assetReferences ?? [] },
      entry.result.entry !== undefined ? { type: entry.result.entry.type } : {},
    ).fidelityClass;
    row.identity = o.identity;
  }
  return row;
}

export function createBatchState(): BatchState {
  let map = new Map<string, BatchEntry>();
  const listeners = new Set<BatchListener>();
  const notify = (): void => {
    for (const l of [...listeners]) l();
  };
  const update = (key: string, change: (e: BatchEntry) => BatchEntry): void => {
    const current = map.get(key);
    if (current === undefined) return;
    map.set(key, change(current));
    notify();
  };

  return {
    reset(results) {
      map = new Map();
      for (const result of results) {
        // One entry per distinct reference; a repeated key keeps the first.
        const key = referenceKey(result.reference);
        if (!map.has(key)) map.set(key, { result, outcome: { phase: "not-attempted" } });
      }
      notify();
    },
    get: (key) => map.get(key),
    entries: () => [...map.values()],
    markAwaitingCapture: (key) => update(key, (e) => ({ ...e, outcome: { phase: "awaiting-capture" } })),
    markFailed: (key, error) => update(key, (e) => ({ ...e, outcome: { phase: "failed", error } })),
    markRecovered: (key, payload, fragment, identity = "matched") =>
      update(key, (e) => ({ ...e, outcome: { phase: "recovered", payload, fragment, identity } })),
    add(result) {
      const key = referenceKey(result.reference);
      if (!map.has(key)) {
        map.set(key, { result, outcome: { phase: "not-attempted" } });
        notify();
      }
      return key;
    },
    setReplacementUrl: (key, url) =>
      update(key, (e) => {
        const { replacementUrl: _old, ...rest } = e;
        return url === undefined ? rest : { ...rest, replacementUrl: url };
      }),
    rows: () => [...map.values()].map(toRow),
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** The app-wide batch. main.ts resets it after each lookup. */
export const batchState: BatchState = createBatchState();
