/**
 * Replacement panel: the Replacement_URL and Replacement_Snippet for a recovered lesson
 * (Req 7.1, 7.3-7.5, 7.8, 7.9).
 *
 * The pure helpers (URL, snippet, limit check) take plain values so tests need no DOM.
 * The snippet is shown as text for copying and contains archived data (the lesson name),
 * so every attribute value is escaped. All text reaches the DOM through textContent or
 * `.value`; no innerHTML.
 *
 * Snippet decision: the snippet carries `sandbox="allow-scripts"` (no allow-same-origin).
 * runner.html runs the lesson's code, and the teacher's page should not share an origin
 * with that code. The runner works in that sandbox (opaque origin) and reads its lesson
 * from the fragment of its own src, which an iframe src keeps.
 */

import { encodeFragment, FRAGMENT_LENGTH_LIMIT, type FragmentPayload } from "../../../core/src/fragment";
import { runnerPageFor } from "../../../core/src/type-support";
import { announce } from "./live-region";
import {
  buildHtmlStandalonePage,
  buildLessonZip,
  buildStandalonePage,
  downloadBlob,
  downloadName,
  fetchTemplate,
  tooLongText,
} from "./long-lesson";
import type { BatchState } from "./batch-state";

/* ---------- pure helpers ---------- */

export const SNIPPET_SANDBOX = "allow-scripts";
export const SNIPPET_WIDTH = "100%";
export const SNIPPET_HEIGHT = "640";
export const DEFAULT_SNIPPET_TITLE = "Archived Trinket lesson";

/** Escapes text for use inside a double-quoted HTML attribute value. */
export function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * Absolute runner URL with the fragment. `baseUrl` is normally document.baseURI, so a
 * GitHub Pages sub-path (https://user.github.io/repo/) resolves to .../repo/runner.html.
 * Any query or fragment on the base is dropped.
 */
export function buildReplacementUrl(baseUrl: string, fragment: string, page: string = "runner.html"): string {
  const url = new URL(page, baseUrl);
  url.search = "";
  url.hash = fragment.startsWith("#") ? fragment.slice(1) : fragment;
  return url.href;
}

/** Title text for the snippet: the lesson name on one line, or a default. */
export function snippetTitle(lessonName: string, demo = false): string {
  const oneLine = lessonName.replace(/\s+/g, " ").trim();
  // The demonstration is not an archived copy, so it is never called one.
  if (demo) return oneLine === "" ? "Demonstration lesson (written for this project)" : oneLine;
  return oneLine === "" ? DEFAULT_SNIPPET_TITLE : `${oneLine} (archived Trinket lesson)`;
}

/** The iframe markup as text. Every attribute value is escaped. */
export function buildSnippet(replacementUrl: string, lessonName: string, demo = false): string {
  return (
    `<iframe src="${escapeAttribute(replacementUrl)}"` +
    ` title="${escapeAttribute(snippetTitle(lessonName, demo))}"` +
    ` width="${SNIPPET_WIDTH}" height="${SNIPPET_HEIGHT}"` +
    ` sandbox="${SNIPPET_SANDBOX}" loading="lazy"></iframe>`
  );
}

export interface LengthReport {
  length: number;
  limit: number;
  withinLimit: boolean;
  text: string;
}

/** Encoded fragment length against FRAGMENT_LENGTH_LIMIT, with the sentence to show. */
export function reportLength(fragment: string, limit: number = FRAGMENT_LENGTH_LIMIT): LengthReport {
  const length = fragment.startsWith("#") ? fragment.length - 1 : fragment.length;
  const withinLimit = length <= limit;
  const text = withinLimit
    ? `Encoded length: ${length} characters. Limit: ${limit} characters.`
    : `Encoded length: ${length} characters. Limit: ${limit} characters. This lesson is over the limit, so no replacement link is offered.`;
  return { length, limit, withinLimit, text };
}

export type ReplacementOffer =
  | { ok: true; url: string; snippet: string; report: LengthReport }
  | { ok: false; report: LengthReport };

/** Builds what to offer for a fragment: URL and snippet when within the limit, otherwise only the numbers. */
export function buildReplacementOffer(baseUrl: string, fragment: string, lessonName: string, demo = false, page: string = "runner.html"): ReplacementOffer {
  const report = reportLength(fragment);
  if (!report.withinLimit) return { ok: false, report };
  const url = buildReplacementUrl(baseUrl, fragment, page);
  return { ok: true, url, snippet: buildSnippet(url, lessonName, demo), report };
}

export interface ReplacementPlan {
  /** Fragment to offer. */
  fragment: string;
  /** Payload that fragment encodes. */
  payload: FragmentPayload;
  /** True when asset addresses were left out because the full link was over the limit. */
  droppedReferences: boolean;
  /** Sentence explaining a dropped-reference fallback, or "" when nothing was dropped. */
  note: string;
}

/**
 * Chooses the payload for the Replacement_URL (Req 19.12, 19.13). The asset addresses and the
 * archived image flag are included when they fit within the limit. When they do not, the
 * note gives both lengths and the link is offered without asset addresses and with the mode off.
 */
export function planReplacement(
  payload: FragmentPayload,
  wantArchivedImages: boolean,
  limit: number = FRAGMENT_LENGTH_LIMIT,
): ReplacementPlan {
  const hasRefs = (payload.assetReferences?.length ?? 0) > 0;
  const { assetReferences: _r, archivedImageMode: _m, ...plain } = payload;
  if (!hasRefs) {
    return { fragment: encodeFragment(plain), payload: plain, droppedReferences: false, note: "" };
  }
  const full: FragmentPayload = { ...plain, assetReferences: payload.assetReferences ?? [] };
  if (wantArchivedImages) full.archivedImageMode = true;
  const fullFragment = encodeFragment(full);
  if (fullFragment.length <= limit) {
    return { fragment: fullFragment, payload: full, droppedReferences: false, note: "" };
  }
  const reduced = encodeFragment(plain);
  return {
    fragment: reduced,
    payload: plain,
    droppedReferences: true,
    note:
      `With the asset addresses the link is ${fullFragment.length} characters and the limit is ${limit} characters. ` +
      `The link below leaves the asset addresses out and has archived images off (${reduced.length} characters).`,
  };
}

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/** True when the text was placed on the clipboard. Never throws. */
export async function copyToClipboard(text: string, clipboard: ClipboardLike | undefined): Promise<boolean> {
  if (clipboard === undefined || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* ---------- DOM ---------- */

export interface ReplacementPanelOptions {
  payload: FragmentPayload;
  /** Output of encodeFragment(payload). Computed from the payload when omitted. */
  fragment?: string;
  /** Defaults to document.baseURI. */
  baseUrl?: string;
  /** Batch key of the reference, and the state to record the working URL in. */
  key: string;
  state: BatchState;
  idPrefix: string;
  /** Defaults to navigator.clipboard. */
  clipboard?: ClipboardLike | undefined;
}

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className !== undefined) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createReplacementPanel(doc: Document, options: ReplacementPanelOptions): HTMLElement {
  const { payload, key, state, idPrefix } = options;
  const baseUrl = options.baseUrl ?? doc.baseURI;
  const clipboard = "clipboard" in options ? options.clipboard : globalThis.navigator?.clipboard;

  const root = el(doc, "section", "replacement");
  const headingId = `${idPrefix}-heading`;
  root.setAttribute("aria-labelledby", headingId);
  const heading = el(doc, "h4", undefined, "Replacement for the dead embed");
  heading.id = headingId;
  root.append(heading);

  const hasRefs = (payload.assetReferences?.length ?? 0) > 0;
  let wantImages = payload.archivedImageMode === true;
  const dynamic = el(doc, "div", "replacement-body");

  if (hasRefs) {
    const row = el(doc, "p", "replacement-images");
    const box = el(doc, "input");
    box.type = "checkbox";
    box.id = `${idPrefix}-images`;
    box.checked = wantImages;
    const label = el(
      doc,
      "label",
      undefined,
      " Open the replacement with archived images on. When someone runs it, their browser then asks web.archive.org for the images this lesson uses. Off by default.",
    );
    label.setAttribute("for", box.id);
    row.append(box, label);
    box.addEventListener("change", () => {
      wantImages = box.checked;
      render();
    });
    root.append(row);
  }
  root.append(dynamic);

  function render(): void {
    dynamic.replaceChildren();
    const plan = options.fragment !== undefined && !hasRefs
      ? { fragment: options.fragment, payload, droppedReferences: false, note: "" }
      : planReplacement(payload, wantImages);
    const offer = buildReplacementOffer(baseUrl, plan.fragment, payload.name, payload.demo === true, runnerPageFor(payload.language));
    const lengthLine = el(doc, "p", "replacement-length", offer.report.text);
    dynamic.append(lengthLine);
    if (plan.note !== "") dynamic.append(el(doc, "p", "replacement-note", plan.note));

    if (!offer.ok) {
      lengthLine.setAttribute("role", "alert");
      state.setReplacementUrl(key, undefined);
      addDownloads(offer.report.length, offer.report.limit);
      return;
    }
    state.setReplacementUrl(key, offer.url);
    addFields(offer);
  }

  /** What takes the place of the link for a lesson over the limit (Req 45). */
  const addDownloads = (length: number, limit: number): void => {
    const box = el(doc, "div", "replacement-downloads");
    box.append(el(doc, "p", "replacement-note", tooLongText(length, limit)));
    const addButton = (labelText: string, work: () => Promise<string>): void => {
      const row = el(doc, "p");
      const button = el(doc, "button", undefined, labelText);
      button.type = "button";
      const status = el(doc, "span", "hint");
      status.setAttribute("role", "status");
      button.addEventListener("click", () => {
        button.disabled = true;
        status.textContent = " Working.";
        work().then(
          (done) => {
            status.textContent = ` ${done}`;
            announce(done);
            button.disabled = false;
          },
          (e: unknown) => {
            const message = e instanceof Error ? e.message : "The download could not be made.";
            status.textContent = ` ${message}`;
            announce(message);
            button.disabled = false;
          },
        );
      });
      row.append(button, status);
      box.append(row);
    };
    addButton("Download the lesson files (zip)", async () => {
      const name = downloadName(payload, "zip");
      downloadBlob(doc, buildLessonZip(payload) as BlobPart, "application/zip", name);
      return `Saved ${name}. It holds the files and a README.txt with the source of the lesson.`;
    });
    addButton("Download one page that runs the lesson (HTML)", async () => {
      const name = downloadName(payload, "html");
      // A lesson of type html needs no template: the page is the lesson's first page in a sandboxed frame.
      const page = payload.language === "html" ? buildHtmlStandalonePage(payload) : buildStandalonePage(await fetchTemplate(baseUrl), payload);
      downloadBlob(doc, page, "text/html", name);
      return `Saved ${name}. Open it from your disk or put it on your own site. It needs no server and makes no request for the lesson.`;
    });
    dynamic.append(box);
  };

  const addFields = (offer: Extract<ReplacementOffer, { ok: true }>): void => {
    const addField = (suffix: string, labelText: string, value: string, buttonText: string, rows: number): void => {
      const block = el(doc, "div", "replacement-field");
      const fieldId = `${idPrefix}-${suffix}`;
      const label = el(doc, "label", undefined, labelText);
      label.setAttribute("for", fieldId);
      const field = el(doc, "textarea", "mono");
      field.id = fieldId;
      field.readOnly = true;
      field.rows = rows;
      field.spellcheck = false;
      field.value = value;
      const button = el(doc, "button", undefined, buttonText);
      button.type = "button";
      const status = el(doc, "p", "hint");
      status.id = `${fieldId}-status`;
      status.setAttribute("role", "status");
      field.setAttribute("aria-describedby", status.id);
      button.addEventListener("click", () => {
        void copyToClipboard(value, clipboard).then((copied) => {
          let message: string;
          if (copied) {
            message = `${labelText} copied to the clipboard.`;
          } else {
            field.focus();
            field.select();
            message = `Could not use the clipboard. The ${labelText.toLowerCase()} is selected in the box above: copy it by hand.`;
          }
          status.textContent = message;
          announce(message);
        });
      });
      block.append(label, field, button, status);
      dynamic.append(block);
    };

    addField("url", "Replacement link", offer.url, "Copy the link", 3);
    addField("snippet", "Replacement iframe snippet", offer.snippet, "Copy the iframe snippet", 4);
    dynamic.append(
      el(
        doc,
        "p",
        "hint",
        `Paste the snippet where the dead iframe was. It uses sandbox="${SNIPPET_SANDBOX}" so the lesson's code cannot reach your page. The lesson is stored in the link itself, so it needs no server or account.`,
      ),
    );
  };

  render();
  return root;
}
