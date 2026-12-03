/**
 * Batch summary (Req 9.2, 9.3, 9.4, 9.7): "X of Y revived", a per-reference table and a
 * JSON download of the report. X and the text come from core's buildBatchReport, which
 * counts a reference as revived only when its lesson was extracted. The report holds no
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

/** Plain-language extraction outcome for the table. */
export function describeRowOutcome(row: BatchReportRow): string {
  const e = row.extraction;
  if (e === "not-attempted") return "Not recovered yet";
  if (e === "awaiting-capture") return "Awaiting a capture";
  if (e.ok) return e.fileCount === 1 ? "Extracted (1 file)" : `Extracted (${e.fileCount} files)`;
  return `Failed: ${e.error.kind}`;
}

export function describeReplacement(row: BatchReportRow): string {
  return row.replacementUrl !== undefined ? "Yes" : "No";
}

/* ---------- DOM ---------- */

export interface BatchSummaryOptions {
  mount: HTMLElement;
  state: BatchState;
}

function cell(doc: Document, tag: "td" | "th", text: string, scope?: "col" | "row"): HTMLElement {
  const el = doc.createElement(tag);
  if (scope !== undefined) el.setAttribute("scope", scope);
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
  scroller.setAttribute("aria-label", "Batch report table, scrolls sideways on narrow screens");
  const table = doc.createElement("table");
  table.className = "batch-table";
  const caption = doc.createElement("caption");
  caption.textContent = "Status of each embed found";
  const thead = doc.createElement("thead");
  const headRow = doc.createElement("tr");
  for (const h of ["Reference", "Type", "Status", "Outcome", "Replacement link"]) {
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
          cell(doc, "th", row.trinketId, "row"),
          cell(doc, "td", describeRowType(row)),
          cell(doc, "td", row.status),
          cell(doc, "td", describeRowOutcome(row)),
          cell(doc, "td", describeReplacement(row)),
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
