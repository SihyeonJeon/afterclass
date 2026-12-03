/**
 * Paste area: a labelled textarea, a "Look for these embeds" button, Ctrl+Enter,
 * and a "Try a sample" button. All text is set with textContent / value; the DOM
 * is built with createElement so a DOM stub or jsdom can drive it.
 */

/**
 * Sample input. The IDs are fake ones from the project's own fixtures (the
 * sample index under app/public/index); 00aa000099 is in a loaded shard with no
 * entry, and deadbeef01 has no shard, so both show "not captured".
 */
export const SAMPLE_TEXT = [
  "<!-- Sample fixtures written for this project. Not real lessons. -->",
  '<iframe src="https://trinket.io/embed/python/00aa000011?toggleCode=true"></iframe>',
  '<iframe src="https://trinket.io/embed/python/22cc000033"></iframe>',
  "[Python3 example](https://trinket.io/embed/python3/55ff000066)",
  "Repeated on purpose: https://trinket.io/embed/python/00aa000011",
  "Not in the index: https://trinket.io/embed/python/00aa000099",
  "Bare ID with no shard: deadbeef01",
].join("\n");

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

  const input = doc.createElement("textarea");
  input.id = "paste-input";
  input.rows = 8;
  input.spellcheck = false;
  input.setAttribute("aria-describedby", "paste-hint");

  const actions = doc.createElement("div");
  actions.className = "actions";

  const submit = doc.createElement("button");
  submit.type = "button";
  submit.id = "paste-submit";
  submit.textContent = "Look for these embeds";
  submit.setAttribute("aria-label", "Look for these embeds");

  const sample = doc.createElement("button");
  sample.type = "button";
  sample.id = "paste-sample";
  sample.textContent = "Try a sample";
  sample.setAttribute("aria-describedby", "sample-note");

  const sampleNote = doc.createElement("p");
  sampleNote.className = "hint";
  sampleNote.id = "sample-note";
  sampleNote.textContent =
    "The sample fills the box with made-up embeds that match a small sample index. They are sample fixtures written for this project, not real lessons.";

  actions.append(submit, sample);
  form.append(label, hint, input, actions, sampleNote);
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
