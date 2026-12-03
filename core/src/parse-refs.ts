import { TRINKET_ID_SOURCE } from "./ids";
import { RECOGNIZED_TYPE_SEGMENTS } from "./limits";
import type { EmbedReference, TypeSegment } from "./types";

/**
 * Finds Trinket embed references in free text (URLs, iframe/Markdown wrapping,
 * bare IDs). Pure text processing: no DOM, no network, never throws.
 *
 * Conventions:
 * - IDs are 10, 12 or 24 lowercase hex characters. Longer, shorter, or
 *   alphanumeric-flanked hex runs are not IDs.
 * - `originalUrl` is the canonical `https://trinket.io/embed/<segment>/<id>`
 *   (scheme normalized, query and fragment dropped). The capture index
 *   stores the URL used for the Wayback lookup, so the query is not needed.
 * - De-duplication key is the (type segment as written, ID) pair.
 */

// `\\?\/` also matches JSON-escaped slashes (`\/`) found in archived pages.
const SEP = String.raw`\\?\/`;
const ID = TRINKET_ID_SOURCE;
const ID_END = "(?![A-Za-z0-9_])";

const URL_ALT =
  String.raw`(?<![A-Za-z0-9.\-])` +
  String.raw`(?:[Hh][Tt][Tt][Pp][Ss]?:)?(?:\\?\/\\?\/)?(?:[Ww]{3}\.)?` +
  String.raw`[Tt][Rr][Ii][Nn][Kk][Ee][Tt]\.[Ii][Oo]${SEP}embed${SEP}` +
  String.raw`([^\s"'<>()\[\]\\/?#]+)${SEP}(${ID})${ID_END}` +
  String.raw`(?:[?#][^\s"'<>()\[\]]*)?`;

const BARE_ALT = String.raw`(?<![A-Za-z0-9_])(${ID})${ID_END}`;

const REF_PATTERN = new RegExp(`${URL_ALT}|${BARE_ALT}`, "g");

const RECOGNIZED = new Set<string>(RECOGNIZED_TYPE_SEGMENTS);

function canonicalUrl(segment: string, id: string): string {
  return `https://trinket.io/embed/${segment}/${id}`;
}

export function parseReferences(text: string): EmbedReference[] {
  try {
    if (typeof text !== "string" || text.length === 0) return [];
    const byKey = new Map<string, EmbedReference>();
    const ordered: EmbedReference[] = [];

    for (const m of text.matchAll(REF_PATTERN)) {
      let ref: EmbedReference;
      let key: string;
      if (m[2] !== undefined) {
        const segment = m[1] as string;
        const id = m[2];
        if (RECOGNIZED.has(segment)) {
          key = `t:${segment}:${id}`;
          ref = {
            trinketId: id,
            typeSegment: segment as TypeSegment,
            occurrenceCount: 1,
            originalUrl: canonicalUrl(segment, id),
          };
        } else {
          key = `u:${segment}:${id}`;
          ref = {
            trinketId: id,
            typeSegment: "unrecognized",
            rawTypeSegment: segment,
            occurrenceCount: 1,
            originalUrl: canonicalUrl(segment, id),
          };
        }
      } else if (m[3] !== undefined) {
        const id = m[3];
        key = `b::${id}`;
        ref = { trinketId: id, typeSegment: "unspecified", occurrenceCount: 1 };
      } else {
        continue;
      }
      const existing = byKey.get(key);
      if (existing) {
        existing.occurrenceCount += 1;
      } else {
        byKey.set(key, ref);
        ordered.push(ref);
      }
    }
    return ordered;
  } catch {
    return [];
  }
}

/**
 * Formats references as text that `parseReferences` reads back to an
 * equivalent list (same type segments, IDs, counts and order). Each reference
 * is written once per occurrence, one per line.
 */
export function formatReferences(refs: EmbedReference[]): string {
  const lines: string[] = [];
  for (const ref of refs) {
    let line: string;
    if (ref.typeSegment === "unspecified") {
      line = ref.trinketId;
    } else if (ref.typeSegment === "unrecognized") {
      line = canonicalUrl(ref.rawTypeSegment ?? "unrecognized", ref.trinketId);
    } else {
      line = canonicalUrl(ref.typeSegment, ref.trinketId);
    }
    const count = Math.max(1, Math.floor(ref.occurrenceCount) || 1);
    for (let i = 0; i < count; i++) lines.push(line);
  }
  return lines.join("\n");
}
