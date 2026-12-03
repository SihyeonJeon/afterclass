import type { CaptureAdapter, CaptureFetchError, CaptureResult } from '../../../core/src/adapter';
import { PROXY_REQUEST_TIMEOUT_MS } from '../../../core/src/limits';
import type { IndexEntry } from '../../../core/src/types';
import { build } from '../../../core/src/wayback-url';

export type FetchLike = (input: string, init?: { signal?: AbortSignal }) => Promise<Response>;

export interface ProxyAdapterOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
}

function fail(kind: CaptureFetchError['kind'], message: string): CaptureResult {
  return { ok: false, error: { kind, message } };
}

/**
 * Requests `<proxyBase>?url=<encoded capture URL>`. The proxy handler
 * (proxy/src/handler.ts) reads the target from the `url` query parameter.
 */
export function createProxyAdapter(
  proxyBase: string,
  options: ProxyAdapterOptions = {},
): CaptureAdapter {
  const fetchImpl: FetchLike = options.fetchImpl ?? ((i, init) => fetch(i, init));
  const timeoutMs = options.timeoutMs ?? PROXY_REQUEST_TIMEOUT_MS;

  return {
    kind: 'proxy',
    async fetchCapture(entry: IndexEntry): Promise<CaptureResult> {
      let captureUrl: string;
      try {
        captureUrl = build(entry.newestCaptureTimestamp, entry.originalUrl);
      } catch (e) {
        return fail('network-error', `Cannot build capture URL: ${e instanceof Error ? e.message : String(e)}`);
      }
      const requestUrl = `${proxyBase}${proxyBase.includes('?') ? '&' : '?'}url=${encodeURIComponent(captureUrl)}`;

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      try {
        const response = await fetchImpl(requestUrl, { signal: controller.signal });
        if (response.status === 404) return fail('not-found', 'The archive has no copy at this address (HTTP 404).');
        if (response.status === 403 || response.status === 405) {
          return fail('proxy-rejected', `The proxy refused the request (HTTP ${response.status}).`);
        }
        if (response.status !== 200) {
          return fail('network-error', `The proxy returned HTTP ${response.status}.`);
        }
        return { ok: true, text: await response.text() };
      } catch (e) {
        if (timedOut) return fail('timeout', `No response from the proxy within ${Math.round(timeoutMs / 1000)} seconds.`);
        return fail('network-error', e instanceof Error ? e.message : 'Network request failed.');
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

/** Returns undefined when no usable http(s) proxy URL is configured. */
export function proxyAdapterFromConfig(
  baseUrl: string | undefined,
  options: ProxyAdapterOptions = {},
): CaptureAdapter | undefined {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return undefined;
  } catch {
    return undefined;
  }
  return createProxyAdapter(trimmed, options);
}
