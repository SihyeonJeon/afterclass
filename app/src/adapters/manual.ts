import type { CaptureAdapter, CaptureResult } from "../../../core/src/adapter";
import { MANUAL_DROP_MAX_BYTES } from "../../../core/src/limits";
import { decodeSavedPage, type Container } from "../../../core/src/saved-page";
import type { IndexEntry } from "../../../core/src/types";
import { build } from "../../../core/src/wayback-url";

/** Why a manual input was refused. The input is never executed or rendered. */
export type ManualInputError =
  | { kind: "too-large"; sizeBytes: number; limitBytes: number; message: string }
  | { kind: "empty"; message: string }
  | { kind: "read-failed"; message: string };

export type ManualInputResult =
  | { ok: true; text: string; note?: string; container?: Container }
  | { ok: false; error: ManualInputError };

export interface ManualInstructions {
  /** Wayback capture URL for the entry, for the UI to render as a link. */
  url: string;
  /** Plain-text steps for the visitor. */
  instructions: string;
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MB`;
}

/** Pure: checks a file size against MANUAL_DROP_MAX_BYTES. */
export function checkFileSize(sizeBytes: number, limit: number = MANUAL_DROP_MAX_BYTES): ManualInputResult | null {
  if (sizeBytes > limit) {
    return {
      ok: false,
      error: {
        kind: "too-large",
        sizeBytes,
        limitBytes: limit,
        message: `That file is ${formatMegabytes(sizeBytes)}. The limit is ${formatMegabytes(limit)}. Save only the capture page source, or paste the text instead.`,
      },
    };
  }
  return null;
}

/** Pure: validates pasted text. Whitespace-only input is refused. */
export function choosePastedText(text: string): ManualInputResult {
  if (text.trim().length === 0) {
    return { ok: false, error: { kind: "empty", message: "Nothing to read. Paste the page source of the capture." } };
  }
  return { ok: true, text };
}

/** Pure: of several dropped files, use the first and say so. Returns null for none. */
export function chooseDroppedFile<T extends { size: number }>(
  files: readonly T[],
): { file: T; note?: string } | null {
  const first = files[0];
  if (first === undefined) return null;
  if (files.length === 1) return { file: first };
  return { file: first, note: `${files.length} files were dropped. Only the first was used; the other ${files.length - 1} were ignored.` };
}

/** Builds the Wayback link and the instructions for one index entry. */
export function manualInstructions(entry: IndexEntry): ManualInstructions {
  const url = build(entry.newestCaptureTimestamp, entry.originalUrl);
  const instructions =
    "1. Open the archived capture in a new tab using the link. " +
    "2. Copy the page source (view source, select all, copy), or save the page as HTML. " +
    "3. Paste it into the box below, or drop or choose the saved file. " +
    `Files over ${formatMegabytes(MANUAL_DROP_MAX_BYTES)} are refused.`;
  return { url, instructions };
}

/**
 * Reads a dropped or chosen file as bytes, then as text: a saved page (`.html`), an MHTML file or a
 * Safari web archive. Nothing is executed or rendered. Size is checked before reading.
 */
export async function readDroppedFiles(files: readonly File[]): Promise<ManualInputResult> {
  const chosen = chooseDroppedFile(files);
  if (chosen === null) {
    return { ok: false, error: { kind: "empty", message: "No file was chosen." } };
  }
  const tooLarge = checkFileSize(chosen.file.size);
  if (tooLarge) return tooLarge;
  try {
    const bytes = new Uint8Array(await chosen.file.arrayBuffer());
    const page = decodeSavedPage(bytes);
    const result = choosePastedText(page.text);
    if (result.ok) return { ...result, container: page.container, ...(chosen.note !== undefined ? { note: chosen.note } : {}) };
    return result;
  } catch (e) {
    return { ok: false, error: { kind: "read-failed", message: `The file could not be read: ${e instanceof Error ? e.message : String(e)}` } };
  }
}

export interface ManualInputHandlers {
  onText(text: string, note?: string, container?: Container): void;
  onError(error: ManualInputError): void;
}

/**
 * Attaches paste and drop handling to elements supplied by the UI.
 * Uses no innerHTML; dropped content is read as text and handed to the callbacks.
 * Returns a function that removes the listeners.
 */
export function attachManualInput(
  pasteArea: HTMLTextAreaElement,
  dropTarget: HTMLElement,
  handlers: ManualInputHandlers,
): () => void {
  const deliver = (r: ManualInputResult): void => {
    if (r.ok) handlers.onText(r.text, r.note, r.container);
    else handlers.onError(r.error);
  };
  const onPaste = (ev: ClipboardEvent): void => {
    const text = ev.clipboardData?.getData("text/plain") ?? "";
    if (text.length === 0) return;
    ev.preventDefault();
    pasteArea.value = text;
    deliver(choosePastedText(text));
  };
  const onDragOver = (ev: DragEvent): void => {
    ev.preventDefault();
  };
  const onDrop = (ev: DragEvent): void => {
    ev.preventDefault();
    const files = Array.from(ev.dataTransfer?.files ?? []);
    if (files.length === 0) {
      // A dragged link or selected text carries no file. Its text goes through the same checks as a paste.
      const dropped = ev.dataTransfer?.getData("text/uri-list") || ev.dataTransfer?.getData("text/plain") || "";
      if (dropped.trim() !== "") {
        pasteArea.value = dropped;
        deliver(choosePastedText(dropped));
        return;
      }
    }
    void readDroppedFiles(files).then(deliver);
  };
  pasteArea.addEventListener("paste", onPaste);
  dropTarget.addEventListener("dragover", onDragOver);
  dropTarget.addEventListener("drop", onDrop);
  return () => {
    pasteArea.removeEventListener("paste", onPaste);
    dropTarget.removeEventListener("dragover", onDragOver);
    dropTarget.removeEventListener("drop", onDrop);
  };
}

/** Feeds a file chooser (`<input type="file">`) through the same reader as a drop. The input is cleared after each choice. */
export function attachFileChooser(input: HTMLInputElement, handlers: ManualInputHandlers): () => void {
  const onChange = (): void => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    void readDroppedFiles(files).then((r) => {
      if (r.ok) handlers.onText(r.text, r.note, r.container);
      else handlers.onError(r.error);
    });
  };
  input.addEventListener("change", onChange);
  return () => input.removeEventListener("change", onChange);
}

/**
 * Manual adapter. It never calls fetch: fetchCapture resolves once the UI
 * calls submit() with text from the paste area or a dropped file.
 */
export class ManualAdapter implements CaptureAdapter {
  readonly kind = "manual" as const;
  private pending: ((r: CaptureResult) => void) | null = null;

  fetchCapture(_entry: IndexEntry): Promise<CaptureResult> {
    this.pending?.({ ok: false, error: { kind: "not-found", message: "Replaced by a newer manual request." } });
    return new Promise<CaptureResult>((resolve) => {
      this.pending = resolve;
    });
  }

  /** Supplies capture text. Returns false when no request is waiting. */
  submit(text: string): boolean {
    const resolve = this.pending;
    if (resolve === null) return false;
    this.pending = null;
    resolve({ ok: true, text });
    return true;
  }

  /** Abandons a waiting request, e.g. when the visitor closes the panel. */
  cancel(): void {
    const resolve = this.pending;
    this.pending = null;
    resolve?.({ ok: false, error: { kind: "not-found", message: "No capture was supplied." } });
  }
}
