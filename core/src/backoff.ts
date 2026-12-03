/**
 * Retry and backoff policy shared by the index scripts and the fetch proxy.
 * Pure: no timers, no network, no clock.
 */

/** HTTP statuses the Internet Archive uses for "Temporarily Offline" (503, 504) and a bad gateway (502, seen once during the index crawl). */
export const RETRYABLE_STATUSES: readonly number[] = [502, 503, 504];

/** First retry waits this long, in milliseconds. */
export const BACKOFF_BASE_MS = 5_000;
/** No single wait is longer than this, in milliseconds. */
export const BACKOFF_MAX_DELAY_MS = 120_000;
/** Retries after the first attempt, for the scripts (CDX is slow and often offline). */
export const SCRIPT_MAX_RETRIES = 8;
/** Retries after the first attempt, for the proxy (a visitor is waiting). */
export const PROXY_MAX_RETRIES = 2;
/** Proxy waits are shorter than script waits for the same reason. */
export const PROXY_BACKOFF_BASE_MS = 500;

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.includes(status);
}

/**
 * Delay before retry number `attempt` (0 is the first retry): base * 2^attempt, capped.
 * Never decreases as `attempt` grows and never exceeds `maxDelayMs`. Never throws.
 */
export function backoffDelayMs(
  attempt: number,
  baseMs: number = BACKOFF_BASE_MS,
  maxDelayMs: number = BACKOFF_MAX_DELAY_MS,
): number {
  const a = Number.isFinite(attempt) && attempt > 0 ? Math.min(Math.floor(attempt), 30) : 0;
  const base = Number.isFinite(baseMs) && baseMs > 0 ? baseMs : 0;
  const cap = Number.isFinite(maxDelayMs) && maxDelayMs > 0 ? maxDelayMs : 0;
  return Math.min(cap, base * 2 ** a);
}
