/**
 * Results list: one row per reference with type, ID, occurrence count and a
 * status badge whose text is the status. Recoverable rows get a button that
 * calls `onSelectRecoverable`. Values are set with textContent only.
 */

import type { EmbedReference, LookupResult, ReferenceStatus } from "../../../core/src/types";
import { describeTypeSupport } from "../../../core/src/type-support";

export interface ResultsOptions {
  /** Called when the visitor chooses "Recover this lesson" on a recoverable row. */
  onSelectRecoverable(result: LookupResult): void;
  /** Names what the shipped index is missing, when it is partial. */
  indexPartial?: string[];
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

export interface DescribeOptions {
  /** Set when the shipped index is partial: names what is missing. */
  indexPartial?: string[];
}

/** Text added when the manifest says the index is partial. */
export function partialIndexSentence(missing: readonly string[]): string {
  return `The shipped index is partial (missing: ${missing.join("; ")}), so a miss in it means less.`;
}

/** Added to the partial-index notice. */
export const PARTIAL_INDEX_ADVICE = "Embeds not found in it are checked live at archive.org.";

/** What the live check cannot see, said wherever the live check found nothing. */
export const LIVE_CHECK_LIMIT_TEXT =
  "The live check misses captures whose original address had a query string, such as ?toggleCode=true, so this isn't proof that no capture exists.";

/** The plain-language explanation shown under the badge. Says what was checked and no more. */
export function describeStatus(result: LookupResult, options: DescribeOptions = {}): string {
  const partial = options.indexPartial !== undefined && options.indexPartial.length > 0 ? ` ${partialIndexSentence(options.indexPartial)}` : "";
  switch (result.status) {
    case "recoverable":
      return result.basis === "live check found"
        ? "Found by live check at the Internet Archive. This embed isn't in our shipped index. The capture has not been retrieved or run yet."
        : "An archived capture exists in the index. It has not been retrieved or run yet.";
    case "not captured": {
      if (result.capturedType !== undefined) {
        return `Not recoverable as written: the index holds this ID as type "${result.capturedType}", which differs from the type in your reference.`;
      }
      if (result.basis === "live check nothing") {
        return `Not in our index, and the live check found nothing. ${LIVE_CHECK_LIMIT_TEXT} This app cannot recover this lesson from what it found.${partial}`;
      }
      if (result.reference.typeSegment === "unrecognized") {
        return "This embed type isn't one the app recognizes, so no archived copy was looked for.";
      }
      return `Not in our index. The live check wasn't made for this embed.${partial}`;
    }
    case "lookup unavailable":
      if (result.basis === "live check unavailable") {
        return `Not in our index, and the live check could not be completed${result.liveCheckReason !== undefined ? ` (${result.liveCheckReason})` : ""}. We don't know whether a capture exists. Try again later.${partial}`;
      }
      if (result.basis === "live check skipped") {
        return `Not in our index. This embed wasn't live-checked because ${result.liveCheckReason ?? "the live check was skipped"}. We don't know whether a capture exists.`;
      }
      return "The capture index could not be loaded, so this embed wasn't checked. That doesn't mean it has no archived copy. Check your connection, then choose \"Look for these embeds\" again.";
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

  // The status is a word (a mark is added by CSS); it is never shown as colour alone.
  const word = doc.createElement("span");
  word.className = `status-word ${STATUS_CLASS[status]}`;
  word.textContent = status;

  head.append(id, doc.createTextNode(" "), type, doc.createTextNode(", "), count, doc.createTextNode(". Status: "), word);

  const note = doc.createElement("p");
  note.className = "result-note";
  note.textContent = describeStatus(result, options.indexPartial !== undefined ? { indexPartial: options.indexPartial } : {});

  li.append(head, note);

  if (status === "recoverable" && result.entry !== undefined) {
    const when = doc.createElement("p");
    when.className = "hint";
    when.textContent = `${result.basis === "live check found" ? "Capture found by live check" : "Newest indexed capture"}: ${formatTimestamp(result.entry.newestCaptureTimestamp)}.`;

    const button = doc.createElement("button");
    button.type = "button";
    button.textContent = "Recover this lesson";
    button.setAttribute("aria-label", `Recover this lesson: ${reference.trinketId}`);
    button.addEventListener("click", () => options.onSelectRecoverable(result));
    const support = describeTypeSupport(result.entry.type);
    if (support !== "") {
      const supportNote = doc.createElement("p");
      supportNote.className = "hint result-support";
      supportNote.textContent = support;
      li.append(when, supportNote, button);
    } else li.append(when, button);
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
