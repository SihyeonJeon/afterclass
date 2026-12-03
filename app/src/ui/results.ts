/**
 * Results list: one row per reference with type, ID, occurrence count and a
 * status badge whose text is the status. Recoverable rows get a button that
 * calls `onSelectRecoverable`. Values are set with textContent only.
 */

import type { EmbedReference, LookupResult, ReferenceStatus } from "../../../core/src/types";

export interface ResultsOptions {
  /** Called when the visitor chooses "Recover this lesson" on a recoverable row. */
  onSelectRecoverable(result: LookupResult): void;
}

export function describeType(ref: EmbedReference): string {
  if (ref.typeSegment === "unspecified") return "type not stated";
  if (ref.typeSegment === "unrecognized") {
    return `unrecognized type "${ref.rawTypeSegment ?? ""}"`;
  }
  return ref.typeSegment;
}

export function describeCount(n: number): string {
  return n === 1 ? "appears once" : `appears ${n} times`;
}

/** The plain-language explanation shown under the badge. */
export function describeStatus(result: LookupResult): string {
  switch (result.status) {
    case "recoverable":
      return "An archived capture exists in the index. It has not been retrieved or run yet.";
    case "not captured": {
      const base =
        "No archived copy was found, so this lesson cannot be recovered by this app.";
      return result.capturedType !== undefined
        ? `${base} The index holds this ID as type "${result.capturedType}", which differs from the type in your reference.`
        : base;
    }
    case "lookup unavailable":
      return "The capture index could not be loaded, so this embed was not checked. That does not mean it has no archived copy. Check your connection, then choose \"Look for these embeds\" again.";
  }
}

const STATUS_CLASS: Record<ReferenceStatus, string> = {
  recoverable: "status-recoverable",
  "not captured": "status-not-captured",
  "lookup unavailable": "status-unavailable",
};

function formatTimestamp(ts: string): string {
  return /^\d{14}$/.test(ts)
    ? `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`
    : ts;
}

function renderRow(doc: Document, result: LookupResult, options: ResultsOptions): HTMLElement {
  const { reference, status } = result;
  const li = doc.createElement("li");
  li.className = "panel result-row";
  li.dataset.status = status;

  const head = doc.createElement("p");
  head.className = "result-head";

  const id = doc.createElement("span");
  id.className = "mono result-id";
  id.textContent = reference.trinketId;

  const type = doc.createElement("span");
  type.className = "result-type";
  type.textContent = describeType(reference);

  const count = doc.createElement("span");
  count.className = "result-count";
  count.textContent = describeCount(reference.occurrenceCount);

  const badge = doc.createElement("span");
  badge.className = `badge ${STATUS_CLASS[status]}`;
  badge.textContent = status;

  head.append(id, doc.createTextNode(" "), type, doc.createTextNode(", "), count, doc.createTextNode(". Status: "), badge);

  const note = doc.createElement("p");
  note.className = "result-note";
  note.textContent = describeStatus(result);

  li.append(head, note);

  if (status === "recoverable" && result.entry !== undefined) {
    const when = doc.createElement("p");
    when.className = "hint";
    when.textContent = `Newest indexed capture: ${formatTimestamp(result.entry.newestCaptureTimestamp)}.`;

    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = "Recover this lesson";
    button.setAttribute("aria-label", `Recover this lesson: ${reference.trinketId}`);
    button.addEventListener("click", () => options.onSelectRecoverable(result));
    li.append(when, button);
  }
  return li;
}

/** One-line text for the live region after a lookup. */
export function summarizeStatuses(results: readonly LookupResult[]): string {
  if (results.length === 0) return "No embeds found.";
  const n = (s: ReferenceStatus): number => results.filter((r) => r.status === s).length;
  const noun = results.length === 1 ? "embed" : "embeds";
  return `Found ${results.length} ${noun}: ${n("recoverable")} recoverable, ${n("not captured")} not captured, ${n("lookup unavailable")} lookup unavailable.`;
}

/** Replaces the container's children with the results list. */
export function renderResults(
  container: HTMLElement,
  results: readonly LookupResult[],
  options: ResultsOptions,
): void {
  const doc = container.ownerDocument;
  const list = doc.createElement("ul");
  list.className = "results-list";
  list.setAttribute("aria-label", "Embeds found");
  list.style.listStyle = "none";
  list.style.padding = "0";
  for (const r of results) list.append(renderRow(doc, r, options));
  container.replaceChildren(list);
}
