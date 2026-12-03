import type {
  EmbedReference,
  ExtractionError,
  ExtractionResult,
  ReferenceStatus,
} from "./types";

/**
 * Batch status aggregation and report object (Req 9). Pure; no DOM, no network.
 * The report never holds lesson file content (Req 9.7).
 */

/** One reference in a batch, as tracked by the app. May carry a full extraction result. */
export interface BatchRow {
  typeSegment: EmbedReference["typeSegment"];
  trinketId: string;
  occurrenceCount: number;
  status: ReferenceStatus;
  /** `awaiting-capture`: no capture pasted yet. A failed extraction affects only its own row. */
  extraction: "not-attempted" | "awaiting-capture" | ExtractionResult;
  replacementUrl?: string;
}

/** Extraction outcome as stored in the report: metadata only, no file content. */
export type ReportExtraction =
  | "not-attempted"
  | "awaiting-capture"
  | { ok: true; fileCount: number }
  | { ok: false; error: ExtractionError };

export interface BatchReportRow {
  typeSegment: EmbedReference["typeSegment"];
  trinketId: string;
  occurrenceCount: number;
  status: ReferenceStatus;
  extraction: ReportExtraction;
  replacementUrl?: string;
}

export interface BatchReport {
  rows: BatchReportRow[];
  revivedCount: number; // X
  totalCount: number; // Y
  summaryText: string; // "X of Y revived"
}

/** "X of Y revived" (Req 9.2). */
export function summarize(revivedCount: number, totalCount: number): string {
  return `${revivedCount} of ${totalCount} revived`;
}

function toReportExtraction(e: BatchRow["extraction"]): ReportExtraction {
  if (e === "not-attempted" || e === "awaiting-capture") return e;
  if (e.ok) return { ok: true, fileCount: e.lesson.files.length };
  const error: ExtractionError = { kind: e.error.kind, message: e.error.message };
  if (e.error.field !== undefined) error.field = e.error.field;
  return { ok: false, error };
}

/**
 * Builds the report. Y is the number of rows (one per distinct reference).
 * X counts rows that are `recoverable` and extracted successfully, so X never
 * exceeds the number of recoverable rows (Req 9.9). The output is JSON-safe and
 * contains no lesson file content (Req 9.7).
 */
export function buildBatchReport(rows: readonly BatchRow[]): BatchReport {
  const out: BatchReportRow[] = rows.map((r) => {
    const row: BatchReportRow = {
      typeSegment: r.typeSegment,
      trinketId: r.trinketId,
      occurrenceCount: r.occurrenceCount,
      status: r.status,
      extraction: toReportExtraction(r.extraction),
    };
    if (r.replacementUrl !== undefined) row.replacementUrl = r.replacementUrl;
    return row;
  });
  const revivedCount = out.filter(
    (r) => r.status === "recoverable" && typeof r.extraction === "object" && r.extraction.ok,
  ).length;
  const totalCount = out.length;
  return { rows: out, revivedCount, totalCount, summaryText: summarize(revivedCount, totalCount) };
}
