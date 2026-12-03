/**
 * A way back for a lesson that does not fit a link (Req 45).
 *
 * Two downloads, built in the visitor's browser from the lesson already in memory:
 *  - a zip with the lesson's files and a README.txt that carries the provenance statement;
 *  - one self-contained HTML page: the Runner, both engines and this one lesson, made from the
 *    template that `scripts/build-standalone.ts` writes at build time.
 *
 * Nothing here executes lesson code or puts lesson text in the DOM. File names are archived
 * data, so they are made safe before they become zip entry names.
 */

import { zipSync, strToU8 } from "fflate";
import { encodeFragment, FRAGMENT_LENGTH_LIMIT, type FragmentPayload } from "../../../core/src/fragment";
import { assembleHtml, htmlFramePolicy } from "../../../core/src/html-lesson";
import { PRODUCT_NAME } from "../../../core/src/product";
import { provenanceFor } from "../runner/runner-model";

/** Where the build writes the template, relative to the page's base address. */
export const STANDALONE_TEMPLATE_PATH = "standalone/template.html";
/** The text in the template that the fragment replaces. It appears once, inside a non-executing script block. */
export const FRAGMENT_PLACEHOLDER = "__AFTERCLASS_FRAGMENT__";
/** The comment in the template that the provenance replaces. */
export const PROVENANCE_PLACEHOLDER = "<!--AFTERCLASS_PROVENANCE-->";
export const README_NAME = "README.txt";

const MAX_NAME_LENGTH = 100;

/**
 * Entry names for the zip: the last path segment only, no control characters, never empty,
 * `.` or `..`, never the README's name, and no two alike (case-insensitive, so unzipping on a
 * case-insensitive disk cannot overwrite one with another). Same length as the input.
 */
export function safeEntryNames(names: readonly string[]): string[] {
  const used = new Set<string>([README_NAME.toLowerCase()]);
  return names.map((raw) => {
    const segment = raw.split(/[\\/]/).pop() ?? "";
    // eslint-disable-next-line no-control-regex
    let base = segment.replace(/[\u0000-\u001f\u007f]/g, "").trim();
    if (base === "" || base === "." || base === "..") base = "file";
    if (base.length > MAX_NAME_LENGTH) base = base.slice(0, MAX_NAME_LENGTH);
    const dot = base.lastIndexOf(".");
    const stem = dot > 0 ? base.slice(0, dot) : base;
    const ext = dot > 0 ? base.slice(dot) : "";
    let candidate = base;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem}-${n}${ext}`;
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/** README.txt for the zip: the Runner's provenance statement and the capture address. */
export function readmeText(payload: FragmentPayload): string {
  const prov = provenanceFor(payload);
  const title = payload.name.replace(/\s+/g, " ").trim();
  const lines = [title !== "" ? title : "Archived lesson", "", prov.text];
  if (payload.demo !== true) {
    lines.push(prov.url !== null ? `Wayback Machine: ${prov.url}` : "The capture address isn't valid, so no Wayback link is given.");
    lines.push(`Original embed address: ${payload.originalUrl}`);
    if (payload.lastUpdated !== undefined) lines.push(`Last updated on Trinket, as recorded: ${payload.lastUpdated}`);
  }
  lines.push(
    "",
    `Lesson type: ${payload.language}. These are the lesson's files as archived. The program was written by its original author.`,
    "Running them anywhere else can give different results from Trinket's, and some lessons need images or modules that are no longer available.",
    "",
    `Made by ${PRODUCT_NAME}. The page download from the same screen runs this lesson in a browser.`,
    "",
  );
  return lines.join("\n");
}

/** The zip as bytes: each lesson file under a safe name, and README.txt. */
export function buildLessonZip(payload: FragmentPayload): Uint8Array {
  const names = safeEntryNames(payload.files.map((f) => f.name));
  const entries: Record<string, Uint8Array> = {};
  payload.files.forEach((f, i) => {
    entries[names[i]!] = strToU8(f.content);
  });
  entries[README_NAME] = strToU8(readmeText(payload));
  return zipSync(entries, { level: 6 });
}

/** HTML comment text that cannot end the comment early. */
function commentSafe(text: string): string {
  return text.replace(/--+/g, "-").replace(/>/g, "&gt;");
}

/**
 * The standalone page: the template with this lesson's fragment in the one place that holds it.
 * Throws a RangeError when the template is not the expected shape, so a wrong file is never
 * offered as a download.
 */
export function buildStandalonePage(template: string, payload: FragmentPayload): string {
  const parts = template.split(FRAGMENT_PLACEHOLDER);
  if (parts.length !== 2) throw new RangeError("The page template is not the expected shape.");
  const fragment = encodeFragment(payload);
  const prov = provenanceFor(payload);
  const note = commentSafe(
    `${prov.text}${prov.url !== null ? ` Wayback Machine: ${prov.url}` : ""}`,
  );
  const withFragment = parts[0] + fragment + parts[1];
  return withFragment.split(PROVENANCE_PLACEHOLDER).join(`<!-- ${note} -->`);
}

function escapeText(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/**
 * The one-page download of a lesson of type `html` (Req 49.9): a page that holds the lesson's first
 * page in a sandboxed frame (`allow-scripts` only, opaque origin) under the policy that allows no
 * request. The frame is a `srcdoc` document, so it takes the policy of this page, which is the
 * policy of `htmlFramePolicy()` with no origin. Archived images are off and no host is allowed. The
 * page has no script of its own. Links between the lesson's pages and links out are not followed.
 */
export function buildHtmlStandalonePage(payload: FragmentPayload): string {
  const prov = provenanceFor(payload);
  const assembly = assembleHtml(payload.files, undefined, { assetRefs: payload.assetReferences ?? [] });
  const title = payload.name.replace(/\s+/g, " ").trim() || "Archived lesson";
  const where = assembly.page === null ? "The lesson has no page to show." : `This shows the lesson's page ${assembly.page}.`;
  const facts = [
    prov.text,
    prov.url !== null ? `Wayback Machine: ${prov.url}` : "",
    where,
    "The page runs in a sandboxed frame and makes no network request. Images that Trinket hosted are not included, and links in the page are not followed.",
    `Made by ${PRODUCT_NAME}.`,
  ].filter((t) => t !== "");
  return (
    `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n` +
    `<meta http-equiv="Content-Security-Policy" content="${escapeText(htmlFramePolicy())}">\n` +
    `<meta name="referrer" content="no-referrer">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n` +
    `<title>${escapeText(title)} (archived copy)</title>\n` +
    `<style>body{font:1rem/1.5 system-ui,sans-serif;margin:1rem;color:#111;background:#fff}iframe{width:100%;height:32rem;border:1px solid #666}.note{color:#333;max-width:48rem}</style>\n` +
    `</head>\n<body>\n<h1>${escapeText(title)}</h1>\n` +
    facts.map((t) => `<p class="note">${escapeText(t)}</p>\n`).join("") +
    `<iframe sandbox="allow-scripts" title="${escapeText(title)}" srcdoc="${escapeText(assembly.html)}"></iframe>\n</body>\n</html>\n`
  );
}

/** File name for a download: the lesson name as a short slug, then the extension. */
export function downloadName(payload: FragmentPayload, extension: string): string {
  const slug = payload.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug !== "" ? slug : "lesson"}.${extension}`;
}

export const LONG_LESSON_REASON =
  "Why there is no link: the link holds the whole lesson, and a link this long may be cut when it is pasted into mail, chat or a course page. " +
  "The lesson itself is intact and runs on this page. Two downloads give it back to you.";

export function tooLongText(length: number, limit: number = FRAGMENT_LENGTH_LIMIT): string {
  return `The encoded lesson is ${length} characters and a link holds at most ${limit}. ${LONG_LESSON_REASON}`;
}

/** Fetches the build's template. Rejects with a readable Error when it is missing. */
export async function fetchTemplate(baseUrl: string, fetcher: typeof fetch = fetch): Promise<string> {
  const url = new URL(STANDALONE_TEMPLATE_PATH, baseUrl).href;
  let res: Response;
  try {
    res = await fetcher(url);
  } catch {
    throw new Error("The page template could not be loaded, so the single page cannot be made here.");
  }
  if (!res.ok) throw new Error("The page template is missing from this copy of the site, so the single page cannot be made here.");
  return res.text();
}

/** Starts a browser download of the bytes. */
export function downloadBlob(doc: Document, data: BlobPart, type: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = doc.createElement("a");
  a.href = url;
  a.download = filename;
  a.hidden = true;
  doc.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
