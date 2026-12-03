/**
 * The "How it came back" card (Req 60): two groups of facts, one for the capture that was found and
 * one for the lesson made to run again. The rows come from `describeRecovery` (core). Text only:
 * an address becomes a link only when it is a web.archive.org address built by the page itself.
 */
import type { FactRow, RecoveryFacts } from "../../../core/src/recovery-facts";

function group(doc: Document, title: string, rows: readonly FactRow[], idPrefix: string): HTMLElement {
  const box = doc.createElement("div");
  box.className = "how-stage";
  const h = doc.createElement("h5");
  h.id = `${idPrefix}-h`;
  h.textContent = title;
  const dl = doc.createElement("dl");
  dl.setAttribute("aria-labelledby", h.id);
  for (const row of rows) {
    const dt = doc.createElement("dt");
    dt.textContent = row.label;
    const dd = doc.createElement("dd");
    if (row.label === "Capture address" && /^https:\/\/web\.archive\.org\/web\/\d{14}id_\//.test(row.text)) {
      const a = doc.createElement("a");
      a.href = row.text;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "mono";
      a.textContent = row.text;
      dd.append(a);
    } else {
      dd.textContent = row.text;
    }
    dl.append(dt, dd);
  }
  box.append(h, dl);
  return box;
}

export function renderHowItCameBack(doc: Document, facts: RecoveryFacts, idPrefix: string): HTMLElement {
  const root = doc.createElement("section");
  root.className = "how";
  const h = doc.createElement("h4");
  h.id = `${idPrefix}-how`;
  h.textContent = "How it came back";
  root.setAttribute("aria-labelledby", h.id);
  const stages = doc.createElement("div");
  stages.className = "how-stages";
  stages.append(
    group(doc, "Stage 1. A capture was found", facts.capture, `${idPrefix}-s1`),
    group(doc, "Stage 2. The lesson ran again", facts.rerun, `${idPrefix}-s2`),
  );
  root.append(h, stages);
  return root;
}

/**
 * The same two stages on one line: Found, Read, Running, Replacement. Four steps in a list, an arrow
 * between them drawn by the stylesheet, and one button that takes the visitor to the full card
 * (`card`, the element `renderHowItCameBack` made).
 */
export function renderStrip(doc: Document, steps: readonly FactRow[], card: HTMLElement): HTMLElement {
  const root = doc.createElement("div");
  root.className = "how-strip";
  const list = doc.createElement("ol");
  list.setAttribute("aria-label", "How it came back, in four steps");
  for (const step of steps) {
    const li = doc.createElement("li");
    const label = doc.createElement("strong");
    label.textContent = `${step.label}: `;
    li.append(label, doc.createTextNode(step.text));
    list.append(li);
  }
  const more = doc.createElement("button");
  more.type = "button";
  more.className = "link-button";
  more.textContent = "Full card";
  more.setAttribute("aria-label", "Show the full How it came back card");
  more.addEventListener("click", () => {
    const heading = card.querySelector<HTMLElement>("h4");
    const reduce = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView?.({ behavior: reduce ? "auto" : "smooth", block: "start" });
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  });
  root.append(list, more);
  return root;
}
