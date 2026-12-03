import type { FidelityClass } from "./fidelity";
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
  /** Set when a lesson was read from a capture: the predicted class of that lesson (Req 34). */
  fidelityClass?: FidelityClass;
  /** Set when a lesson was read: whether the page was matched to this embed's ID (Req 35). */
  identity?: IdentityState;
}

/** `matched`: the page's shortCode or id equals the ID. `unverified`: the visitor chose to use a page that could not be matched. */
export type IdentityState = "matched" | "unverified";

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
  /** One state per row, in words (Req 34.3). */
  lessonState: LessonState;
  replacementUrl?: string;
  fidelityClass?: FidelityClass;
  identity?: IdentityState;
}

/** What happened to the lesson of one embed. A read lesson is always one of the three classes. */
export type LessonState =
  | "not read yet"
  | "awaiting a capture"
  | "extraction failed"
  | "read from a capture";

export type ClassCounts = Record<FidelityClass, number>;

export interface BatchReport {
  rows: BatchReportRow[];
  /** Rows whose lesson was read from a capture, whatever its class (Req 34.2). */
  readCount: number;
  classCounts: ClassCounts;
  totalCount: number;
  summaryText: string;
}

/**
 * "R of T read from a capture (a runs here, b runs with notes, c cannot run here)" (Req 34.2).
 * The word "revived" is not used: a lesson that cannot run is read, not revived.
 */
export function summarize(readCount: number, totalCount: number, counts?: ClassCounts): string {
  const base = `${readCount} of ${totalCount} read from a capture`;
  if (counts === undefined) return base;
  return `${base} (${counts["runs here"]} runs here, ${counts["runs with notes"]} runs with notes, ${counts["cannot run here"]} cannot run here)`;
}

function toReportExtraction(e: BatchRow["extraction"]): ReportExtraction {
  if (e === "not-attempted" || e === "awaiting-capture") return e;
  if (e.ok) return { ok: true, fileCount: e.lesson.files.length };
  const error: ExtractionError = { kind: e.error.kind, message: e.error.message };
  if (e.error.field !== undefined) error.field = e.error.field;
  return { ok: false, error };
}

function lessonStateOf(r: BatchRow): LessonState {
  if (r.extraction === "not-attempted") return "not read yet";
  if (r.extraction === "awaiting-capture") return "awaiting a capture";
  // Only a recoverable embed has a capture to read.
  if (r.extraction.ok && r.status === "recoverable") return "read from a capture";
  return r.extraction.ok ? "not read yet" : "extraction failed";
}

/**
 * Builds the report. Y is the number of rows (one per distinct reference).
 * The read count is the rows that are `recoverable` and extracted successfully, so it never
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
      lessonState: lessonStateOf(r),
    };
    if (r.replacementUrl !== undefined) row.replacementUrl = r.replacementUrl;
    if (row.lessonState === "read from a capture") {
      // A read lesson always has a class; one that was not given is the weakest claim, not the strongest.
      row.fidelityClass = r.fidelityClass ?? "runs with notes";
      if (r.identity !== undefined) row.identity = r.identity;
    }
    return row;
  });
  const classCounts: ClassCounts = { "runs here": 0, "runs with notes": 0, "cannot run here": 0 };
  for (const r of out) if (r.fidelityClass !== undefined) classCounts[r.fidelityClass]++;
  const readCount = out.filter((r) => r.lessonState === "read from a capture").length;
  const totalCount = out.length;
  return { rows: out, readCount, classCounts, totalCount, summaryText: summarize(readCount, totalCount, classCounts) };
}
