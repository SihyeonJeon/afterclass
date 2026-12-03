/**
 * Handing a capture page from the archive tab to this app without a server: a bookmarklet that the
 * visitor adds once. Clicked on the capture page (which is on `web.archive.org`, so reading the
 * page there is same-origin), it compresses the page text and opens this app with the text in the
 * URL fragment: `<app address>#capture=<base64url(raw deflate(UTF-8))>`.
 *
 * Why this works where `fetch` from the app does not is written in `docs/adapter-contract.md`.
 * The fragment is untrusted text: `decodeHandoff` bounds the input and the output and returns a
 * typed error. Pure; no DOM, no network. Never throws.
 */

import { deflateSync, Inflate, strFromU8, strToU8 } from "fflate";
import { MANUAL_DROP_MAX_BYTES } from "./limits";
import { PRODUCT_NAME } from "./product";

export const HANDOFF_KEY = "capture=";

/** Longest fragment the app reads, in characters. Browsers accept about 2 million characters of URL. */
export const MAX_HANDOFF_FRAGMENT_CHARS = 1_500_000;

/** Largest page text the app inflates a fragment to. The same limit as a dropped file. */
export const MAX_HANDOFF_TEXT_BYTES = MANUAL_DROP_MAX_BYTES;

export type HandoffError =
  | { kind: "not-handoff" }
  | { kind: "too-long"; limit: number }
  | { kind: "bad-base64url" }
  | { kind: "inflate-failed" }
  | { kind: "too-large"; limit: number };

export type HandoffResult = { ok: true; text: string } | { ok: false; error: HandoffError };

function toBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  try {
    const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** The fragment the bookmarklet writes, made here for tests and for the app's own checks. */
export function encodeHandoff(text: string): string {
  return `${HANDOFF_KEY}${toBase64Url(deflateSync(strToU8(text)))}`;
}

/** Reads `capture=...` (with or without a leading `#`). */
export function decodeHandoff(fragment: string): HandoffResult {
  try {
    const raw = String(fragment).replace(/^#/, "");
    if (!raw.startsWith(HANDOFF_KEY)) return { ok: false, error: { kind: "not-handoff" } };
    const data = raw.slice(HANDOFF_KEY.length);
    if (data.length > MAX_HANDOFF_FRAGMENT_CHARS) return { ok: false, error: { kind: "too-long", limit: MAX_HANDOFF_FRAGMENT_CHARS } };
    const bytes = fromBase64Url(data);
    if (bytes === null) return { ok: false, error: { kind: "bad-base64url" } };
    const chunks: Uint8Array[] = [];
    let total = 0;
    let tooLarge = false;
    try {
      const inflate = new Inflate((chunk) => {
        total += chunk.length;
        if (total > MAX_HANDOFF_TEXT_BYTES) {
          tooLarge = true;
          throw new RangeError("too large");
        }
        chunks.push(chunk);
      });
      inflate.push(bytes, true);
    } catch {
      if (tooLarge) return { ok: false, error: { kind: "too-large", limit: MAX_HANDOFF_TEXT_BYTES } };
      return { ok: false, error: { kind: "inflate-failed" } };
    }
    if (total === 0) return { ok: false, error: { kind: "inflate-failed" } };
    const all = new Uint8Array(total);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    return { ok: true, text: strFromU8(all) };
  } catch {
    return { ok: false, error: { kind: "inflate-failed" } };
  }
}

/** One plain sentence per error, for the page that reads the fragment. */
export function describeHandoffError(error: HandoffError): string {
  switch (error.kind) {
    case "not-handoff":
      return "That address has no capture in it.";
    case "too-long":
      return "The bookmark sent more text than this page reads. Use the paste or drop route for this capture.";
    case "bad-base64url":
    case "inflate-failed":
      return "The text the bookmark sent couldn't be unpacked. Use the paste or drop route for this capture.";
    case "too-large":
      return "The text the bookmark sent is larger than this page reads. Use the paste or drop route for this capture.";
  }
}

/**
 * The bookmarklet's code for an app address. It runs on the capture page, so `fetch(location.href)`
 * is same-origin. It reads the page's own text, checks that it names `trinketObject`, compresses it
 * with the browser's `CompressionStream("deflate-raw")`, and opens `appUrl` with the text in the
 * fragment. It contains no data, makes no other request, and opens only `appUrl`.
 */
export function bookmarkletSource(appUrl: string): string {
  const u = new URL(appUrl);
  const app = `${u.origin}${u.pathname}`;
  const N = PRODUCT_NAME;
  return [
    "(async()=>{",
    "try{",
    `var A=${JSON.stringify(app)};`,
    `if(location.hostname!=='web.archive.org'){alert('${N}: click this bookmark on the capture page at web.archive.org.');return}`,
    `if(typeof CompressionStream!=='function'){alert('${N}: this browser cannot compress the page. Copy the page source and paste it into ${N} instead.');return}`,
    "var s=await(await fetch(location.href,{credentials:'omit'})).text();",
    `if(!/trinketObject\\s*=\\s*\\{/.test(s)){alert('${N}: this page holds no lesson. Open the capture link from ${N} and click the bookmark there.');return}`,
    "var b=new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());",
    "var t='';for(var i=0;i<b.length;i+=8192)t+=String.fromCharCode.apply(null,b.subarray(i,i+8192));",
    "var d=btoa(t).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');",
    `if(d.length>${MAX_HANDOFF_FRAGMENT_CHARS}){alert('${N}: this page is too large to send. Copy the page source and paste it into ${N} instead.');return}`,
    `var u=A+'#${HANDOFF_KEY}'+d;`,
    "if(!window.open(u,'_blank'))location.href=u",
    `}catch(e){alert('${N} could not read this page: '+(e&&e.message?e.message:e))}`,
    "})()",
  ].join("");
}

/** The `javascript:` address to drag to the bookmarks bar. */
export function bookmarkletUrl(appUrl: string): string {
  return `javascript:${encodeURIComponent(bookmarkletSource(appUrl))}`;
}
