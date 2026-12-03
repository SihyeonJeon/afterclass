/**
 * The output pane keeps the tail of what a program printed (Req 46). Pure; no DOM.
 *
 * One lesson printed 1,047,606 characters in 15 seconds. Keeping all of it would grow the page
 * without bound, so the pane holds the last OUTPUT_CAP_CHARS characters and says how many were
 * dropped from the start.
 */

/** Characters of output kept (UTF-16 code units, as `String.length` counts them). */
export const OUTPUT_CAP_CHARS = 100_000;

/** The pane is redrawn at most once in this many milliseconds. */
export const OUTPUT_REDRAW_MS = 50;

export interface OutputSnapshot {
  /** The kept tail. */
  text: string;
  /** Characters dropped from the start of the output since the last clear. */
  dropped: number;
}

export class OutputTail {
  private tail = "";
  private droppedCount = 0;

  constructor(private readonly cap: number = OUTPUT_CAP_CHARS) {
    if (!Number.isInteger(cap) || cap < 2) throw new RangeError("cap must be an integer of at least 2");
  }

  /** Adds text. Cost is proportional to the text added, not to what was kept. */
  append(text: string): void {
    if (text === "") return;
    // Keep the tail in one string and cut it only when it is twice the cap, so a flood of small
    // prints does not copy 100,000 characters for each one.
    this.tail += text;
    if (this.tail.length > this.cap * 2) this.trim();
  }

  private trim(): void {
    if (this.tail.length <= this.cap) return;
    let cut = this.tail.length - this.cap;
    // Never start on the second half of a surrogate pair.
    const c = this.tail.charCodeAt(cut);
    if (c >= 0xdc00 && c <= 0xdfff) cut += 1;
    this.droppedCount += cut;
    this.tail = this.tail.slice(cut);
  }

  snapshot(): OutputSnapshot {
    this.trim();
    return { text: this.tail, dropped: this.droppedCount };
  }

  clear(): void {
    this.tail = "";
    this.droppedCount = 0;
  }
}

/** The sentence beside the pane when output was dropped. Empty when nothing was. */
export function cutNote(dropped: number, kept: number): string {
  if (dropped <= 0) return "";
  const n = (x: number): string => x.toLocaleString("en-US");
  return `Output cut: the first ${n(dropped)} characters were dropped and the last ${n(kept)} are shown.`;
}
