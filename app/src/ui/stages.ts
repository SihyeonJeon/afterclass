/**
 * An ordered list of steps with a state for each (Req 30.3, 30.5). Used for the demonstration
 * (parse, look up, read, extract, run, link) and for the manual steps of a real lesson (open the
 * capture, copy the source, paste it). The model is plain data; `renderStages` writes it with
 * textContent only. The state is always written as a word, never as colour or a symbol alone.
 */

export type StageState = "waiting" | "working" | "done" | "failed";

export interface StageItem {
  id: string;
  label: string;
}

export interface StageView {
  id: string;
  label: string;
  state: StageState;
  /** Short plain sentence about this step: what was found, or why it failed. */
  detail: string;
}

export type StageWords = Record<StageState, string>;

export const DEFAULT_STAGE_WORDS: StageWords = {
  waiting: "waiting",
  working: "working",
  done: "done",
  failed: "failed",
};

/** Words for the manual steps of a real lesson: the visitor's own steps are "to do", not "waiting". */
export const MANUAL_STAGE_WORDS: StageWords = {
  waiting: "to do",
  working: "to do",
  done: "done",
  failed: "failed",
};

/** A mark per state. Decorative (aria-hidden); the state word carries the meaning. */
const MARKS: Record<StageState, string> = { waiting: "○", working: "◐", done: "●", failed: "✕" };

export interface StageList {
  /** The `<ol>`. Mount it anywhere. */
  readonly element: HTMLOListElement;
  set(id: string, state: StageState, detail?: string): void;
  /** Back to all waiting, with no detail. */
  reset(): void;
  views(): StageView[];
}

export function createStageList(
  doc: Document,
  items: readonly StageItem[],
  options: { words?: StageWords; className?: string } = {},
): StageList {
  const words = options.words ?? DEFAULT_STAGE_WORDS;
  const ol = doc.createElement("ol");
  ol.className = options.className ?? "stages";
  const state = new Map<string, { state: StageState; detail: string }>();
  const rows = new Map<string, { li: HTMLLIElement; mark: HTMLElement; word: HTMLElement; detail: HTMLElement }>();

  for (const item of items) {
    const li = doc.createElement("li");
    li.dataset.stage = item.id;
    const mark = doc.createElement("span");
    mark.className = "stage-mark";
    mark.setAttribute("aria-hidden", "true");
    const label = doc.createElement("span");
    label.className = "stage-label";
    label.textContent = item.label;
    const word = doc.createElement("span");
    word.className = "stage-state";
    const detail = doc.createElement("span");
    detail.className = "stage-detail";
    li.append(mark, label, doc.createTextNode(" "), word, doc.createTextNode(" "), detail);
    ol.append(li);
    rows.set(item.id, { li, mark, word, detail });
    state.set(item.id, { state: "waiting", detail: "" });
    paint(item.id);
  }

  function paint(id: string): void {
    const row = rows.get(id);
    const s = state.get(id);
    if (row === undefined || s === undefined) return;
    row.li.dataset.state = s.state;
    row.mark.textContent = MARKS[s.state];
    row.word.textContent = words[s.state];
    row.detail.textContent = s.detail;
  }

  return {
    element: ol,
    set(id, next, detail = "") {
      if (!state.has(id)) return;
      state.set(id, { state: next, detail });
      paint(id);
    },
    reset() {
      for (const item of items) {
        state.set(item.id, { state: "waiting", detail: "" });
        paint(item.id);
      }
    },
    views() {
      return items.map((i) => ({ id: i.id, label: i.label, state: state.get(i.id)?.state ?? "waiting", detail: state.get(i.id)?.detail ?? "" }));
    },
  };
}
