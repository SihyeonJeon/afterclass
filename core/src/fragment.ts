import { deflateSync, inflateSync, strFromU8, strToU8 } from "fflate";
import type { AssetReference, LessonFile } from "./types";

/**
 * Fragment codec (scheme version 1):
 * JSON -> UTF-8 -> raw deflate -> base64url (no padding), prefixed with '1'.
 * Lone surrogates are replaced with U+FFFD before encoding (documented lossy step).
 */

export interface FragmentPayload {
  files: LessonFile[];
  name: string;
  language: string;
  lastUpdated?: string;
  captureTimestamp: string;
  originalUrl: string;
  /**
   * Names of Trinket-hosted assets (never fetched). Optional; absent when there are none.
   * At most MAX_ASSET_NAMES names of at most MAX_ASSET_NAME_LENGTH characters are carried.
   */
  assetNames?: string[];
  /** Number of asset names dropped by the cap (only present when > 0). */
  assetsOmitted?: number;
  /**
   * Asset names with the asset URLs as written in the capture, for the opt-in archived image
   * mode (Req 19). Absent means none. At most MAX_ASSET_REFERENCES entries; a name over
   * MAX_ASSET_REFERENCE_FIELD_LENGTH or an address over MAX_ASSET_REFERENCE_URL_LENGTH code
   * points drops the entry (a cut URL would name a different file). Addresses of the known real
   * shape are written compactly and read back exactly.
   */
  assetReferences?: AssetReference[];
  /** True when the sender chose to load archived images. Absent means false. */
  archivedImageMode?: boolean;
  /**
   * True for the demonstration lesson written for this project (Req 30.2). The Runner then says
   * the lesson is a demonstration and not an archived copy, and shows no archive link. Absent means false.
   */
  demo?: boolean;
}

export type FragmentDecodeError =
  | { kind: "bad-version" }
  | { kind: "bad-base64url" }
  | { kind: "inflate-failed" }
  | { kind: "bad-json" }
  | { kind: "invalid-shape"; field?: string };

export type FragmentDecodeResult =
  | { ok: true; payload: FragmentPayload }
  | { ok: false; error: FragmentDecodeError };

/**
 * Maximum encoded fragment length (version character plus base64url text), in characters.
 * Chosen conservatively; see docs/fragment-encoding.md. Browser ceilings there are unverified.
 */
export const FRAGMENT_LENGTH_LIMIT = 8000;

/**
 * Upper bound on the inflated JSON size (decompression-bomb guard). A fragment within the
 * URL length limit cannot legitimately inflate to anywhere near this.
 */
export const MAX_INFLATED_BYTES = 4 * 1024 * 1024;

/** Asset-name caps for the fragment. Names beyond the count are dropped and counted in assetsOmitted. */
export const MAX_ASSET_NAMES = 40;
/** Longer names are truncated to this many code points. */
export const MAX_ASSET_NAME_LENGTH = 100;

/**
 * Asset reference caps (Req 19.9, 19.12, 28.1). A real lesson has 21 assets and every real
 * address seen is 133 characters, so the address limit sits well above that. An address over the
 * limit is dropped, never cut (a cut address names a different file).
 */
export const MAX_ASSET_REFERENCES = 40;
/** Longest asset name carried, in code points. */
export const MAX_ASSET_REFERENCE_FIELD_LENGTH = 100;
/** Longest asset address carried, in code points. */
export const MAX_ASSET_REFERENCE_URL_LENGTH = 300;

const KNOWN_ASSET_PREFIX = "https://trinket.io/proxy/https://trinket-user-assets.trinket.io/";
/**
 * The address shape every real capture seen so far uses: two hex runs joined by a hyphen, then an
 * extension. The report that named this shape said 40 + 40 hex characters and 133 characters in
 * all; those two figures disagree (40 + 40 gives 149, 32 + 32 gives 133), so the run length is
 * accepted from 8 to 64 rather than assumed.
 */
const KNOWN_ASSET_RE = /^https:\/\/trinket\.io\/proxy\/https:\/\/trinket-user-assets\.trinket\.io\/([0-9a-f]{8,64}-[0-9a-f]{8,64})\.([a-z0-9]{1,5})$/;

/** Wire form of one reference: compact for the known shape, full otherwise. */
type WireReference = { name: string; url: string } | { name: string; k: string; e: string };

function toWire(r: AssetReference): WireReference {
  const m = KNOWN_ASSET_RE.exec(r.url);
  return m ? { name: r.name, k: m[1]!, e: m[2]! } : { name: r.name, url: r.url };
}

const VERSION_CHAR = "1";
const B64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const B64URL_LOOKUP: Int16Array = (() => {
  const t = new Int16Array(128).fill(-1);
  for (let i = 0; i < B64URL_ALPHABET.length; i++) {
    t[B64URL_ALPHABET.charCodeAt(i)] = i;
  }
  return t;
})();

function base64urlEncode(bytes: Uint8Array): string {
  let out = "";
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out +=
      B64URL_ALPHABET[(n >> 18) & 63]! +
      B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]! +
      B64URL_ALPHABET[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64URL_ALPHABET[(n >> 18) & 63]! + B64URL_ALPHABET[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out +=
      B64URL_ALPHABET[(n >> 18) & 63]! +
      B64URL_ALPHABET[(n >> 12) & 63]! +
      B64URL_ALPHABET[(n >> 6) & 63]!;
  }
  return out;
}

/** Returns null on any character outside the alphabet or an impossible length. */
function base64urlDecode(text: string): Uint8Array | null {
  if (text.length % 4 === 1) return null;
  const vals = new Array<number>(text.length);
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    const v = c < 128 ? B64URL_LOOKUP[c]! : -1;
    if (v < 0) return null;
    vals[i] = v;
  }
  const out = new Uint8Array(Math.floor((text.length * 3) / 4));
  let o = 0;
  let i = 0;
  for (; i + 3 < vals.length; i += 4) {
    const n = (vals[i]! << 18) | (vals[i + 1]! << 12) | (vals[i + 2]! << 6) | vals[i + 3]!;
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
    out[o++] = n & 255;
  }
  const rest = vals.length - i;
  if (rest === 2) {
    const n = (vals[i]! << 18) | (vals[i + 1]! << 12);
    out[o++] = (n >> 16) & 255;
  } else if (rest === 3) {
    const n = (vals[i]! << 18) | (vals[i + 1]! << 12) | (vals[i + 2]! << 6);
    out[o++] = (n >> 16) & 255;
    out[o++] = (n >> 8) & 255;
  }
  return out;
}

/** Replace unpaired surrogates with U+FFFD. */
function wellFormed(s: string): string {
  let out = "";
  let last = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
      if (d >= 0xdc00 && d <= 0xdfff) {
        i++;
        continue;
      }
    } else if (c < 0xdc00 || c > 0xdfff) {
      continue;
    }
    out += s.slice(last, i) + "\uFFFD";
    last = i + 1;
  }
  return last === 0 ? s : out + s.slice(last);
}

function str(v: unknown): string {
  return typeof v === "string" ? wellFormed(v) : "";
}

/** Cap names: truncate each to MAX_ASSET_NAME_LENGTH code points, keep the first MAX_ASSET_NAMES. */
function capAssets(names: readonly string[], alreadyOmitted: number): { names: string[]; omitted: number } {
  const kept = names.slice(0, MAX_ASSET_NAMES).map((n) => {
    const cps = Array.from(wellFormed(n));
    return cps.length > MAX_ASSET_NAME_LENGTH ? cps.slice(0, MAX_ASSET_NAME_LENGTH).join("") : cps.join("");
  });
  return { names: kept, omitted: alreadyOmitted + Math.max(0, names.length - MAX_ASSET_NAMES) };
}

/** Keep at most MAX_ASSET_REFERENCES well-formed entries whose fields fit; drop the rest. */
function capReferences(refs: readonly AssetReference[]): AssetReference[] {
  const out: AssetReference[] = [];
  for (const r of refs) {
    if (out.length >= MAX_ASSET_REFERENCES) break;
    const name = wellFormed(r.name);
    const url = wellFormed(r.url);
    if (Array.from(name).length > MAX_ASSET_REFERENCE_FIELD_LENGTH) continue;
    if (Array.from(url).length > MAX_ASSET_REFERENCE_URL_LENGTH) continue;
    out.push({ name, url });
  }
  return out;
}

/** Build the exact JSON shape, normalizing strings. Tolerates malformed input without throwing. */
function normalize(payload: FragmentPayload): Record<string, unknown> {
  const files = Array.isArray(payload?.files) ? payload.files : [];
  const obj: Record<string, unknown> = {
    files: files.map((f) => ({ name: str(f?.name), content: str(f?.content) })),
    name: str(payload?.name),
    language: str(payload?.language),
    captureTimestamp: str(payload?.captureTimestamp),
    originalUrl: str(payload?.originalUrl),
  };
  if (typeof payload?.lastUpdated === "string") obj.lastUpdated = wellFormed(payload.lastUpdated);
  const rawNames = Array.isArray(payload?.assetNames)
    ? payload.assetNames.filter((n): n is string => typeof n === "string")
    : [];
  const prior =
    typeof payload?.assetsOmitted === "number" && Number.isSafeInteger(payload.assetsOmitted) && payload.assetsOmitted > 0
      ? payload.assetsOmitted
      : 0;
  const capped = capAssets(rawNames, prior);
  if (capped.names.length > 0) obj.assetNames = capped.names;
  if (capped.omitted > 0) obj.assetsOmitted = capped.omitted;
  if (Array.isArray(payload?.assetReferences)) {
    const refs = capReferences(
      payload.assetReferences.filter(
        (r): r is AssetReference => typeof r === "object" && r !== null && typeof r.name === "string" && typeof r.url === "string",
      ),
    );
    if (refs.length > 0) obj.assetReferences = refs.map(toWire);
  }
  if (payload?.archivedImageMode === true) obj.archivedImageMode = true;
  if (payload?.demo === true) obj.demo = true;
  return obj;
}

export function encodeFragment(payload: FragmentPayload): string {
  const json = JSON.stringify(normalize(payload));
  const compressed = deflateSync(strToU8(json), { level: 9 });
  return VERSION_CHAR + base64urlEncode(compressed);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validateShape(
  v: unknown,
): { ok: true; payload: FragmentPayload } | { ok: false; field?: string } {
  if (!isRecord(v)) return { ok: false };
  if (!Array.isArray(v.files)) return { ok: false, field: "files" };
  const files: LessonFile[] = [];
  for (const f of v.files) {
    if (!isRecord(f)) return { ok: false, field: "files" };
    if (typeof f.name !== "string") return { ok: false, field: "files.name" };
    if (typeof f.content !== "string") return { ok: false, field: "files.content" };
    files.push({ name: f.name, content: f.content });
  }
  for (const k of ["name", "language", "captureTimestamp", "originalUrl"] as const) {
    if (typeof v[k] !== "string") return { ok: false, field: k };
  }
  if (v.lastUpdated !== undefined && typeof v.lastUpdated !== "string") {
    return { ok: false, field: "lastUpdated" };
  }
  if (v.assetNames !== undefined) {
    if (!Array.isArray(v.assetNames) || !v.assetNames.every((n) => typeof n === "string")) {
      return { ok: false, field: "assetNames" };
    }
  }
  if (
    v.assetsOmitted !== undefined &&
    !(typeof v.assetsOmitted === "number" && Number.isSafeInteger(v.assetsOmitted) && v.assetsOmitted > 0)
  ) {
    return { ok: false, field: "assetsOmitted" };
  }
  let references: AssetReference[] | undefined;
  if (v.assetReferences !== undefined) {
    if (!Array.isArray(v.assetReferences)) return { ok: false, field: "assetReferences" };
    const raw: AssetReference[] = [];
    for (const r of v.assetReferences) {
      if (!isRecord(r) || typeof r.name !== "string") return { ok: false, field: "assetReferences" };
      if (typeof r.url === "string") {
        raw.push({ name: r.name, url: r.url });
      } else if (typeof r.k === "string" && typeof r.e === "string") {
        // Expand the compact form; the text is checked against the known shape, so a hand-made
        // fragment cannot smuggle another address through it.
        const url = `${KNOWN_ASSET_PREFIX}${r.k}.${r.e}`;
        if (!KNOWN_ASSET_RE.test(url)) return { ok: false, field: "assetReferences" };
        raw.push({ name: r.name, url });
      } else {
        return { ok: false, field: "assetReferences" };
      }
    }
    references = capReferences(raw);
  }
  if (v.archivedImageMode !== undefined && typeof v.archivedImageMode !== "boolean") {
    return { ok: false, field: "archivedImageMode" };
  }
  if (v.demo !== undefined && typeof v.demo !== "boolean") return { ok: false, field: "demo" };
  const payload: FragmentPayload = {
    files,
    name: v.name as string,
    language: v.language as string,
    captureTimestamp: v.captureTimestamp as string,
    originalUrl: v.originalUrl as string,
  };
  if (typeof v.lastUpdated === "string") payload.lastUpdated = v.lastUpdated;
  if (Array.isArray(v.assetNames) || v.assetsOmitted !== undefined) {
    // Re-apply the caps so a hand-made fragment cannot make the runner render unbounded text.
    const capped = capAssets(Array.isArray(v.assetNames) ? (v.assetNames as string[]) : [], (v.assetsOmitted as number | undefined) ?? 0);
    if (capped.names.length > 0) payload.assetNames = capped.names;
    if (capped.omitted > 0) payload.assetsOmitted = capped.omitted;
  }
  if (references !== undefined && references.length > 0) payload.assetReferences = references;
  if (v.archivedImageMode === true) payload.archivedImageMode = true;
  if (v.demo === true) payload.demo = true;
  return { ok: true, payload };
}

export function decodeFragment(fragment: string): FragmentDecodeResult {
  try {
    if (typeof fragment !== "string") return { ok: false, error: { kind: "bad-version" } };
    // Tolerate a leading '#', as taken from location.hash.
    const text = fragment.startsWith("#") ? fragment.slice(1) : fragment;
    if (text.length === 0 || text[0] !== VERSION_CHAR) {
      return { ok: false, error: { kind: "bad-version" } };
    }
    const bytes = base64urlDecode(text.slice(1));
    if (bytes === null) return { ok: false, error: { kind: "bad-base64url" } };

    let json: string;
    try {
      // A fixed output buffer stops fflate growing it; output past the cap is dropped, so
      // a result longer than the cap means the stream was too large.
      const inflated = inflateSync(bytes, { out: new Uint8Array(MAX_INFLATED_BYTES + 1) });
      if (inflated.length > MAX_INFLATED_BYTES) {
        return { ok: false, error: { kind: "inflate-failed" } };
      }
      json = strFromU8(inflated);
    } catch {
      return { ok: false, error: { kind: "inflate-failed" } };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(json);
    } catch {
      return { ok: false, error: { kind: "bad-json" } };
    }

    const shaped = validateShape(parsed);
    if (!shaped.ok) {
      return {
        ok: false,
        error: shaped.field === undefined
          ? { kind: "invalid-shape" }
          : { kind: "invalid-shape", field: shaped.field },
      };
    }
    return { ok: true, payload: shaped.payload };
  } catch {
    return { ok: false, error: { kind: "bad-json" } };
  }
}
