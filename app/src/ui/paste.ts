/**
 * Paste area: a labelled textarea, a "Look for these embeds" button, Ctrl+Enter,
 * and a "Try a sample" button. All text is set with textContent / value; the DOM
 * is built with createElement so a DOM stub or jsdom can drive it.
 */

import { PROXY_URL } from "../config";

/**
 * Sample input. Two of the IDs are real embeds that are in the shipped index (locations only,
 * no lesson text is stored); the third, deadbeef01, is made up and is not in the index, so it
 * goes on to the live check. Only a status is shown until the visitor chooses to recover one.
 */
export const SAMPLE_TEXT = [
  "Indexed, type python: https://trinket.io/embed/python/003d561957",
  "Indexed, type python3: https://trinket.io/embed/python3/003b3f819e",
  "Repeated on purpose: https://trinket.io/embed/python/003d561957",
  "Made up, not in the index: deadbeef01",
].join("\n");

/** Said beside the paste box (Req 25.7). It is the page's only third-party request. */
export const LIVE_CHECK_NOTE =
  "Embeds are looked up in an index shipped with this page. For an embed that isn't in it, this page asks archive.org (https://archive.org/wayback/available) whether it has a capture. That request is the only third-party request this page makes. It sends the embed address and no cookies.";

/**
 * The note for a build with a fetch proxy address (Req 58.11): the same sentence, limited to the time before
 * a lesson is recovered, and one more that says where a recovered lesson's capture is asked for.
 */
export function liveCheckNote(proxyUrl: string | undefined): string {
  if (proxyUrl === undefined) return LIVE_CHECK_NOTE;
  const origin = new URL(proxyUrl).origin;
  return (
    LIVE_CHECK_NOTE.replace("is the only third-party request this page makes.", "is the only third-party request this page makes before you recover a lesson.") +
    ` To read a lesson's capture, this page asks the fetch proxy at ${origin}, which fetches it from the Internet Archive. The proxy receives the capture address and, as any server does, your IP address. If it fails, you can bring the capture by hand.`
  );
}

export interface PasteOptions {
  /** Called with the current text when the visitor asks to look for embeds. */
  onSubmit(text: string): void;
}

export interface PasteHandle {
  getText(): string;
  setText(text: string): void;
  /** Disables the submit button while a lookup runs. */
  setBusy(busy: boolean): void;
  focus(): void;
}

export function mountPaste(root: HTMLElement, options: PasteOptions): PasteHandle {
  const doc = root.ownerDocument;

  const form = doc.createElement("div");
  form.className = "panel paste-area";

  const label = doc.createElement("label");
  label.setAttribute("for", "paste-input");
  label.textContent = "Dead embed addresses, Trinket IDs, or page HTML or Markdown";

  const hint = doc.createElement("p");
  hint.className = "hint";
  hint.id = "paste-hint";
  hint.textContent =
    "For example https://trinket.io/embed/python/007ce36640, or a whole page with several embeds. Press Ctrl+Enter to look.";

  const liveNote = doc.createElement("p");
  liveNote.className = "hint";
  liveNote.id = "live-check-note";
  liveNote.textContent = liveCheckNote(PROXY_URL);

  const input = doc.createElement("textarea");
  input.id = "paste-input";
  input.rows = 8;
  input.spellcheck = false;
  input.setAttribute("aria-describedby", "paste-hint live-check-note");

  const actions = doc.createElement("div");
  actions.className = "actions";

  const submit = doc.createElement("button");
  submit.type = "button";
  submit.id = "paste-submit";
  submit.textContent = "Look for these embeds";
  submit.className = "primary";
  submit.setAttribute("aria-label", "Look for these embeds");

  const sample = doc.createElement("button");
  sample.type = "button";
  sample.id = "paste-sample";
  sample.textContent = "Fill in real example addresses";
  sample.setAttribute("aria-describedby", "sample-note");

  const sampleNote = doc.createElement("p");
  sampleNote.className = "hint";
  sampleNote.id = "sample-note";
  sampleNote.textContent =
    "This fills the box with two real embeds that are in the shipped index and one made-up ID that isn't, then looks them up. Nothing is fetched for them until you choose to recover one; then you open the capture and paste its source yourself (the steps are shown).";

  actions.append(submit, sample);
  form.append(label, hint, input, actions, sampleNote, liveNote);
  root.append(form);

  const run = (): void => options.onSubmit(input.value);
  submit.addEventListener("click", run);
  sample.addEventListener("click", () => {
    input.value = SAMPLE_TEXT;
    run();
  });
  input.addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      run();
    }
  });

  return {
    getText: () => input.value,
    setText: (text) => {
      input.value = text;
    },
    setBusy: (busy) => {
      submit.disabled = busy;
      sample.disabled = busy;
    },
    focus: () => input.focus(),
  };
}
