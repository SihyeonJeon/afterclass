/**
 * Reading what browsers save. A visitor can drop a page saved from the capture link instead of
 * copying its source. This module turns the bytes of such a file into the page text that
 * `extractLesson` reads. Text only: nothing is evaluated, rendered or injected. Pure; no DOM, no
 * network. Never throws.
 *
 * Formats (what each browser's "save" produces is recorded in `docs/adapter-contract.md`):
 * - HTML, from "HTML only" or "complete" saves and from view-source copies: plain text, read as is.
 * - MHTML (Chrome and Edge "single file" saves, Chrome for Android "Download page"): a MIME
 *   `multipart/related` message; the HTML part is quoted-printable or base64 encoded.
 * - Web archive (Safari): an Apple property list, binary (`bplist00`) or XML, holding the page
 *   bytes in `WebResourceData`.
 */

export type Container = "text" | "mhtml" | "webarchive";

export interface SavedPage {
  /** The page text to extract from. */
  text: string;
  container: Container;
}

const MARKER = "trinketObject";

/** Decode bytes as UTF-8 without throwing; bad sequences become U+FFFD. */
function utf8(bytes: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
}

function decodeWith(bytes: Uint8Array, charset: string | undefined): string {
  if (charset !== undefined && !/^utf-?8$/i.test(charset)) {
    try {
      return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(bytes);
    } catch {
      // unknown label: fall back to UTF-8
    }
  }
  return utf8(bytes);
}

/** Quoted-printable (RFC 2045) to bytes. A bad escape is kept as written. */
export function decodeQuotedPrintable(text: string): Uint8Array {
  const out: number[] = [];
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const ch = text.charCodeAt(i);
    if (ch !== 0x3d) {
      out.push(ch & 0xff);
      continue;
    }
    // "=" then line break: soft break, dropped
    if (text[i + 1] === "\n") {
      i += 1;
      continue;
    }
    if (text[i + 1] === "\r" && text[i + 2] === "\n") {
      i += 2;
      continue;
    }
    const hex = text.slice(i + 1, i + 3);
    if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
      out.push(parseInt(hex, 16));
      i += 2;
    } else {
      out.push(0x3d);
    }
  }
  return Uint8Array.from(out);
}

/** Base64 to bytes; whitespace is ignored and bad input gives an empty result. */
export function decodeBase64(text: string): Uint8Array {
  try {
    const clean = text.replace(/[^A-Za-z0-9+/=_-]/g, "").replace(/-/g, "+").replace(/_/g, "/");
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return new Uint8Array(0);
  }
}

interface MimePart {
  headers: Map<string, string>;
  body: string;
}

/** Splits `Name: value` header lines (with folded continuation lines) from the body. */
function parseMimePart(raw: string): MimePart {
  const match = /\r?\n\r?\n/.exec(raw);
  const headText = match === null ? raw : raw.slice(0, match.index);
  const body = match === null ? "" : raw.slice(match.index + match[0].length);
  const headers = new Map<string, string>();
  const unfolded = headText.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) headers.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());
  }
  return { headers, body };
}

function boundaryOf(contentType: string | undefined): string | undefined {
  if (contentType === undefined) return undefined;
  const m = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  return m?.[1] ?? m?.[2];
}

function charsetOf(contentType: string | undefined): string | undefined {
  const m = /charset\s*=\s*"?([A-Za-z0-9_.:-]+)"?/i.exec(contentType ?? "");
  return m?.[1];
}

/** True when the text opens like a MIME message that holds several parts. */
export function looksLikeMhtml(text: string): boolean {
  const head = text.slice(0, 4096);
  return /^\s*[A-Za-z][A-Za-z-]*:/.test(head) && /^MIME-Version:/im.test(head) && /boundary\s*=/i.test(head) && /multipart\//i.test(head);
}

/** The text of each decoded part whose type is `text/*`, in file order. */
export function mhtmlTextParts(text: string): string[] {
  const top = parseMimePart(text);
  const boundary = boundaryOf(top.headers.get("content-type"));
  if (boundary === undefined) return [];
  const out: string[] = [];
  const pieces = top.body.split(`--${boundary}`);
  // pieces[0] is the preamble; the piece that starts with "--" is the closing delimiter.
  for (const piece of pieces.slice(1)) {
    if (piece.startsWith("--")) break;
    const part = parseMimePart(piece.replace(/^\r?\n/, ""));
    const type = part.headers.get("content-type") ?? "text/plain";
    if (!/^text\//i.test(type.trim())) continue;
    const cte = (part.headers.get("content-transfer-encoding") ?? "7bit").trim().toLowerCase();
    const charset = charsetOf(type);
    if (cte === "quoted-printable") out.push(decodeWith(decodeQuotedPrintable(part.body), charset));
    else if (cte === "base64") out.push(decodeWith(decodeBase64(part.body), charset));
    else out.push(part.body);
  }
  return out;
}

/** Page text from an MHTML message: the first text part that holds the lesson object, else the first text part. */
export function readMhtml(text: string): string | undefined {
  const parts = mhtmlTextParts(text);
  return parts.find((p) => p.includes(MARKER)) ?? parts[0];
}

/** All `<data>` values of an XML property list, decoded from base64 to text. */
function xmlPlistData(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/<data>([\s\S]*?)<\/data>/g)) out.push(utf8(decodeBase64(m[1] ?? "")));
  return out;
}

function startsWith(bytes: Uint8Array, ascii: string): boolean {
  if (bytes.length < ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) if (bytes[i] !== ascii.charCodeAt(i)) return false;
  return true;
}

/**
 * Turns pasted text or the bytes of a dropped file into page text. Recognizes MHTML and web archive
 * files by content, not by file name. Anything else is read as text as it is.
 */
export function decodeSavedPage(input: string | Uint8Array): SavedPage {
  try {
    if (typeof input !== "string") {
      if (startsWith(input, "bplist00")) {
        // Safari stores the page bytes in the property list unchanged, so the object is readable as text.
        return { text: utf8(input), container: "webarchive" };
      }
      return decodeSavedPage(utf8(input));
    }
    if (/^\s*<\?xml[\s\S]{0,400}<plist/.test(input.slice(0, 1000)) && input.includes("WebMainResource")) {
      const datas = xmlPlistData(input);
      const text = datas.find((d) => d.includes(MARKER)) ?? datas[0];
      if (text !== undefined) return { text, container: "webarchive" };
    }
    if (looksLikeMhtml(input)) {
      const text = readMhtml(input);
      if (text !== undefined) return { text, container: "mhtml" };
    }
    return { text: input, container: "text" };
  } catch {
    return { text: typeof input === "string" ? input : "", container: "text" };
  }
}

/** Test helpers: write a page as the files browsers produce. */
export const savedPageWriters = {
  /** MHTML as Blink writes it: one quoted-printable HTML part, then a small image part in base64. */
  mhtml(html: string, location: string, encoding: "quoted-printable" | "base64" = "quoted-printable"): string {
    const boundary = "----MultipartBoundary--fixture----";
    const bytes = new TextEncoder().encode(html);
    let body: string;
    if (encoding === "base64") {
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      body = (btoa(bin).match(/.{1,76}/g) ?? []).join("\r\n");
    } else {
      // Every byte outside printable ASCII, "=" and line ends is escaped; lines are cut at 76 with a soft break.
      let line = "";
      const lines: string[] = [];
      const push = (s: string): void => {
        if (line.length + s.length > 75) {
          lines.push(`${line}=`);
          line = "";
        }
        line += s;
      };
      for (const b of bytes) {
        if (b === 0x0a) {
          lines.push(line);
          line = "";
        } else if (b === 0x0d) {
          push("=0D");
        } else if (b === 0x3d || b < 0x20 || b > 0x7e) {
          push(`=${b.toString(16).toUpperCase().padStart(2, "0")}`);
        } else {
          push(String.fromCharCode(b));
        }
      }
      lines.push(line);
      body = lines.join("\r\n");
    }
    return [
      "From: <Saved by Blink>",
      `Snapshot-Content-Location: ${location}`,
      "Subject: fixture",
      "MIME-Version: 1.0",
      "Content-Type: multipart/related;",
      '\ttype="text/html";',
      `\tboundary="${boundary}"`,
      "",
      `--${boundary}`,
      "Content-Type: text/html",
      `Content-Transfer-Encoding: ${encoding}`,
      `Content-Location: ${location}`,
      "",
      body,
      "",
      `--${boundary}`,
      "Content-Type: image/gif",
      "Content-Transfer-Encoding: base64",
      "Content-Location: https://fixture.invalid/pixel.gif",
      "",
      "R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==",
      "",
      `--${boundary}--`,
      "",
    ].join("\r\n");
  },

  /** A Safari web archive as an XML property list. */
  webarchiveXml(html: string, location: string): string {
    const bytes = new TextEncoder().encode(html);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const b64 = (btoa(bin).match(/.{1,68}/g) ?? []).join("\n\t\t\t");
    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
      '<plist version="1.0">',
      "<dict>",
      "\t<key>WebMainResource</key>",
      "\t<dict>",
      "\t\t<key>WebResourceData</key>",
      `\t\t<data>\n\t\t\t${b64}\n\t\t</data>`,
      "\t\t<key>WebResourceFrameName</key>",
      "\t\t<string></string>",
      "\t\t<key>WebResourceMIMEType</key>",
      "\t\t<string>text/html</string>",
      "\t\t<key>WebResourceTextEncodingName</key>",
      "\t\t<string>UTF-8</string>",
      "\t\t<key>WebResourceURL</key>",
      `\t\t<string>${location}</string>`,
      "\t</dict>",
      "</dict>",
      "</plist>",
      "",
    ].join("\n");
  },

  /** A binary property list (`bplist00`) with the same keys, written by hand so a real parser can read it. */
  webarchiveBinary(html: string, location: string): Uint8Array {
    const data = new TextEncoder().encode(html);
    const url = new TextEncoder().encode(location);
    const objects: number[][] = [];
    const lenHeader = (marker: number, n: number): number[] => {
      if (n < 15) return [marker | n];
      // 0x1N where N = 2 means a 4-byte integer follows
      return [marker | 0xf, 0x12, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    };
    const str = (s: string): number[] => [...lenHeader(0x50, s.length), ...new TextEncoder().encode(s)];
    // Object table: 0 root dict, 1 "WebMainResource", 2 inner dict, 3 "WebResourceData", 4 data,
    // 5 "WebResourceURL", 6 url string.
    objects.push([0xd1, 1, 2]);
    objects.push(str("WebMainResource"));
    objects.push([0xd2, 3, 5, 4, 6]);
    objects.push(str("WebResourceData"));
    objects.push([...lenHeader(0x40, data.length), ...data]);
    objects.push(str("WebResourceURL"));
    objects.push([...lenHeader(0x50, url.length), ...url]);
    const header = [...new TextEncoder().encode("bplist00")];
    const body: number[] = [];
    const offsets: number[] = [];
    for (const o of objects) {
      offsets.push(header.length + body.length);
      body.push(...o);
    }
    const tableStart = header.length + body.length;
    const offsetSize = 4;
    const table: number[] = [];
    for (const off of offsets) table.push((off >>> 24) & 255, (off >>> 16) & 255, (off >>> 8) & 255, off & 255);
    const trailer = [0, 0, 0, 0, 0, 0, offsetSize === 4 ? 4 : 1, 1, 0, 0, 0, 0, 0, 0, 0, objects.length, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, (tableStart >>> 24) & 255, (tableStart >>> 16) & 255, (tableStart >>> 8) & 255, tableStart & 255];
    return Uint8Array.from([...header, ...body, ...table, ...trailer]);
  },
};
