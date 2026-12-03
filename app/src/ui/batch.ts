/**
 * Batch summary (Req 9.2, 9.3, 9.4, 9.7, 34): "R of T read from a capture (a runs here, b runs
 * with notes, c cannot run here)", a per-reference table and a JSON download of the report. The
 * text comes from core's buildBatchReport, which counts a reference as read only when its lesson
 * was extracted, and never calls a lesson that cannot run revived. The report holds no
 * lesson file content. All text reaches the DOM through textContent.
 */

import { buildBatchReport, type BatchReport, type BatchReportRow } from "../../../core/src/batch";
import { announce } from "./live-region";
import type { BatchState } from "./batch-state";

/* ---------- pure helpers ---------- */

export const REPORT_FILENAME = "trinket-revival-report.json";

/** The report as pretty-printed JSON text. */
export function serializeReport(report: BatchReport): string {
  return JSON.stringify(report, null, 2);
}

export function describeRowType(row: BatchReportRow): string {
  switch (row.typeSegment) {
    case "unspecified":
      return "type not stated";
    case "unrecognized":
      return "unrecognized type";
    default:
      return row.typeSegment;
  }
}

/** Plain-language state of the lesson for the table (Req 34.1, 34.3). */
export function describeRowOutcome(row: BatchReportRow): string {
  switch (row.lessonState) {
    case "not read yet":
      return row.status === "recoverable" ? "Not read yet" : "No capture to read";
    case "awaiting a capture":
      return "Awaiting a capture";
    case "extraction failed": {
      const e = row.extraction;
      return typeof e === "object" && !e.ok ? `Extraction failed: ${e.error.kind}` : "Extraction failed";
    }
    case "read from a capture": {
      const e = row.extraction;
      const files = typeof e === "object" && e.ok ? (e.fileCount === 1 ? "1 file" : `${e.fileCount} files`) : "";
      const identity = row.identity === "unverified" ? ", identity not verified" : "";
      return `Read from a capture (${files}): ${row.fidelityClass ?? "runs with notes"}${identity}`;
    }
  }
}

export function describeReplacement(row: BatchReportRow): string {
  return row.replacementUrl !== undefined ? "Yes" : "No";
}

/* ---------- DOM ---------- */

export interface BatchSummaryOptions {
  mount: HTMLElement;
  state: BatchState;
}

function cell(doc: Document, tag: "td" | "th", text: string, scope?: "col" | "row", label?: string): HTMLElement {
  const el = doc.createElement(tag);
  if (scope !== undefined) el.setAttribute("scope", scope);
  // The label is shown before the value when the table is laid out as blocks on a narrow screen.
  if (label !== undefined) el.dataset.label = label;
  el.textContent = text;
  return el;
}

/** Saves the report as a JSON file: Blob, object URL, temporary link, revoke. */
export function downloadReport(report: BatchReport, doc: Document = document): void {
  const blob = new Blob([serializeReport(report)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = doc.createElement("a");
  a.href = url;
  a.download = REPORT_FILENAME;
  a.hidden = true;
  doc.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    URL.revokeObjectURL(url);
  }
}

export function mountBatchSummary(options: BatchSummaryOptions): { dispose(): void } {
  const { mount, state } = options;
  const doc = mount.ownerDocument;

  const summary = doc.createElement("p");
  summary.className = "batch-summary";
  const scroller = doc.createElement("div");
  scroller.className = "table-scroll";
  scroller.tabIndex = 0;
  scroller.setAttribute("role", "region");
  scroller.setAttribute("aria-label", "Batch report table");
  const table = doc.createElement("table");
  table.className = "batch-table";
  const caption = doc.createElement("caption");
  caption.textContent = "Status of each embed found";
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  for (const h of ["Reference", "Type", "Status", "Lesson", "Replacement link"]) {
    headRow.append(cell(doc, "th", h, "col"));
  }
  thead.append(headRow);
  const tbody = doc.createElement("tbody");
  table.append(caption, thead, tbody);
  scroller.append(table);

  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Download report (JSON)";
  const note = doc.createElement("p");
  note.className = "hint";
  note.textContent = "The report lists statuses and links only. It does not contain lesson code.";
  const confirm = doc.createElement("p");
  confirm.className = "hint";

  button.addEventListener("click", () => {
    downloadReport(buildBatchReport(state.rows()), doc);
    confirm.textContent = `Saved ${REPORT_FILENAME}.`;
    announce(confirm.textContent);
  });

  mount.append(summary, scroller, button, note, confirm);

  let lastText = "";
  const render = (): void => {
    const report = buildBatchReport(state.rows());
    mount.hidden = report.totalCount === 0;
    summary.textContent = report.summaryText;
    tbody.replaceChildren(
      ...report.rows.map((row) => {
        const tr = doc.createElement("tr");
        tr.append(
          cell(doc, "th", row.trinketId, "row", "Reference"),
          cell(doc, "td", describeRowType(row), undefined, "Type"),
          cell(doc, "td", row.status, undefined, "Status"),
          cell(doc, "td", describeRowOutcome(row), undefined, "Lesson"),
          cell(doc, "td", describeReplacement(row), undefined, "Replacement link"),
        );
        return tr;
      }),
    );
    confirm.textContent = "";
    if (report.totalCount > 0 && report.summaryText !== lastText) announce(report.summaryText);
    lastText = report.totalCount > 0 ? report.summaryText : "";
  };

  const unsubscribe = state.subscribe(render);
  render();
  return { dispose: unsubscribe };
}
