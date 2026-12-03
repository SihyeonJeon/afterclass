/**
 * The list of what the page can bring back, per type (Req 50.4). The words come from the type table
 * in core (`TYPE_SUPPORT`); the numbers come from the shipped index's manifest, and are left out until
 * the manifest has loaded or when it fails to load. Text only, no innerHTML.
 */
import { TYPE_ORDER, TYPE_SUPPORT, typeCounts } from "../../../core/src/type-support";

const n = (v: number): string => v.toLocaleString("en-US");

/** One line per type, then the two sums when the numbers are known. */
export function bringBackLines(totalsByType?: Readonly<Record<string, number>>): { type: string; text: string }[] {
  const counts = totalsByType === undefined ? undefined : typeCounts(totalsByType);
  return TYPE_ORDER.map((type) => {
    const row = counts?.rows.find((r) => r.type === type);
    const label = TYPE_SUPPORT[type].label;
    return { type, text: row === undefined ? `${type}: ${label}.` : `${type}: ${label}. ${n(row.count)} captured IDs in the index.` };
  });
}

export function bringBackSummary(totalsByType: Readonly<Record<string, number>>): string {
  const c = typeCounts(totalsByType);
  return `Of ${n(c.total)} captured IDs, ${n(c.runs)} are of types this page runs and ${n(c.filesOnly)} are of types it reads and offers as files only. A captured ID can still hold no lesson, and for html no figure exists for how many show their lesson here.`;
}

export function renderBringBack(list: HTMLElement, summary: HTMLElement, totalsByType?: Readonly<Record<string, number>>): void {
  const doc = list.ownerDocument;
  list.replaceChildren(
    ...bringBackLines(totalsByType).map((l) => {
      const li = doc.createElement("li");
      li.dataset.type = l.type;
      li.textContent = l.text;
      return li;
    }),
  );
  summary.textContent = totalsByType === undefined ? "" : bringBackSummary(totalsByType);
}
