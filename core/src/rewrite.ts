/**
 * Rewriting a pasted document (Req 56.3). Pure: no DOM, no network, never throws.
 *
 * `findEmbedRanges` locates the dead embeds in a document: an `<iframe>` element whose opening tag
 * holds an embed address (the whole element is the range), or an embed address anywhere else (the
 * address is the range). `rewriteDocument` replaces the ranges that have a replacement and copies
 * every other byte as it was. An embed with no replacement stays and is reported. Rewriting the
 * output again with the same map changes nothing, because a replacement is a runner address or an
 * iframe that points at one, and neither holds an embed address.
 */

import { embedKey, findEmbedAddresses } from "./parse-refs";

export interface EmbedRange {
  /** Index of the first character to replace. */
  start: number;
  /** Index after the last character to replace. */
  end: number;
  kind: "iframe" | "address";
  /** The embed address as written (with its query). */
  address: string;
  /** `embedKey` of the embed. */
  key: string;
}

export interface Replacement {
  /** Replaces an embed address that is not inside an iframe. */
  url: string;
  /** Replaces a whole iframe element. */
  snippet: string;
}

export interface RewriteResult {
  text: string;
  /** How many ranges were replaced. */
  replaced: number;
  /** Ranges that were left as they were because the map has no replacement for their embed. */
  kept: EmbedRange[];
}

const IFRAME_RE = /<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>|<iframe\b[^>]*\/>/gi;

/** The embed ranges of `text`, in order, not overlapping. */
export function findEmbedRanges(text: string): EmbedRange[] {
  const ranges: EmbedRange[] = [];
  try {
    if (typeof text !== "string" || text.length === 0) return ranges;
    const addresses = findEmbedAddresses(text);
    if (addresses.length === 0) return ranges;
    const taken: { start: number; end: number }[] = [];
    for (const m of text.matchAll(IFRAME_RE)) {
      if (m.index === undefined) continue;
      const start = m.index;
      const end = start + m[0].length;
      const openEnd = start + (/^<iframe\b[^>]*>/i.exec(m[0])?.[0].length ?? m[0].length);
      const inside = addresses.find((a) => a.start >= start && a.end <= openEnd);
      if (inside === undefined) continue;
      ranges.push({ start, end, kind: "iframe", address: inside.text, key: embedKey(inside.segment, inside.trinketId) });
      taken.push({ start, end });
    }
    for (const a of addresses) {
      if (taken.some((t) => a.start < t.end && a.end > t.start)) continue;
      ranges.push({ start: a.start, end: a.end, kind: "address", address: a.text, key: embedKey(a.segment, a.trinketId) });
    }
    ranges.sort((x, y) => x.start - y.start);
  } catch {
    return [];
  }
  return ranges;
}

/** Replaces the ranges whose key is in `replacements`. Every other character is copied. */
export function rewriteDocument(text: string, replacements: ReadonlyMap<string, Replacement>): RewriteResult {
  const kept: EmbedRange[] = [];
  try {
    if (typeof text !== "string") return { text: "", replaced: 0, kept };
    let out = "";
    let at = 0;
    let replaced = 0;
    for (const r of findEmbedRanges(text)) {
      const rep = replacements.get(r.key);
      if (rep === undefined) {
        kept.push(r);
        continue;
      }
      out += text.slice(at, r.start) + (r.kind === "iframe" ? rep.snippet : rep.url);
      at = r.end;
      replaced += 1;
    }
    return { text: out + text.slice(at), replaced, kept };
  } catch {
    return { text: typeof text === "string" ? text : "", replaced: 0, kept };
  }
}

export type DocumentKind = "html" | "markdown" | "plain";

/** What kind of text was pasted: HTML (tags), Markdown (links, headings, lists) or plain (addresses and IDs). */
export function documentKind(text: string): DocumentKind {
  if (typeof text !== "string") return "plain";
  if (/<\/?[A-Za-z][\w-]*(?:\s[^<>]*)?>/.test(text)) return "html";
  if (/\]\(|^#{1,6}\s|^\s*[-*+]\s|^\s*\d+\.\s/m.test(text)) return "markdown";
  return "plain";
}
