/**
 * Assembling an HTML lesson (Requirement 49). Pure: no DOM, no network, no Node-only APIs.
 *
 * A lesson of type `html` holds several files. `assembleHtml` takes one of its pages and returns
 * one page of text in which every sibling is resolved: style sheets and scripts are put inline,
 * images and other resources become the lesson's own data or an empty image, links to other pages of
 * the lesson are marked, and anything that points at the outside is left as it is and reported. The
 * policy that decides what the page may request lives in `htmlFramePolicy`.
 *
 * The page is read by a small tokenizer, not by a DOM, so the same code scans a lesson for the
 * class the lesson panel shows and builds the page the frame shows. The tokenizer never throws:
 * text it cannot read as a tag is copied as text. Nothing here runs or renders the lesson.
 */

import { unescapeHtmlEntities } from "./extract";
import type { AssetReference, LessonFile } from "./types";

/** A transparent 1x1 GIF. It takes the place of an image that is not shown. */
export const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export const ARCHIVE_IMAGE_ORIGIN = "https://web.archive.org";

/** Kinds of reference to an external host, in the words the lesson view uses. */
export type HostKind = "image" | "script" | "style sheet" | "frame" | "media" | "font" | "text in a script";

export interface HostRef {
  /** `http` or `https`, then the host and the port when there is one. The text a policy names. */
  origin: string;
  /** Host and port as the visitor reads them. */
  host: string;
  kinds: HostKind[];
}

export interface HtmlAssembly {
  /** The name of the page that was assembled, or null when the lesson has no `.html` file. */
  page: string | null;
  /** The assembled page, beginning with `<!doctype html>`. Empty when `page` is null. */
  html: string;
  /** External hosts the page refers to (not links that lead out). */
  hosts: HostRef[];
  /** Asset names the page needs, in the order first seen. */
  assetsUsed: string[];
  /** Files the page refers to that the lesson does not have. */
  missing: string[];
  /** Every `.html` file of the lesson. */
  pages: string[];
  /** Addresses and names of links that were made inert. */
  linksOut: string[];
  /** Sentences about what was left out or changed. */
  notes: string[];
}

export interface AssembleOptions {
  /** The lesson's assets (name and address). Used to tell an image from a missing file. */
  assetRefs?: readonly AssetReference[];
  /** Asset name to the address of an archived image that loaded. Absent names show the empty image. */
  assetUrls?: ReadonlyMap<string, string>;
}

/** Name of the bridge message protocol between the lesson page and `html-runner.html`. */
export const FRAME_PROTOCOL = "afterclass-lesson-frame";
export const FRAME_PROTOCOL_VERSION = 1;

/* ------------------------------------------------------------------------- *
 * Names
 * ------------------------------------------------------------------------- */

export function isHtmlName(name: string): boolean {
  return /\.html?$/i.test(name);
}

function baseName(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? name;
}

function dirOf(name: string): string {
  const i = name.lastIndexOf("/");
  return i < 0 ? "" : name.slice(0, i);
}

/** The page to show: `index.html`, else the first `.html` file that holds text, else the first `.html` file. */
export function chooseHtmlPage(files: readonly LessonFile[]): string | null {
  const html = files.filter((f) => typeof f?.name === "string" && isHtmlName(f.name));
  if (html.length === 0) return null;
  const index = html.find((f) => f.name.toLowerCase() === "index.html") ?? html.find((f) => baseName(f.name).toLowerCase() === "index.html");
  if (index !== undefined) return index.name;
  return (html.find((f) => typeof f.content === "string" && f.content.trim() !== "") ?? html[0]!).name;
}

/**
 * A reference as a path inside the lesson: no query or fragment, percent escapes decoded, `./` and a
 * leading `/` removed, `../` resolved against the page's directory. Null when it climbs out of the lesson.
 */
export function normalizeRef(value: string, fromDir: string): string | null {
  let v = value.split("#")[0]!.split("?")[0]!;
  try {
    v = decodeURIComponent(v);
  } catch {
    // keep it as written
  }
  v = v.replace(/\\/g, "/");
  const absolute = v.startsWith("/");
  const parts = (absolute ? v : fromDir === "" ? v : `${fromDir}/${v}`).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "" || p === ".") continue;
    if (p === "..") {
      if (out.length === 0) return null;
      out.pop();
    } else out.push(p);
  }
  return out.length === 0 ? null : out.join("/");
}

function matchByName<T>(items: readonly T[], nameOf: (t: T) => string, norm: string): T | undefined {
  const lower = norm.toLowerCase();
  const base = baseName(norm);
  const lowerBase = base.toLowerCase();
  return (
    items.find((t) => nameOf(t) === norm) ??
    items.find((t) => nameOf(t).toLowerCase() === lower) ??
    items.find((t) => baseName(nameOf(t)) === base) ??
    items.find((t) => baseName(nameOf(t)).toLowerCase() === lowerBase)
  );
}

/* ------------------------------------------------------------------------- *
 * Hosts
 * ------------------------------------------------------------------------- */

const NAMESPACE_RE = /^https?:\/\/www\.w3\.org\/(?:1998|1999|2000)\//i;
const FONT_EXT_RE = /\.(?:woff2?|ttf|otf|eot)$/i;

/** The origin record for an address that names a host, or null for anything else. */
export function originOf(address: string): { origin: string; host: string } | null {
  const text = address.trim();
  if (NAMESPACE_RE.test(text)) return null;
  const m = /^(?:(https?):)?\/\/([^\s/?#\\@]+)(?:[/?#\\]|$)/i.exec(text);
  if (m === null) return null;
  const scheme = (m[1] ?? "https").toLowerCase();
  const host = m[2]!.toLowerCase();
  if (!/^[a-z0-9.-]+(?::\d{1,5})?$/.test(host) || host.startsWith(".")) return null;
  return { origin: `${scheme}://${host}`, host };
}

/* ------------------------------------------------------------------------- *
 * The tokenizer
 * ------------------------------------------------------------------------- */

interface Attr {
  name: string;
  /** Value as written, entities not decoded. Null for an attribute without a value. */
  value: string | null;
}

interface Tag {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Attr[];
  /** Index just after the `>`. */
  end: number;
}

const WS = /\s/;

/** Reads a tag that starts at `src[i] === "<"`. Null when it is not a tag or is never closed. Linear in the tag's length. */
function readTag(src: string, i: number): Tag | null {
  const n = src.length;
  let p = i + 1;
  let closing = false;
  if (src[p] === "/") {
    closing = true;
    p++;
  }
  const nameStart = p;
  if (!/[a-zA-Z]/.test(src[p] ?? "")) return null;
  while (p < n && /[a-zA-Z0-9:_-]/.test(src[p]!)) p++;
  const name = src.slice(nameStart, p).toLowerCase();
  const attrs: Attr[] = [];
  let selfClosing = false;
  for (;;) {
    while (p < n && (WS.test(src[p]!) || src[p] === "/")) {
      if (src[p] === "/") selfClosing = src[p + 1] === ">";
      p++;
    }
    if (p >= n) return null;
    if (src[p] === ">") return { name, closing, selfClosing, attrs, end: p + 1 };
    const aStart = p;
    while (p < n && !WS.test(src[p]!) && src[p] !== "=" && src[p] !== ">" && !(src[p] === "/" && src[p + 1] === ">")) p++;
    if (p === aStart) {
      // a stray "=" or quote: skip one character so the loop moves on
      p++;
      continue;
    }
    const attrName = src.slice(aStart, p).toLowerCase();
    let q = p;
    while (q < n && WS.test(src[q]!)) q++;
    if (src[q] === "=") {
      q++;
      while (q < n && WS.test(src[q]!)) q++;
      const quote = src[q];
      if (quote === '"' || quote === "'") {
        const close = src.indexOf(quote, q + 1);
        if (close < 0) return null;
        attrs.push({ name: attrName, value: src.slice(q + 1, close) });
        p = close + 1;
      } else {
        const vStart = q;
        while (q < n && !WS.test(src[q]!) && src[q] !== ">") q++;
        attrs.push({ name: attrName, value: src.slice(vStart, q) });
        p = q;
      }
    } else {
      attrs.push({ name: attrName, value: null });
    }
  }
}

const RAW_TEXT = new Set(["script", "style", "textarea", "title"]);

/** Text made into an attribute value as written: `&` and `"` as entities. */
function escapeAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
}

function serialize(tag: Pick<Tag, "name" | "attrs" | "selfClosing">): string {
  const attrs = tag.attrs
    // A value is held as written in the page (entities kept), so only a quote needs care.
    .map((a) => (a.value === null ? ` ${a.name}` : ` ${a.name}="${a.value.replace(/"/g, "&quot;")}"`))
    .join("");
  return `<${tag.name}${attrs}${tag.selfClosing ? " /" : ""}>`;
}

function getAttr(tag: Pick<Tag, "attrs">, name: string): string | null | undefined {
  return tag.attrs.find((a) => a.name === name)?.value;
}

function withoutAttrs(tag: Tag, ...names: string[]): Attr[] {
  return tag.attrs.filter((a) => !names.includes(a.name));
}

/** Index of the end tag of a raw-text element at or after `from`, or -1. */
function findRawEnd(src: string, name: string, from: number): number {
  const re = new RegExp(`</${name}(?=[\\s/>])`, "ig");
  re.lastIndex = from;
  const m = re.exec(src);
  return m === null ? -1 : m.index;
}

/* ------------------------------------------------------------------------- *
 * The bridge: the one script that is not the lesson's
 * ------------------------------------------------------------------------- */

/**
 * Sent first in every page. It turns a click on a marked link into a message to the page that holds the
 * frame, and does nothing else: no request, no storage, no change to the lesson.
 */
// The end tag and the comment opener are built from parts: the Python runner's bundle holds this module, and
// the one-page download of that runner refuses a script text that has either of them written out.
const LT = String.fromCharCode(60);
const SCRIPT_END = `${LT}/script>`;
export const BRIDGE_SCRIPT =
  `<script>(function(){var P=${JSON.stringify(FRAME_PROTOCOL)};function s(m){m.protocol=P;m.version=${FRAME_PROTOCOL_VERSION};parent.postMessage(m,"*")}` +
  `document.addEventListener("click",function(e){var t=e.target;while(t&&t.nodeType===1){var a=t.getAttribute("data-afterclass-page");` +
  `var b=t.getAttribute("data-afterclass-link");if(a!==null||b!==null){e.preventDefault();if(a!==null)s({type:"page-link",name:a});else s({type:"link-out",url:b});return}` +
  `t=t.parentNode}},true)})();${SCRIPT_END}`;

/* ------------------------------------------------------------------------- *
 * Assembly
 * ------------------------------------------------------------------------- */

type Ref =
  | { kind: "keep" }
  | { kind: "external"; origin: string; host: string; address: string }
  | { kind: "file"; file: LessonFile }
  | { kind: "asset"; name: string }
  | { kind: "missing"; name: string };

const TEXT_MIME: Record<string, string> = {
  svg: "image/svg+xml",
  css: "text/css",
  js: "text/javascript",
  html: "text/html",
  htm: "text/html",
  txt: "text/plain",
  json: "application/json",
};

function extOf(name: string): string {
  const m = /\.([A-Za-z0-9]+)$/.exec(name);
  return m === null ? "" : m[1]!.toLowerCase();
}

function dataUriOfFile(file: LessonFile): string {
  const mime = TEXT_MIME[extOf(file.name)];
  if (mime === undefined) return BLANK_IMAGE;
  return `data:${mime};charset=utf-8,${encodeURIComponent(file.content)}`;
}

function escapeScriptText(text: string): string {
  return text.replace(/<\/(script)/gi, "<\\/$1").replace(new RegExp(`${LT}!--`, "g"), `${LT}\\!--`);
}

function escapeStyleText(text: string): string {
  return text.replace(/<\/(style)/gi, "<\\/$1");
}

class Assembler {
  readonly files: readonly LessonFile[];
  readonly assetRefs: readonly AssetReference[];
  readonly assetUrls: ReadonlyMap<string, string>;
  readonly hosts = new Map<string, HostRef>();
  readonly assetsUsed: string[] = [];
  readonly missing: string[] = [];
  readonly linksOut: string[] = [];
  readonly notes: string[] = [];
  readonly pages: string[];
  private deferred: string[] = [];

  constructor(files: readonly LessonFile[], options: AssembleOptions) {
    this.files = files.filter((f) => f !== null && typeof f === "object" && typeof f.name === "string" && typeof f.content === "string");
    this.assetRefs = options.assetRefs ?? [];
    this.assetUrls = options.assetUrls ?? new Map();
    this.pages = this.files.filter((f) => isHtmlName(f.name)).map((f) => f.name);
  }

  private note(text: string): void {
    if (!this.notes.includes(text)) this.notes.push(text);
  }

  private noteMissing(name: string): void {
    if (!this.missing.includes(name)) this.missing.push(name);
  }

  private noteAsset(name: string): void {
    if (!this.assetsUsed.includes(name)) this.assetsUsed.push(name);
  }

  private noteHost(address: string, kind: HostKind): void {
    const o = originOf(address);
    if (o === null) return;
    const have = this.hosts.get(o.origin);
    if (have === undefined) this.hosts.set(o.origin, { origin: o.origin, host: o.host, kinds: [kind] });
    else if (!have.kinds.includes(kind)) have.kinds.push(kind);
  }

  noteLinkOut(text: string): void {
    if (!this.linksOut.includes(text)) this.linksOut.push(text);
  }

  /** Names every address of the form `http(s)://host` in a script's text. */
  scanScriptText(text: string): void {
    for (const m of text.matchAll(/https?:\/\/[^\s"'`<>)\\]+/gi)) this.noteHost(m[0], "text in a script");
  }

  resolve(raw: string, fromDir: string): Ref {
    const value = unescapeHtmlEntities(raw).trim();
    if (value === "" || value.startsWith("#")) return { kind: "keep" };
    const asset = this.assetRefs.find((a) => a.url !== "" && a.url === value);
    if (asset !== undefined) return { kind: "asset", name: asset.name };
    const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(value);
    if (scheme !== null) {
      const s = scheme[1]!.toLowerCase();
      if (s === "http" || s === "https") {
        const o = originOf(value);
        return o === null ? { kind: "keep" } : { kind: "external", origin: o.origin, host: o.host, address: value };
      }
      return { kind: "keep" };
    }
    if (value.startsWith("//")) {
      const o = originOf(value);
      return o === null ? { kind: "keep" } : { kind: "external", origin: o.origin, host: o.host, address: value };
    }
    const norm = normalizeRef(value, fromDir);
    if (norm === null) return value.split("#")[0]!.split("?")[0] === "" ? { kind: "keep" } : { kind: "missing", name: value };
    const file = matchByName(this.files, (f) => f.name, norm);
    if (file !== undefined) return { kind: "file", file };
    const ref = matchByName(this.assetRefs, (a) => a.name, norm);
    if (ref !== undefined) return { kind: "asset", name: ref.name };
    return { kind: "missing", name: norm };
  }

  /** A resource address, rewritten for the page. Never throws. */
  mapResource(raw: string, kind: HostKind, fromDir: string): string {
    const ref = this.resolve(raw, fromDir);
    switch (ref.kind) {
      case "keep":
        return raw;
      case "external":
        this.noteHost(ref.address, kind === "image" && FONT_EXT_RE.test(ref.address.split(/[?#]/)[0]!) ? "font" : kind);
        return raw;
      case "file":
        return dataUriOfFile(ref.file);
      case "asset": {
        this.noteAsset(ref.name);
        return this.assetUrls.get(ref.name) ?? BLANK_IMAGE;
      }
      case "missing":
        this.noteMissing(ref.name);
        return BLANK_IMAGE;
    }
  }

  /** `url(...)` and `@import` in a style sheet's text. */
  rewriteCss(css: string, fromDir: string, depth: number): string {
    const withImports = css.replace(
      /@import\s+(?:url\(\s*)?(?:"([^"]*)"|'([^']*)'|([^\s;)]+))\s*\)?[^;]*;?/gi,
      (whole: string, a: string | undefined, b: string | undefined, c: string | undefined) => {
        const target = a ?? b ?? c ?? "";
        const ref = this.resolve(target, fromDir);
        if (ref.kind === "file" && depth < 5 && extOf(ref.file.name) === "css") {
          return this.rewriteCss(ref.file.content, dirOf(ref.file.name), depth + 1);
        }
        if (ref.kind === "external") {
          this.noteHost(ref.address, "style sheet");
          return whole;
        }
        if (ref.kind === "missing") this.noteMissing(ref.name);
        return ref.kind === "keep" ? whole : "";
      },
    );
    return withImports.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s][^)]*?))\s*\)/gi, (whole: string, a?: string, b?: string, c?: string) => {
      const target = (a ?? b ?? c ?? "").trim();
      if (target === "") return whole;
      const out = this.mapResource(target, "image", fromDir);
      return out === target ? whole : `url("${out.replace(/["\\\n]/g, (ch) => `\\${ch === "\n" ? "a " : ch}`)}")`;
    });
  }

  private mapSrcset(value: string, fromDir: string): string {
    return value
      .split(",")
      .map((part) => {
        const t = part.trim();
        if (t === "" || t.startsWith("data:")) return t;
        const sp = t.search(/\s/);
        const url = sp < 0 ? t : t.slice(0, sp);
        const rest = sp < 0 ? "" : t.slice(sp);
        return `${this.mapResource(url, "image", fromDir)}${rest}`;
      })
      .join(", ");
  }

  /** Rewrites the attributes of a start tag that name a resource. Returns the new attribute list. */
  private rewriteAttrs(tag: Tag, fromDir: string): Attr[] {
    const kindByTag: Record<string, HostKind> = {
      img: "image", source: "image", video: "media", audio: "media", track: "media",
      input: "image", embed: "frame", object: "frame", iframe: "frame", frame: "frame",
      image: "image", use: "image", body: "image", table: "image", td: "image", th: "image", tr: "image",
    };
    return tag.attrs.map((a): Attr => {
      if (a.value === null) return a;
      if (a.name === "style") return { name: a.name, value: escapeAttr(this.rewriteCss(unescapeHtmlEntities(a.value), fromDir, 0)) };
      const kind = kindByTag[tag.name];
      if (kind === undefined) return a;
      if (tag.name === "iframe" || tag.name === "frame") {
        if (a.name !== "src") return a;
        const ref = this.resolve(a.value, fromDir);
        if (ref.kind === "file" || ref.kind === "asset") {
          this.note("An iframe that shows one of the lesson's own files isn't shown.");
          return { name: "src", value: "about:blank" };
        }
        if (ref.kind === "missing") {
          this.noteMissing(ref.name);
          return { name: "src", value: "about:blank" };
        }
        if (ref.kind === "external") this.noteHost(ref.address, "frame");
        return a;
      }
      const isSrc = a.name === "src" || a.name === "poster" || a.name === "background" || a.name === "data";
      const isHref = (a.name === "href" || a.name === "xlink:href") && (tag.name === "image" || tag.name === "use");
      if (a.name === "srcset") return { name: a.name, value: escapeAttr(this.mapSrcset(unescapeHtmlEntities(a.value), fromDir)) };
      if (!isSrc && !isHref) return a;
      const k: HostKind = a.name === "poster" || a.name === "background" ? "image" : kind;
      const out = this.mapResource(a.value, k, fromDir);
      return out === a.value ? a : { name: a.name, value: escapeAttr(out) };
    });
  }

  private anchor(tag: Tag, fromDir: string): Attr[] {
    const href = getAttr(tag, "href");
    if (href === undefined || href === null) return tag.attrs;
    const value = unescapeHtmlEntities(href).trim();
    if (value === "" || value.startsWith("#") || /^(?:mailto|tel|javascript):/i.test(value)) return tag.attrs;
    const ref = this.resolve(value, fromDir);
    const rest = withoutAttrs(tag, "href", "target", "ping", "download");
    if (ref.kind === "keep") return tag.attrs;
    if (ref.kind === "file" && isHtmlName(ref.file.name)) {
      return [...rest, { name: "href", value: "#" }, { name: "data-afterclass-page", value: escapeAttr(ref.file.name) }];
    }
    if (ref.kind === "missing") this.noteMissing(ref.name);
    const shown = ref.kind === "external" ? ref.address : ref.kind === "file" ? ref.file.name : ref.kind === "asset" ? ref.name : value;
    this.noteLinkOut(shown);
    return [...rest, { name: "href", value: "#" }, { name: "data-afterclass-link", value: escapeAttr(shown) }];
  }

  /** Assembles one page. */
  page(name: string): string {
    const file = this.files.find((f) => f.name === name);
    if (file === undefined) return "";
    const src = file.content;
    const pageDir = dirOf(file.name);
    const out: string[] = [];
    // A page that already holds the bridge (an assembled page, assembled again) gets no second one.
    let bridgeDone = src.includes(BRIDGE_SCRIPT);
    let bodyClosed = false;
    const emitBridge = (): void => {
      if (!bridgeDone) out.push(BRIDGE_SCRIPT);
      bridgeDone = true;
    };
    const n = src.length;
    let i = 0;
    while (i < n) {
      const lt = src.indexOf("<", i);
      if (lt < 0) {
        out.push(src.slice(i));
        break;
      }
      if (lt > i) out.push(src.slice(i, lt));
      i = lt;
      if (src.startsWith(`${LT}!--`, i)) {
        const e = src.indexOf("-->", i + 4);
        const end = e < 0 ? n : e + 3;
        out.push(src.slice(i, end));
        i = end;
        continue;
      }
      if (src[i + 1] === "!" || src[i + 1] === "?") {
        const e = src.indexOf(">", i);
        const end = e < 0 ? n : e + 1;
        // The page is written under the doctype this function adds, so the lesson's own is dropped.
        if (/^<!doctype/i.test(src.slice(i, end))) {
          i = end;
          while (i < n && out.length === 0 && WS.test(src[i]!)) i++;
          continue;
        }
        out.push(src.slice(i, end));
        i = end;
        continue;
      }
      const tag = readTag(src, i);
      if (tag === null) {
        out.push("<");
        i++;
        continue;
      }
      const original = src.slice(i, tag.end);
      i = tag.end;

      if (tag.closing) {
        if (tag.name === "body" && !bodyClosed) {
          bodyClosed = true;
          out.push(...this.deferred);
          this.deferred = [];
        }
        out.push(original);
        continue;
      }

      if (tag.name === "head") {
        out.push(original);
        emitBridge();
        continue;
      }
      if (tag.name === "body") emitBridge();

      if (tag.name === "base") continue;
      if (tag.name === "meta") {
        const equiv = (getAttr(tag, "http-equiv") ?? "").toLowerCase();
        if (equiv === "refresh") {
          this.note("A meta refresh in the page was removed, because it would send the frame to another address.");
          continue;
        }
        out.push(original);
        continue;
      }

      if (tag.name === "link") {
        const rel = (getAttr(tag, "rel") ?? "").toLowerCase().split(/\s+/);
        const href = getAttr(tag, "href");
        if (!rel.includes("stylesheet") || href === null || href === undefined) continue; // other links are not kept
        const ref = this.resolve(href, pageDir);
        if (ref.kind === "file") {
          const media = getAttr(tag, "media");
          const css = this.rewriteCss(ref.file.content, dirOf(ref.file.name), 0);
          out.push(`<style${media != null ? ` media="${media.replace(/"/g, "&quot;")}"` : ""}>${escapeStyleText(css)}</style>`);
        } else if (ref.kind === "external") {
          this.noteHost(ref.address, "style sheet");
          out.push(original);
        } else if (ref.kind === "missing") this.noteMissing(ref.name);
        continue;
      }

      if (RAW_TEXT.has(tag.name) && !tag.selfClosing) {
        const rawEnd = findRawEnd(src, tag.name, i);
        const body = rawEnd < 0 ? src.slice(i) : src.slice(i, rawEnd);
        let afterEnd = rawEnd;
        if (rawEnd >= 0) {
          const closeTag = readTag(src, rawEnd);
          afterEnd = closeTag === null ? rawEnd + tag.name.length + 2 : closeTag.end;
        } else afterEnd = n;
        const closing = rawEnd < 0 ? `</${tag.name}>` : src.slice(rawEnd, afterEnd);
        i = afterEnd;

        if (tag.name === "script") {
          const srcAttr = getAttr(tag, "src");
          if (srcAttr !== undefined && srcAttr !== null) {
            const ref = this.resolve(srcAttr, pageDir);
            if (ref.kind === "file") {
              this.scanScriptText(ref.file.content);
              const isModule = (getAttr(tag, "type") ?? "").toLowerCase() === "module";
              const defers = getAttr(tag, "defer") !== undefined && !isModule;
              const attrs = withoutAttrs(tag, "src", "defer", "async", "integrity", "crossorigin");
              const text = `${serialize({ name: "script", attrs, selfClosing: false })}${escapeScriptText(ref.file.content)}</script>`;
              if (defers && !bodyClosed) this.deferred.push(text);
              else out.push(text);
            } else if (ref.kind === "external") {
              this.noteHost(ref.address, "script");
              out.push(original, body, closing);
            } else if (ref.kind === "missing") {
              this.noteMissing(ref.name);
            } else out.push(original, body, closing);
            continue;
          }
          this.scanScriptText(body);
          out.push(original, body, closing);
          continue;
        }
        if (tag.name === "style") {
          out.push(original, escapeStyleText(this.rewriteCss(body, pageDir, 0)), closing);
          continue;
        }
        // textarea and title: text, copied as it is
        out.push(this.changed(tag, original, pageDir), body, closing);
        continue;
      }

      if (tag.name === "a" || tag.name === "area") {
        const attrs = this.anchor(tag, pageDir);
        out.push(attrs === tag.attrs ? original : serialize({ name: tag.name, attrs, selfClosing: tag.selfClosing }));
        continue;
      }

      out.push(this.changed(tag, original, pageDir));
    }
    if (!bridgeDone) out.unshift(BRIDGE_SCRIPT);
    out.push(...this.deferred);
    this.deferred = [];
    return `<!doctype html>\n${out.join("")}`;
  }

  private changed(tag: Tag, original: string, pageDir: string): string {
    const attrs = this.rewriteAttrs(tag, pageDir);
    const same = attrs.length === tag.attrs.length && attrs.every((a, k) => a === tag.attrs[k]);
    return same ? original : serialize({ name: tag.name, attrs, selfClosing: tag.selfClosing });
  }
}

/**
 * Assembles one page of the lesson. `page` defaults to `chooseHtmlPage(files)`. Never throws: on an
 * error inside, the result is an empty page with a note.
 */
export function assembleHtml(files: readonly LessonFile[], page?: string, options: AssembleOptions = {}): HtmlAssembly {
  const empty: HtmlAssembly = { page: null, html: "", hosts: [], assetsUsed: [], missing: [], pages: [], linksOut: [], notes: [] };
  try {
    const list = Array.isArray(files) ? files : [];
    const a = new Assembler(list, options);
    const chosen = page !== undefined && a.pages.includes(page) ? page : chooseHtmlPage(a.files);
    if (chosen === null) return { ...empty, pages: a.pages };
    const html = a.page(chosen);
    return {
      page: chosen,
      html,
      hosts: [...a.hosts.values()].map((h) => ({ ...h, kinds: [...h.kinds].sort() })).sort((x, y) => (x.origin < y.origin ? -1 : 1)),
      assetsUsed: a.assetsUsed,
      missing: a.missing,
      pages: a.pages,
      linksOut: a.linksOut,
      notes: a.notes,
    };
  } catch {
    return { ...empty, notes: ["The page could not be read, so nothing is shown."] };
  }
}

/* ------------------------------------------------------------------------- *
 * The policy
 * ------------------------------------------------------------------------- */

const ORIGIN_RE = /^https?:\/\/[a-z0-9.-]+(?::\d{1,5})?$/;

/** The origins of a list that are `http` or `https` origins, lower case, without duplicates, in sorted order. */
export function validOrigins(origins: readonly string[]): string[] {
  const out = new Set<string>();
  for (const o of origins) {
    if (typeof o !== "string") continue;
    const t = o.trim().toLowerCase();
    if (ORIGIN_RE.test(t) && !/^https?:\/\/\./.test(t)) out.add(t);
  }
  return [...out].sort();
}

export interface PolicyOptions {
  /** Origins the visitor allowed, one by one. */
  origins?: readonly string[];
  /** True while archived images are on and at least one loaded. */
  archiveImages?: boolean;
}

/**
 * The Content-Security-Policy for the lesson page. With no options it allows no request at all: the
 * page's own scripts and styles run, images are the page's own data. Each origin is named in the
 * directives that make a request; `'unsafe-eval'` appears only in `script-src`.
 */
export function htmlFramePolicy(options: PolicyOptions = {}): string {
  const origins = validOrigins(options.origins ?? []);
  const list = origins.join(" ");
  const join = (...parts: string[]): string => parts.filter((p) => p !== "").join(" ");
  const directives = [
    "default-src 'none'",
    join("script-src", "'unsafe-inline'", "'unsafe-eval'", list),
    join("style-src", "'unsafe-inline'", list),
    join("img-src", "data:", list, options.archiveImages === true ? ARCHIVE_IMAGE_ORIGIN : ""),
    join("font-src", "data:", list),
    join("media-src", "data:", list),
    join("connect-src", list === "" ? "'none'" : list),
    join("frame-src", list === "" ? "'none'" : list),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ];
  return directives.join("; ");
}

/** Address used by the frame to check that its policy is applied. The name ends in `.invalid`, which never resolves. */
export const POLICY_PROBE_ADDRESS = "https://csp-probe.invalid/probe.gif";

/* ------------------------------------------------------------------------- *
 * The whole lesson
 * ------------------------------------------------------------------------- */

export interface HtmlScan {
  /** Every `.html` file of the lesson. */
  pages: string[];
  /** The page shown first, or null when the lesson has no `.html` file. */
  firstPage: string | null;
  /** True when every `.html` file holds only whitespace. */
  allEmpty: boolean;
  hosts: HostRef[];
  assetsUsed: string[];
  missing: string[];
  linksOut: string[];
  notes: string[];
}

const MAX_SCANNED_PAGES = 50;

/** What the pages of a lesson refer to, together. The lesson panel and the runner page both read this. */
export function scanHtmlLesson(files: readonly LessonFile[], assetRefs: readonly AssetReference[] = []): HtmlScan {
  const list = (Array.isArray(files) ? files : []).filter((f) => f !== null && typeof f === "object" && typeof f.name === "string" && typeof f.content === "string");
  const pages = list.filter((f) => isHtmlName(f.name)).map((f) => f.name);
  const scan: HtmlScan = {
    pages,
    firstPage: chooseHtmlPage(list),
    allEmpty: pages.length > 0 && list.filter((f) => isHtmlName(f.name)).every((f) => f.content.trim() === ""),
    hosts: [],
    assetsUsed: [],
    missing: [],
    linksOut: [],
    notes: [],
  };
  const hosts = new Map<string, HostRef>();
  const add = (into: string[], items: readonly string[]): void => {
    for (const x of items) if (!into.includes(x)) into.push(x);
  };
  for (const page of pages.slice(0, MAX_SCANNED_PAGES)) {
    const a = assembleHtml(list, page, { assetRefs });
    add(scan.assetsUsed, a.assetsUsed);
    add(scan.missing, a.missing);
    add(scan.linksOut, a.linksOut);
    add(scan.notes, a.notes);
    for (const h of a.hosts) {
      const have = hosts.get(h.origin);
      if (have === undefined) hosts.set(h.origin, { ...h, kinds: [...h.kinds] });
      else for (const k of h.kinds) if (!have.kinds.includes(k)) have.kinds.push(k);
    }
  }
  scan.hosts = [...hosts.values()].map((h) => ({ ...h, kinds: [...h.kinds].sort() })).sort((x, y) => (x.origin < y.origin ? -1 : 1));
  return scan;
}
