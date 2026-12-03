/**
 * IndexSource backed by the prebuilt index shipped with the app
 * (`index/manifest.json` and `index/<prefix>.json`). Same-origin only; it never
 * calls the CDX endpoint. Every failure becomes `{ ok: false }`.
 */

import {
  SHARD_PREFIX_LENGTH,
  decodeShard,
  type IndexManifest,
  type IndexSource,
  type ShardLoadResult,
} from "../../../core/src/index-lookup";

export type FetchLike = (url: string) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface IndexSourceOptions {
  /** Injectable fetch; defaults to the global fetch. */
  fetch?: FetchLike;
  /** Base for relative URLs; defaults to the page base URI so sub-paths work. */
  baseUrl?: string;
  /** Folder holding manifest.json and the shards, relative to the base. Defaults to "index". */
  indexPath?: string;
}

const PREFIX_RE = new RegExp(`^[0-9a-f]{${SHARD_PREFIX_LENGTH}}$`);

function decodeManifest(json: unknown): IndexManifest | null {
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const o = json as Record<string, unknown>;
  const { shardPrefixes, entryCount, buildDate } = o;
  if (!Array.isArray(shardPrefixes)) return null;
  if (!shardPrefixes.every((p) => typeof p === "string" && PREFIX_RE.test(p))) return null;
  if (typeof entryCount !== "number" || !Number.isInteger(entryCount) || entryCount < 0) {
    return null;
  }
  if (typeof buildDate !== "string") return null;
  const out: IndexManifest = { shardPrefixes: shardPrefixes as string[], entryCount, buildDate };
  // Completeness fields are optional so an older manifest still loads; a wrong type is a bad manifest.
  if ("complete" in o) {
    if (typeof o.complete !== "boolean") return null;
    out.complete = o.complete;
  }
  if ("missing" in o) {
    if (!Array.isArray(o.missing) || !o.missing.every((m) => typeof m === "string")) return null;
    out.missing = o.missing as string[];
  }
  if ("totalsByType" in o) {
    const t = o.totalsByType;
    if (typeof t !== "object" || t === null || Array.isArray(t)) return null;
    if (!Object.values(t).every((n) => typeof n === "number")) return null;
    out.totalsByType = t as Record<string, number>;
  }
  if ("captureCutoff" in o) {
    if (typeof o.captureCutoff !== "string") return null;
    out.captureCutoff = o.captureCutoff;
  }
  return out;
}

export function createIndexSource(options: IndexSourceOptions = {}): IndexSource {
  const doFetch: FetchLike =
    options.fetch ?? ((url) => globalThis.fetch(url) as ReturnType<FetchLike>);

  function resolve(path: string): string {
    const base =
      options.baseUrl ??
      (typeof document !== "undefined" ? document.baseURI : globalThis.location?.href);
    return new URL(path, base).href;
  }

  async function getJson(path: string): Promise<{ ok: true; json: unknown } | { ok: false }> {
    try {
      const res = await doFetch(resolve(path));
      if (!res.ok || res.status !== 200) return { ok: false };
      return { ok: true, json: await res.json() };
    } catch {
      return { ok: false };
    }
  }

  const indexPath = (options.indexPath ?? "index").replace(/\/+$/, "");
  return {
    async loadManifest() {
      const r = await getJson(`${indexPath}/manifest.json`);
      if (!r.ok) return { ok: false };
      const manifest = decodeManifest(r.json);
      return manifest === null ? { ok: false } : { ok: true, manifest };
    },
    async loadShard(prefix: string): Promise<ShardLoadResult> {
      if (!PREFIX_RE.test(prefix)) return { ok: false };
      const r = await getJson(`${indexPath}/${prefix}.json`);
      if (!r.ok) return { ok: false };
      const entries = decodeShard(r.json);
      return entries === null ? { ok: false } : { ok: true, entries };
    },
  };
}
