/**
 * Fetch proxy request handler. Platform free: Cloudflare Workers (worker.ts) and a local Node
 * server (local.ts) both call `createHandler` with their own fetch, cache and client key.
 *
 * It fetches only URLs the shared validator accepts, adds CORS headers to every response, and is
 * not an open relay: GET and OPTIONS only, no request body, no header forwarding, redirects
 * followed by hand and only to URLs the allow-list also accepts.
 */

import {
  PROXY_BACKOFF_BASE_MS,
  PROXY_MAX_RETRIES,
  BACKOFF_MAX_DELAY_MS,
  backoffDelayMs,
  isRetryableStatus,
} from "../../core/src/backoff";
import { Gunzip } from "fflate";
import { buildUserAgent } from "../../core/src/user-agent";
import { checkAllowed } from "./allow";

/**
 * What this proxy fetches: raw captures of embed pages (`.../web/<14 digits>id_/https://trinket.io/embed/...`),
 * nothing else. Archived images are not fetched here; the Runner loads them with `<img>` after the visitor
 * opts in, so an `im_` address is refused like every other address (tests/proxy/reach.test.ts).
 */

/** Largest capture the proxy relays, in bytes. Real capture pages are about 10 to 30 kB. */
export const PROXY_MAX_BODY_BYTES = 2 * 1024 * 1024;
/** Requests per client per window. */
export const PROXY_RATE_LIMIT = 30;
export const PROXY_RATE_WINDOW_MS = 60_000;
export const PROXY_MAX_UPSTREAM_IN_FLIGHT = 2;
export const PROXY_MAX_REDIRECTS = 3;
export const PROXY_UPSTREAM_TIMEOUT_MS = 20_000;
/** Cached captures are served for a day. Archived pages do not change. */
export const PROXY_CACHE_SECONDS = 86_400;

export interface ProxyCache {
  get(key: string): Promise<Response | undefined>;
  put(key: string, response: Response): Promise<void>;
}

export interface RateLimiter {
  /** True when the client may make a request now. */
  allow(clientKey: string): boolean;
}

export interface ProxyDeps {
  fetch: typeof fetch;
  contactUrl?: string;
  cache?: ProxyCache;
  limiter?: RateLimiter;
  /** Stable identifier of the caller (an IP address); requests without one share a bucket. */
  clientKey?: string;
  /** `Access-Control-Allow-Origin` value. Default `*`. */
  allowOrigin?: string;
  maxBodyBytes?: number;
  sleep?: (ms: number) => Promise<void>;
  maxRetries?: number;
  upstreamTimeoutMs?: number;
}

/** Fixed-window limiter held in memory. Per instance: a best effort, not a global guarantee. */
export function createRateLimiter(limit = PROXY_RATE_LIMIT, windowMs = PROXY_RATE_WINDOW_MS, now: () => number = Date.now): RateLimiter {
  const windows = new Map<string, { start: number; count: number }>();
  return {
    allow(key: string): boolean {
      const t = now();
      if (windows.size > 10_000) {
        for (const [k, w] of windows) if (t - w.start >= windowMs) windows.delete(k);
      }
      const w = windows.get(key);
      if (w === undefined || t - w.start >= windowMs) {
        windows.set(key, { start: t, count: 1 });
        return true;
      }
      w.count += 1;
      return w.count <= limit;
    },
  };
}

function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function reply(origin: string, status: number, body: string | null, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { ...corsHeaders(origin), "X-Content-Type-Options": "nosniff", ...extra },
  });
}

function text(origin: string, status: number, message: string, extra: Record<string, string> = {}): Response {
  return reply(origin, status, `${message}\n`, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...extra });
}

/** True when the bytes start with the gzip magic number. */
function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 3 && bytes[0] === 0x1f && bytes[1] === 0x8b && bytes[2] === 8;
}

/**
 * Gunzips `bytes`, giving up (null) when the output passes `max` bytes or the stream is damaged.
 * In an outside check of 55 captures, 26 of the raw responses were gzip streams when decompression
 * was not asked for. The proxy reads the magic number, not the `Content-Encoding` header, because a
 * runtime that already decoded the body leaves the header in place and a stripped header leaves the stream.
 */
function gunzipLimited(bytes: Uint8Array, max: number): Uint8Array | null {
  const chunks: Uint8Array[] = [];
  let total = 0;
  let over = false;
  try {
    const gunzip = new Gunzip((chunk) => {
      if (over) return;
      total += chunk.length;
      if (total > max) {
        over = true;
        return;
      }
      chunks.push(chunk);
    });
    gunzip.push(bytes, true);
  } catch {
    return null;
  }
  if (over) return null;
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Reads a body up to `max` bytes, as text. A gzip body is decoded first. Returns null when it is larger or cannot be decoded. */
async function readLimited(res: Response, max: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > max) return null;
  if (res.body === null) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  const plain = isGzip(all) ? gunzipLimited(all, max) : all;
  if (plain === null) return null;
  return new TextDecoder("utf-8").decode(plain);
}

export function createHandler(deps: ProxyDeps): (request: Request) => Promise<Response> {
  const origin = deps.allowOrigin ?? "*";
  const maxBytes = deps.maxBodyBytes ?? PROXY_MAX_BODY_BYTES;
  const maxRetries = deps.maxRetries ?? PROXY_MAX_RETRIES;
  const timeoutMs = deps.upstreamTimeoutMs ?? PROXY_UPSTREAM_TIMEOUT_MS;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const userAgent = buildUserAgent(deps.contactUrl);

  let inFlight = 0;
  const waiting: (() => void)[] = [];
  async function acquire(): Promise<void> {
    if (inFlight >= PROXY_MAX_UPSTREAM_IN_FLIGHT) await new Promise<void>((r) => waiting.push(r));
    inFlight += 1;
  }
  function release(): void {
    inFlight -= 1;
    waiting.shift()?.();
  }

  /** One upstream GET with manual redirects. Never follows to a URL the allow-list rejects. */
  async function upstream(url: string): Promise<{ kind: "ok"; status: number; response: Response } | { kind: "bad-redirect" } | { kind: "failed" }> {
    let current = url;
    for (let hop = 0; hop <= PROXY_MAX_REDIRECTS; hop++) {
      let res: Response;
      try {
        res = await deps.fetch(current, {
          method: "GET",
          redirect: "manual",
          headers: { "User-Agent": userAgent, Accept: "text/html,*/*" },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        return { kind: "failed" };
      }
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        await res.body?.cancel().catch(() => undefined);
        if (location === null) return { kind: "bad-redirect" };
        let next: string;
        try {
          next = new URL(location, current).href;
        } catch {
          return { kind: "bad-redirect" };
        }
        if (!checkAllowed(next).ok) return { kind: "bad-redirect" };
        current = next;
        continue;
      }
      return { kind: "ok", status: res.status, response: res };
    }
    return { kind: "bad-redirect" };
  }

  async function fetchWithRetry(url: string): Promise<Awaited<ReturnType<typeof upstream>>> {
    await acquire();
    try {
      let last: Awaited<ReturnType<typeof upstream>> = { kind: "failed" };
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        last = await upstream(url);
        const retry = last.kind === "failed" || (last.kind === "ok" && isRetryableStatus(last.status));
        if (!retry || attempt === maxRetries) return last;
        if (last.kind === "ok") await last.response.body?.cancel().catch(() => undefined);
        await sleep(backoffDelayMs(attempt, PROXY_BACKOFF_BASE_MS, BACKOFF_MAX_DELAY_MS));
      }
      return last;
    } finally {
      release();
    }
  }

  return async function handle(request: Request): Promise<Response> {
    try {
      // With ALLOW_ORIGIN set, a browser request from another site is refused before anything is
      // fetched. This stops other sites from using the proxy through their visitors' browsers. It is
      // not authentication: a request with no Origin header (curl) is not affected.
      const caller = request.headers.get("origin");
      if (origin !== "*" && caller !== null && caller !== origin) {
        return text(origin, 403, "This proxy answers only the site it was set up for.");
      }
      if (request.method === "OPTIONS") return reply(origin, 204, null);
      if (request.method !== "GET") return text(origin, 405, "Only GET and OPTIONS are accepted.", { Allow: "GET, OPTIONS" });

      const target = new URL(request.url).searchParams.get("url");
      if (target === null || target === "") return text(origin, 400, "Missing url parameter.");
      const verdict = checkAllowed(target);
      if (!verdict.ok) return text(origin, 403, `This address is not allowed: ${verdict.reason}.`);

      if (deps.limiter !== undefined && !deps.limiter.allow(deps.clientKey ?? "unknown")) {
        return text(origin, 429, "Too many requests. Try again in a minute.", { "Retry-After": "60" });
      }

      const cached = await deps.cache?.get(target).catch(() => undefined);
      if (cached !== undefined) {
        const body = await cached.text();
        return reply(origin, 200, body, {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": `public, max-age=${PROXY_CACHE_SECONDS}`,
          "X-Proxy-Cache": "HIT",
        });
      }

      const result = await fetchWithRetry(target);
      if (result.kind === "bad-redirect") return text(origin, 502, "The archive redirected to an address that is not allowed.");
      if (result.kind === "failed") return text(origin, 502, "The archive could not be reached.");
      const { status, response } = result;
      if (status === 404) {
        await response.body?.cancel().catch(() => undefined);
        return text(origin, 404, "The archive has no copy at this address.");
      }
      if (status !== 200) {
        await response.body?.cancel().catch(() => undefined);
        return text(origin, 502, `The archive answered with HTTP ${status}.`);
      }
      const body = await readLimited(response, maxBytes);
      if (body === null) return text(origin, 502, `The capture is larger than ${maxBytes} bytes or could not be decoded, so it is not relayed.`);

      const headers = {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": `public, max-age=${PROXY_CACHE_SECONDS}`,
        "X-Proxy-Cache": "MISS",
      };
      if (deps.cache !== undefined) {
        await deps.cache.put(target, new Response(body, { status: 200, headers })).catch(() => undefined);
      }
      return reply(origin, 200, body, headers);
    } catch {
      return text(origin, 500, "Unexpected error.");
    }
  };
}
