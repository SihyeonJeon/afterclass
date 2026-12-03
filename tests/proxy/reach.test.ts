import { describe, expect, it, vi } from "vitest";
import {
  PROXY_MAX_BODY_BYTES,
  PROXY_MAX_UPSTREAM_IN_FLIGHT,
  PROXY_RATE_LIMIT,
  PROXY_CACHE_SECONDS,
  createHandler,
  createRateLimiter,
} from "../../proxy/src/handler";
import { PROXY_MAX_RETRIES } from "../../core/src/backoff";

const CAPTURE = "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640";
const req = (target: string, init: RequestInit = {}): Request => new Request(`https://proxy.example/?url=${encodeURIComponent(target)}`, init);

describe("what the proxy fetches (Req 53.1)", () => {
  it.each([
    ["an archived image capture", "https://web.archive.org/web/20240101000000im_/https://trinket.io/proxy/https://trinket-user-assets.trinket.io/0123abcd-0123abcd.png"],
    ["the latest-image form", "https://web.archive.org/web/2im_/https://trinket-user-assets.trinket.io/0123abcd-0123abcd.png"],
    ["a capture of a page that is not an embed", "https://web.archive.org/web/20240101000000id_/https://trinket.io/home"],
    ["a capture of another site", "https://web.archive.org/web/20240101000000id_/https://example.org/embed/python/007ce36640"],
    ["a capture with the toolbar (no id_)", "https://web.archive.org/web/20240101000000/https://trinket.io/embed/python/007ce36640"],
    ["the availability API", "https://archive.org/wayback/available?url=trinket.io/embed/python/007ce36640"],
    ["the CDX search", "https://web.archive.org/cdx/search/cdx?url=trinket.io/embed/python/&matchType=prefix"],
    ["the embed page on trinket.io itself", "https://trinket.io/embed/python/007ce36640"],
    ["a host that only starts like the archive", "https://web.archive.org.evil.example/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
  ])("refuses %s with 403 and no upstream request", async (_name, target) => {
    const fetchMock = vi.fn();
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch });
    expect((await h(req(target))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not follow a redirect from a capture to an image capture", async () => {
    const image = "https://web.archive.org/web/20240101000000im_/https://trinket.io/embed/python/007ce36640";
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { Location: image } }));
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends the archive exactly one kind of request: GET with the fixed header set", async () => {
    const fetchMock = vi.fn(async (_u: string, _i?: RequestInit) => new Response("ok"));
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch, contactUrl: "https://example.org/p" });
    await h(req(CAPTURE, { headers: { Cookie: "a=b", Authorization: "x" } }));
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe("GET");
    expect(Object.keys(init.headers as Record<string, string>).sort()).toEqual(["Accept", "User-Agent"]);
  });
});

describe("who may call it (Req 53.2)", () => {
  const ok = (async () => new Response("ok")) as unknown as typeof fetch;
  it("refuses a browser request from another origin when ALLOW_ORIGIN is set, with no upstream request", async () => {
    const fetchMock = vi.fn(ok);
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch, allowOrigin: "https://me.github.io" });
    const r = await h(req(CAPTURE, { headers: { Origin: "https://other.example" } }));
    expect(r.status).toBe(403);
    expect(r.headers.get("access-control-allow-origin")).toBe("https://me.github.io");
    expect((await h(req(CAPTURE, { method: "OPTIONS", headers: { Origin: "https://other.example" } }))).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("answers the named origin and a request with no Origin header", async () => {
    const h = createHandler({ fetch: ok, allowOrigin: "https://me.github.io" });
    expect((await h(req(CAPTURE, { headers: { Origin: "https://me.github.io" } }))).status).toBe(200);
    expect((await h(req(CAPTURE))).status).toBe(200);
  });
  it("answers every origin when ALLOW_ORIGIN is not set", async () => {
    const h = createHandler({ fetch: ok });
    expect((await h(req(CAPTURE, { headers: { Origin: "https://other.example" } }))).status).toBe(200);
  });
});

describe("how much it asks of the archive (Req 53.3)", () => {
  it("states the limits README.md quotes", () => {
    expect({ rate: PROXY_RATE_LIMIT, inFlight: PROXY_MAX_UPSTREAM_IN_FLIGHT, retries: PROXY_MAX_RETRIES, bytes: PROXY_MAX_BODY_BYTES, cache: PROXY_CACHE_SECONDS }).toEqual({
      rate: 30,
      inFlight: 2,
      retries: 2,
      bytes: 2 * 1024 * 1024,
      cache: 86_400,
    });
  });

  it("makes at most 3 upstream attempts for one accepted request, then answers 502", async () => {
    const fetchMock = vi.fn(async () => new Response("busy", { status: 503 }));
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch, sleep: async () => {} });
    expect((await h(req(CAPTURE))).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(PROXY_MAX_RETRIES + 1);
  });

  it("makes no upstream request for a client over the limit, and a cached capture makes none", async () => {
    const fetchMock = vi.fn(async () => new Response("ok"));
    const store = new Map<string, string>();
    const h = createHandler({
      fetch: fetchMock as unknown as typeof fetch,
      limiter: createRateLimiter(2, 60_000, () => 0),
      cache: { get: async (k) => (store.has(k) ? new Response(store.get(k)) : undefined), put: async (k, r) => void store.set(k, await r.text()) },
    });
    expect((await h(req(CAPTURE))).status).toBe(200);
    expect((await h(req(CAPTURE))).headers.get("x-proxy-cache")).toBe("HIT");
    expect((await h(req(CAPTURE))).status).toBe(429);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
