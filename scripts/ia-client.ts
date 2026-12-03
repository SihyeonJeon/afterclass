/**
 * Polite Internet Archive client for the build scripts.
 *
 * - Descriptive User-Agent (see config.ts).
 * - At most `maxInFlight` requests at once, shared by every caller of one client (default 2).
 * - HTTP 503, 504 and network failures (including timeouts) retry with exponential backoff
 *   up to a cap, then the error names the URL and the last status.
 * - Every successful response is written under the cache directory keyed by the request URL;
 *   a cached URL is returned without a request.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BACKOFF_BASE_MS,
  BACKOFF_MAX_DELAY_MS,
  SCRIPT_MAX_RETRIES,
  backoffDelayMs,
  isRetryableStatus,
} from "../core/src/backoff";
import { CDX_REQUEST_TIMEOUT_MS } from "../core/src/limits";
import { CACHE_DIR } from "./config";

export class IaRequestError extends Error {
  constructor(
    readonly url: string,
    readonly lastStatus: number | "network-error",
    readonly attempts: number,
  ) {
    super(`Request failed after ${attempts} attempt${attempts === 1 ? "" : "s"}: ${url} (last status: ${lastStatus})`);
    this.name = "IaRequestError";
  }
}

export interface IaClientOptions {
  userAgent: string;
  /** Injectable for tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
  cacheDir?: string;
  maxInFlight?: number;
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  /** Injectable for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** When this returns true no further request or retry is started (a total time budget). */
  isExpired?: () => boolean;
  /** Called before each retry, for progress output. */
  onRetry?: (info: { url: string; attempt: number; status: number | "network-error"; delayMs: number }) => void;
}

export interface IaResponse {
  text: string;
  fromCache: boolean;
}

export interface IaClient {
  getText(url: string): Promise<IaResponse>;
  /** Number of network requests sent (retries included). */
  readonly requestsSent: number;
  /** Highest number of requests in flight at once. */
  readonly peakInFlight: number;
}

export function cachePathFor(cacheDir: string, url: string): string {
  return join(cacheDir, `${createHash("sha256").update(url).digest("hex")}.body`);
}

export function createIaClient(options: IaClientOptions): IaClient {
  if (typeof options.userAgent !== "string" || options.userAgent.trim() === "") {
    throw new Error("A User-Agent is required before any request is sent.");
  }
  const doFetch = options.fetch ?? fetch;
  const cacheDir = options.cacheDir ?? CACHE_DIR;
  const maxInFlight = Math.max(1, Math.min(2, options.maxInFlight ?? 2));
  const maxRetries = options.maxRetries ?? SCRIPT_MAX_RETRIES;
  const baseDelay = options.baseDelayMs ?? BACKOFF_BASE_MS;
  const maxDelay = options.maxDelayMs ?? BACKOFF_MAX_DELAY_MS;
  const timeoutMs = options.timeoutMs ?? CDX_REQUEST_TIMEOUT_MS;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let inFlight = 0;
  let peak = 0;
  let sent = 0;
  const waiting: (() => void)[] = [];

  async function acquire(): Promise<void> {
    if (inFlight >= maxInFlight) await new Promise<void>((resolve) => waiting.push(resolve));
    inFlight += 1;
    peak = Math.max(peak, inFlight);
  }
  function release(): void {
    inFlight -= 1;
    waiting.shift()?.();
  }

  async function attemptOnce(url: string): Promise<{ status: number; text: string } | "network-error"> {
    await acquire();
    try {
      sent += 1;
      const res = await doFetch(url, {
        headers: { "User-Agent": options.userAgent, Accept: "*/*" },
        signal: AbortSignal.timeout(timeoutMs),
        redirect: "follow",
      });
      const text = await res.text();
      return { status: res.status, text };
    } catch {
      return "network-error";
    } finally {
      release();
    }
  }

  const client: IaClient = {
    async getText(url: string): Promise<IaResponse> {
      const path = cachePathFor(cacheDir, url);
      if (existsSync(path)) return { text: readFileSync(path, "utf8"), fromCache: true };
      let last: number | "network-error" = "network-error";
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        if (options.isExpired?.() === true) throw new IaRequestError(url, last, attempt);
        const r = await attemptOnce(url);
        if (r !== "network-error" && r.status === 200) {
          mkdirSync(cacheDir, { recursive: true });
          const tmp = `${path}.tmp`;
          writeFileSync(tmp, r.text, "utf8");
          renameSync(tmp, path);
          return { text: r.text, fromCache: false };
        }
        last = r === "network-error" ? r : r.status;
        const retryable = r === "network-error" || isRetryableStatus(r.status);
        if (!retryable) throw new IaRequestError(url, last, attempt + 1);
        if (attempt === maxRetries) break;
        const delayMs = backoffDelayMs(attempt, baseDelay, maxDelay);
        options.onRetry?.({ url, attempt: attempt + 1, status: last, delayMs });
        await sleep(delayMs);
        if (options.isExpired?.() === true) throw new IaRequestError(url, last, attempt + 1);
      }
      throw new IaRequestError(url, last, maxRetries + 1);
    },
    get requestsSent() {
      return sent;
    },
    get peakInFlight() {
      return peak;
    },
  };
  return client;
}
