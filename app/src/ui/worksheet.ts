/**
 * A whole worksheet (Req 56). When the pasted text holds more than one distinct embed this shows the
 * count. When a proxy address is configured it also offers "Recover all": the recoverable embeds are
 * fetched one at a time with a pause between requests, can be cancelled, and each has its own state.
 * At the end one block maps every original embed address to its replacement, and, for HTML or
 * Markdown input, a copy of the document with the dead iframes replaced.
 *
 * Without a proxy address the action does not exist: the visitor uses each lesson's manual step.
 * All text reaches the DOM through textContent or `.value`. Nothing here keeps lesson code: the
 * block holds replacement addresses, which carry the lesson as they always did.
 */

import type { CaptureAdapter } from "../../../core/src/adapter";
import { extractLesson } from "../../../core/src/extract";
import { classifyLessonFidelity } from "../../../core/src/fidelity";
import { encodeFragment } from "../../../core/src/fragment";
import { checkIdentity } from "../../../core/src/identity";
import { documentKind, findEmbedRanges, rewriteDocument, type Replacement } from "../../../core/src/rewrite";
import { runnerPageFor } from "../../../core/src/type-support";
import type { Lesson, LookupResult } from "../../../core/src/types";
import {
  buildWorksheetBlock,
  recoverQueue,
  worksheetCountText,
  WORKSHEET_PAUSE_MS,
  type BlockEntry,
  type FetchOutcome,
  type ItemState,
} from "../../../core/src/worksheet";
import type { BatchState } from "./batch-state";
import { referenceKey } from "./batch-state";
import { formatCaptureTimestamp } from "../runner/runner-model";
import { announce } from "./live-region";
import { describeExtractionError, describeFetchError, payloadFromLesson } from "./lesson";
import { buildReplacementOffer, copyToClipboard, planReplacement, type ClipboardLike } from "./replacement";

export interface RecoveredEmbed {
  /** The lesson as read, kept in memory for the page that asked (never written anywhere). */
  lesson?: Lesson;
  /** Replacement address and iframe, when the lesson was read and the link fits. */
  offer?: { url: string; snippet: string };
  /** What to do when there is no replacement, in words. */
  note?: string;
}

/**
 * Fetches one capture through the adapter, reads it, checks it is the embed that was asked for and
 * records it in the batch state. Never throws. `ok` means the lesson was read; a read lesson can
 * still have no replacement (it can't run here, or it is over the link limit), and `embed.note` says so.
 */
export async function recoverOne(
  result: LookupResult,
  adapter: CaptureAdapter,
  state: BatchState,
  baseUrl: string,
): Promise<{ outcome: FetchOutcome; embed: RecoveredEmbed }> {
  const entry = result.entry;
  const manual = "Use the manual step on its lesson panel.";
  if (result.status !== "recoverable" || entry === undefined) {
    return { outcome: { ok: false, reason: "It has no capture to read." }, embed: { note: "no capture was found" } };
  }
  const key = referenceKey(result.reference);
  const failed = (reason: string): { outcome: FetchOutcome; embed: RecoveredEmbed } => ({
    outcome: { ok: false, reason },
    embed: { note: `${reason.replace(/\.$/, "")}; ${manual.charAt(0).toLowerCase()}${manual.slice(1)}` },
  });
  let fetched;
  try {
    fetched = await adapter.fetchCapture(entry);
  } catch (e) {
    return failed(`The proxy couldn't be reached (${e instanceof Error ? e.message : "request failed"}).`);
  }
  if (!fetched.ok) return failed(`${describeFetchError(fetched.error)}`);
  const read = extractLesson(fetched.text);
  if (!read.ok) return failed(describeExtractionError(read.error));
  const verdict = checkIdentity(result.reference.trinketId, read.lesson);
  if (verdict.kind === "mismatch") return failed(`The capture is for another embed (${verdict.pageId}), so it wasn't used.`);
  if (verdict.kind === "unmatched") return failed("The capture names no ID to compare with, so it wasn't used.");
  const payload = payloadFromLesson(entry, read.lesson);
  const plan = planReplacement(payload, false);
  state.markRecovered(key, payload, encodeFragment(payload), "matched");
  const fidelity = classifyLessonFidelity(read.lesson, { type: entry.type });
  const lesson = read.lesson;
  if (!fidelity.runOffered) {
    return { outcome: { ok: true }, embed: { lesson, note: "the lesson was read but can't run here, so there is no replacement link; its lesson panel offers the files" } };
  }
  const offer = buildReplacementOffer(baseUrl, plan.fragment, read.lesson.name, false, runnerPageFor(payload.language));
  if (!offer.ok) {
    return { outcome: { ok: true }, embed: { lesson, note: "the lesson was read but is over the link limit; its lesson panel offers the zip and the one-page download" } };
  }
  state.setReplacementUrl(key, offer.url);
  return { outcome: { ok: true }, embed: { lesson, offer: { url: offer.url, snippet: offer.snippet } } };
}

const PHASE_WORDS: Record<ItemState["phase"], string> = {
  waiting: "waiting",
  fetching: "fetching",
  read: "read",
  failed: "failed",
  skipped: "skipped",
  cancelled: "cancelled",
};

/** The words of a frame in first-run mode. */
const FRAME_WORDS: Record<ItemState["phase"], string> = {
  waiting: "no signal",
  fetching: "reading the capture",
  read: "back",
  failed: "failed",
  skipped: "skipped",
  cancelled: "cancelled",
};

export interface WorksheetOptions {
  mount: HTMLElement;
  state: BatchState;
  /** The configured proxy. Without one there is no "Recover all". */
  adapter: CaptureAdapter | undefined;
  /** Where the replacement addresses point (the page's own base address). */
  baseUrl: string;
  clipboard?: ClipboardLike | undefined;
  /**
   * The first-run mode (Req 59): no "Recover all" button (the page starts the queue), and each embed
   * is a frame that comes back (dead, reading, back, failed) instead of a line of text.
   */
  frames?: boolean;
  /** Frames mode: where the frames themselves go (the progress stays in `mount`). Default: inside `mount`. */
  listMount?: HTMLElement;
  /** Where the block and the rewritten document go. Default: inside `mount`. */
  outputMount?: HTMLElement;
  /** Called when a lesson was read, with the lesson, in the order the queue reads them. */
  onRead?(result: LookupResult, embed: RecoveredEmbed): void;
  /** Called after each embed, read or failed. `index` counts from 0. */
  onOutcome?(result: LookupResult, outcome: FetchOutcome, index: number): void;
  /** Frames mode: called when the visitor presses a frame that has come back. */
  onOpen?(result: LookupResult, embed: RecoveredEmbed): void;
  /** Test hooks. */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface Worksheet {
  /** A new lookup: the pasted text and its results. Replaces everything shown. */
  update(text: string, results: readonly LookupResult[]): void;
  /** Starts the queue, as the "Recover all" button does. */
  start(): Promise<void>;
  /** Stops after the request in hand, as "Cancel" does. */
  abort(): void;
  dispose(): void;
}

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = doc.createElement(tag);
  if (className !== undefined) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function mountWorksheet(options: WorksheetOptions): Worksheet {
  const { mount, state, adapter, baseUrl } = options;
  const doc = mount.ownerDocument;
  const clipboard = "clipboard" in options ? options.clipboard : globalThis.navigator?.clipboard;

  const heading = el(doc, "h2", undefined, "Whole worksheet");
  heading.id = options.frames === true ? "first-run-worksheet-heading" : "worksheet-heading";
  const count = el(doc, "p", "worksheet-count");
  const actions = el(doc, "p", "worksheet-actions");
  const recoverAll = el(doc, "button", undefined, "Recover all");
  recoverAll.type = "button";
  const cancel = el(doc, "button", undefined, "Cancel");
  cancel.type = "button";
  cancel.hidden = true;
  const status = el(doc, "span", "worksheet-status");
  status.setAttribute("role", "status");
  actions.append(recoverAll, doc.createTextNode(" "), cancel, doc.createTextNode(" "), status);
  const noProxy = el(doc, "p", "hint", "Open each recoverable lesson below and use its manual step. Each one brings back its own replacement link.");
  const list = el(doc, "ol", "worksheet-list");
  const output = el(doc, "div", "worksheet-output");
  output.hidden = true;
  const framesMode = options.frames === true;
  const outputHome = options.outputMount ?? mount;
  // Frames mode: the progress reads at a glance (a count and a bar), the frames sit below the result.
  const bar = el(doc, "progress", "worksheet-bar");
  bar.value = 0;
  bar.max = 1;
  bar.setAttribute("aria-label", "Lessons read");
  mount.append(heading, count, actions, noProxy);
  (framesMode ? (options.listMount ?? mount) : mount).append(list);
  outputHome.append(output);
  if (framesMode) {
    list.classList.add("worksheet-frames");
    heading.className = "visually-hidden";
    count.hidden = true;
    actions.prepend(bar, doc.createTextNode(" "));
    status.classList.add("worksheet-status-count");
  }
  actions.hidden = adapter === undefined;
  noProxy.hidden = adapter !== undefined;
  if (framesMode) {
    recoverAll.hidden = true;
    noProxy.hidden = true;
  }

  let text = "";
  let results: LookupResult[] = [];
  let controller: AbortController | null = null;
  let embeds = new Map<string, RecoveredEmbed>();
  let rows = new Map<string, HTMLElement>();
  /** Frames mode: shows the "open" button of a frame that came back. */
  let openers = new Map<string, () => void>();
  let token = 0;

  const recoverable = (): LookupResult[] => {
    const seen = new Set<string>();
    return results.filter((r) => {
      const k = referenceKey(r.reference);
      if (r.status !== "recoverable" || r.entry === undefined || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  function setRow(key: string, s: ItemState): void {
    const row = rows.get(key);
    if (row === undefined) return;
    const word = row.querySelector(".worksheet-state");
    const words = framesMode ? FRAME_WORDS : PHASE_WORDS;
    if (word !== null) word.textContent = words[s.phase] + (s.reason !== undefined && s.phase !== "cancelled" ? `: ${s.reason}` : "");
    row.dataset.state = s.phase;
  }

  function copyRow(label: string, value: string): HTMLElement {
    const box = el(doc, "div", "worksheet-box");
    const id = `${framesMode ? "first-run-" : ""}worksheet-${label.toLowerCase().replace(/[^a-z]+/g, "-")}`;
    const lab = el(doc, "label", undefined, label);
    lab.htmlFor = id;
    const area = el(doc, "textarea");
    area.id = id;
    area.readOnly = true;
    area.rows = Math.min(14, Math.max(4, value.split("\n").length));
    area.value = value;
    area.spellcheck = false;
    const button = el(doc, "button", undefined, "Copy");
    button.type = "button";
    const note = el(doc, "span", "worksheet-status");
    note.setAttribute("role", "status");
    button.addEventListener("click", () => {
      void copyToClipboard(value, clipboard).then((ok) => {
        note.textContent = ok ? `${label} copied.` : `Couldn't use the clipboard. The text is selected in the box: copy it by hand.`;
        if (!ok) area.select();
        announce(note.textContent);
      });
    });
    box.append(lab, area, button, doc.createTextNode(" "), note);
    return box;
  }

  /** The block and the rewritten document, from what has been recovered so far. */
  function showOutput(): void {
    output.replaceChildren();
    const ranges = findEmbedRanges(text);
    const seenAddress = new Set<string>();
    const entries: BlockEntry[] = [];
    const map = new Map<string, Replacement>();
    for (const r of ranges) {
      const embed = embeds.get(r.key);
      if (embed?.offer !== undefined) map.set(r.key, { url: embed.offer.url, snippet: embed.offer.snippet });
    }
    // One entry per distinct address as written, in the order they appear.
    for (const r of ranges) {
      if (seenAddress.has(r.address)) continue;
      seenAddress.add(r.address);
      const embed = embeds.get(r.key);
      if (embed?.offer !== undefined) entries.push({ address: r.address, replacementUrl: embed.offer.url, snippet: embed.offer.snippet });
      else entries.push({ address: r.address, note: embed?.note ?? "this embed has no capture, or wasn't fetched; use its lesson panel if it has one" });
    }
    // A recovered embed that was pasted as a bare ID has no address in the text: it is listed by its ID.
    const inRanges = new Set(ranges.map((r) => r.key));
    for (const r of recoverable()) {
      const k = referenceKey(r.reference);
      if (inRanges.has(k) || !embeds.has(k)) continue;
      const embed = embeds.get(k) as RecoveredEmbed;
      entries.push(embed.offer !== undefined ? { address: r.reference.trinketId, replacementUrl: embed.offer.url, snippet: embed.offer.snippet } : { address: r.reference.trinketId, note: embed.note ?? "not fetched" });
    }
    if (entries.length === 0) return;
    output.hidden = false;
    output.append(el(doc, "h3", undefined, "Your replacements"));
    output.append(el(doc, "p", "hint", "Each original embed address with the address and iframe that replace it. The lesson code is inside each replacement address, so nothing else needs to be stored."));
    output.append(copyRow("Replacements", buildWorksheetBlock(entries)));
    const kind = documentKind(text);
    if (kind !== "plain" && map.size > 0) {
      const rewritten = rewriteDocument(text, map);
      output.append(el(doc, "h3", undefined, "Your document with the dead iframes replaced"));
      const kept = rewritten.kept.length;
      output.append(
        el(
          doc,
          "p",
          "hint",
          `${rewritten.replaced} ${rewritten.replaced === 1 ? "embed was" : "embeds were"} replaced in the ${kind === "html" ? "HTML" : "Markdown"} you pasted. Everything else is as you pasted it.` +
            (kept > 0 ? ` ${kept} ${kept === 1 ? "embed was" : "embeds were"} left as they were because there is no replacement for ${kept === 1 ? "it" : "them"}; they are listed above with what to do.` : ""),
        ),
      );
      output.append(copyRow("Document", rewritten.text));
    }
  }

  async function runAll(): Promise<void> {
    if (adapter === undefined || controller !== null) return;
    const mine = ++token;
    const todo = recoverable();
    controller = new AbortController();
    recoverAll.disabled = true;
    cancel.hidden = false;
    cancel.disabled = false;
    output.hidden = true;
    output.replaceChildren();
    embeds = new Map();
    let done = 0;
    const word = framesMode ? "back" : "done";
    bar.max = Math.max(1, todo.length);
    bar.value = 0;
    status.textContent = `0 of ${todo.length} ${word}.`;
    announce(`Recovering ${todo.length} lessons, one at a time.`);
    const summary = await recoverQueue({
      items: todo.map((r) => ({ key: referenceKey(r.reference), result: r })),
      signal: controller.signal,
      pauseMs: options.pauseMs ?? WORKSHEET_PAUSE_MS,
      ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
      fetchOne: async (item) => {
        const { outcome, embed } = await recoverOne(item.result, adapter, state, baseUrl);
        if (mine === token) {
          embeds.set(item.key, embed);
          if (outcome.ok) {
            options.onRead?.(item.result, embed);
            openers.get(item.key)?.();
          }
          options.onOutcome?.(item.result, outcome, todo.indexOf(item.result));
        }
        return outcome;
      },
      onState: (item, s) => {
        if (mine !== token) return;
        setRow(item.key, s);
        if (s.phase === "read" || s.phase === "failed") {
          done += 1;
          bar.value = done;
          status.textContent = `${done} of ${todo.length} ${word}.`;
        }
      },
    });
    if (mine !== token) return;
    controller = null;
    recoverAll.disabled = false;
    cancel.hidden = true;
    const stopped = summary.stopped ? ` Cancelled: ${summary.cancelled} not asked for.` : "";
    status.textContent = `${summary.read} read, ${summary.failed} failed.${stopped}`;
    announce(status.textContent);
    showOutput();
  }

  recoverAll.addEventListener("click", () => void runAll());
  cancel.addEventListener("click", () => {
    controller?.abort();
    cancel.disabled = true;
    status.textContent = "Cancelling after the request in progress.";
    announce(status.textContent);
  });

  return {
    update(nextText, nextResults) {
      token++;
      controller?.abort();
      controller = null;
      text = nextText;
      results = [...nextResults];
      embeds = new Map();
      rows = new Map();
      openers = new Map();
      list.replaceChildren();
      output.replaceChildren();
      output.hidden = true;
      status.textContent = "";
      bar.value = 0;
      recoverAll.disabled = false;
      cancel.hidden = true;
      const distinct = new Set(results.map((r) => referenceKey(r.reference))).size;
      const todo = recoverable();
      mount.hidden = distinct < 2;
      if (distinct < 2) return;
      count.textContent = worksheetCountText(distinct, todo.length);
      recoverAll.disabled = todo.length === 0;
      for (const r of todo) {
        if (framesMode) {
          const key = referenceKey(r.reference);
          const li = el(doc, "li", "worksheet-frame");
          li.dataset.state = "idle";
          const address = el(doc, "span", "worksheet-id");
          const dead = el(doc, "s", undefined, r.reference.trinketId);
          address.append(dead);
          const day = formatCaptureTimestamp(r.entry?.newestCaptureTimestamp ?? "")?.slice(0, 10);
          const when = el(doc, "span", "worksheet-when", day !== undefined ? `capture ${day}` : "capture found");
          const word = el(doc, "span", "worksheet-state", FRAME_WORDS.waiting);
          const open = el(doc, "button", undefined, "Open");
          open.type = "button";
          open.setAttribute("aria-label", `Open lesson ${r.reference.trinketId}`);
          open.hidden = true;
          open.addEventListener("click", () => {
            const embed = embeds.get(key);
            if (embed !== undefined) options.onOpen?.(r, embed);
          });
          openers.set(key, () => {
            open.hidden = false;
            dead.replaceWith(doc.createTextNode(r.reference.trinketId));
          });
          li.append(address, when, word, open);
          list.append(li);
          rows.set(key, li);
          continue;
        }
        const li = el(doc, "li");
        const label = el(doc, "span", "worksheet-id", `${r.reference.typeSegment === "unrecognized" ? (r.reference.rawTypeSegment ?? "unrecognized") : r.reference.typeSegment} ${r.reference.trinketId}`);
        const word = el(doc, "span", "worksheet-state", PHASE_WORDS.waiting);
        li.append(label, doc.createTextNode(": "), word);
        li.dataset.state = "idle";
        word.textContent = adapter === undefined ? "recoverable, use its manual step" : "not started";
        list.append(li);
        rows.set(referenceKey(r.reference), li);
      }
    },
    start: runAll,
    abort() {
      controller?.abort();
    },
    dispose() {
      token++;
      controller?.abort();
    },
  };
}
