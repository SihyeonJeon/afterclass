import { describe, expect, it, vi } from "vitest";
import { createHandler, createRateLimiter, PROXY_MAX_UPSTREAM_IN_FLIGHT, type ProxyCache } from "../../proxy/src/handler";
import { startLocalProxy } from "../../proxy/src/local";
import { gzipSync, strToU8 } from "fflate";
import { buildUserAgent } from "../../core/src/user-agent";

const CAPTURE = "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640?toggleCode=true";
const req = (target: string | null, init: RequestInit = {}): Request =>
  new Request(`https://proxy.example/${target === null ? "" : `?url=${encodeURIComponent(target)}`}`, init);
const noSleep = async (): Promise<void> => {};

describe("proxy handler", () => {
  it("rejects a URL that is not allow-listed with 403 and makes no upstream request", async () => {
    const fetchMock = vi.fn();
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch });
    for (const bad of ["https://example.org/", "https://web.archive.org/cdx/search/cdx?url=trinket.io", "http://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"]) {
      const r = await h(req(bad));
      expect(r.status).toBe(403);
      expect(r.headers.get("access-control-allow-origin")).toBe("*");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers 400 without a url and 405 for other methods, with CORS headers", async () => {
    const fetchMock = vi.fn();
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch });
    expect((await h(req(null))).status).toBe(400);
    for (const method of ["POST", "PUT", "DELETE", "PATCH"]) {
      const r = await h(req(CAPTURE, { method, body: "x" }));
      expect(r.status).toBe(405);
      expect(r.headers.get("allow")).toBe("GET, OPTIONS");
      expect(r.headers.get("access-control-allow-origin")).toBe("*");
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("answers OPTIONS with 204 and CORS headers", async () => {
    const h = createHandler({ fetch: vi.fn() as unknown as typeof fetch });
    const r = await h(req(CAPTURE, { method: "OPTIONS" }));
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-methods")).toBe("GET, OPTIONS");
  });

  describe("gzip upstream bodies", () => {
    // In an outside check, 26 of 55 raw capture responses were gzip streams when decompression was not asked for.
    const page = "<html>trinketObject = {\"code\": \"caf\u00e9 \u65e5\u672c\"};</html>";
    const handlerFor = (body: Uint8Array<ArrayBuffer>, headers: Record<string, string>, maxBodyBytes?: number) =>
      createHandler({
        fetch: (async () => new Response(body, { status: 200, headers })) as unknown as typeof fetch,
        ...(maxBodyBytes !== undefined ? { maxBodyBytes } : {}),
      });

    it("returns decoded text when the body is gzip and the header says so", async () => {
      const r = await handlerFor(gzipSync(strToU8(page)), { "content-encoding": "gzip" })(req(CAPTURE));
      expect(r.status).toBe(200);
      expect(await r.text()).toBe(page);
    });

    it("returns decoded text when the body is gzip and the header is missing", async () => {
      const r = await handlerFor(gzipSync(strToU8(page)), {})(req(CAPTURE));
      expect(r.status).toBe(200);
      expect(await r.text()).toBe(page);
    });

    it("caches the decoded text, not the stream", async () => {
      const stored = new Map<string, string>();
      const cache: ProxyCache = {
        get: async () => undefined,
        put: async (k, res) => void stored.set(k, await res.text()),
      };
      const h = createHandler({
        cache,
        fetch: (async () => new Response(gzipSync(strToU8(page)), { status: 200 })) as unknown as typeof fetch,
      });
      await h(req(CAPTURE));
      expect(stored.get(CAPTURE)).toBe(page);
    });

    it("refuses a gzip body that inflates past the limit, and a damaged stream", async () => {
      const bomb = gzipSync(strToU8("a".repeat(100_000)));
      expect(bomb.length).toBeLessThan(1000);
      const tooBig = await handlerFor(bomb, { "content-encoding": "gzip" }, 50_000)(req(CAPTURE));
      expect(tooBig.status).toBe(502);
      const damaged = gzipSync(strToU8(page));
      const cut = await handlerFor(damaged.slice(0, 12), {})(req(CAPTURE));
      expect(cut.status).toBe(502);
    });

    it("leaves a plain body that only looks like text alone", async () => {
      const r = await handlerFor(strToU8(page), {})(req(CAPTURE));
      expect(await r.text()).toBe(page);
    });
  });

  it("returns the capture text with CORS headers and sends the shared User-Agent", async () => {
    let init: RequestInit | undefined;
    let seenUrl = "";
    const h = createHandler({
      contactUrl: "https://example.org/project",
      fetch: (async (u: string, i: RequestInit) => {
        seenUrl = u;
        init = i;
        return new Response("<html>page</html>", { status: 200 });
      }) as unknown as typeof fetch,
    });
    const r = await h(req(CAPTURE));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("<html>page</html>");
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("content-type")).toContain("text/plain");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(seenUrl).toBe(CAPTURE);
    expect(init?.redirect).toBe("manual");
    expect((init?.headers as Record<string, string>)["User-Agent"]).toBe(buildUserAgent("https://example.org/project"));
    expect(Object.keys(init?.headers as object).sort()).toEqual(["Accept", "User-Agent"]);
  });

  it("restricts CORS to the configured origin", async () => {
    const h = createHandler({ allowOrigin: "https://me.github.io", fetch: (async () => new Response("x")) as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).headers.get("access-control-allow-origin")).toBe("https://me.github.io");
  });

  it("retries 503 then succeeds, and gives up with 502 at the cap", async () => {
    const statuses = [503, 504, 200];
    const h = createHandler({ sleep: noSleep, fetch: (async () => new Response("ok", { status: statuses.shift() ?? 200 })) as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).status).toBe(200);
    const always = vi.fn(async () => new Response("", { status: 503 }));
    const h2 = createHandler({ sleep: noSleep, fetch: always as unknown as typeof fetch });
    expect((await h2(req(CAPTURE))).status).toBe(502);
    expect(always).toHaveBeenCalledTimes(3);
  });

  it("maps an upstream 404 to 404", async () => {
    const h = createHandler({ fetch: (async () => new Response("", { status: 404 })) as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).status).toBe(404);
  });

  it("follows a redirect to another allow-listed capture URL", async () => {
    const next = "https://web.archive.org/web/20230505000000id_/https://trinket.io/embed/python/007ce36640?toggleCode=true";
    const calls: string[] = [];
    const h = createHandler({
      fetch: (async (u: string) => {
        calls.push(u);
        return u === CAPTURE ? new Response(null, { status: 302, headers: { Location: next } }) : new Response("later", { status: 200 });
      }) as unknown as typeof fetch,
    });
    const r = await h(req(CAPTURE));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("later");
    expect(calls).toEqual([CAPTURE, next]);
  });

  it.each([
    ["another host", "https://example.org/steal"],
    ["a relative path off the capture shape", "/save/https://trinket.io/embed/python/007ce36640"],
    ["http", "http://web.archive.org/web/20230505000000id_/https://trinket.io/embed/python/007ce36640"],
  ])("returns 502 and does not follow a redirect to %s", async (_n, location) => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 302, headers: { Location: location } }));
    const h = createHandler({ fetch: fetchMock as unknown as typeof fetch });
    const r = await h(req(CAPTURE));
    expect(r.status).toBe(502);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("stops redirect loops", async () => {
    const h = createHandler({ fetch: (async () => new Response(null, { status: 302, headers: { Location: CAPTURE } })) as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).status).toBe(502);
  });

  it("does not relay a body over the size cap, by header or while reading", async () => {
    const big = "x".repeat(1000);
    const h = createHandler({ maxBodyBytes: 500, fetch: (async () => new Response(big, { status: 200 })) as unknown as typeof fetch });
    expect((await h(req(CAPTURE))).status).toBe(502);
    const h2 = createHandler({
      maxBodyBytes: 500,
      fetch: (async () => new Response(big, { status: 200, headers: { "Content-Length": "1000" } })) as unknown as typeof fetch,
    });
    expect((await h2(req(CAPTURE))).status).toBe(502);
    const h3 = createHandler({ maxBodyBytes: 1000, fetch: (async () => new Response(big, { status: 200 })) as unknown as typeof fetch });
    expect((await h3(req(CAPTURE))).status).toBe(200);
  });

  it("caches a successful response and serves the second request without an upstream call", async () => {
    const store = new Map<string, string>();
    const cache: ProxyCache = {
      get: async (k) => (store.has(k) ? new Response(store.get(k)) : undefined),
      put: async (k, r) => void store.set(k, await r.text()),
    };
    const fetchMock = vi.fn(async () => new Response("page", { status: 200 }));
    const h = createHandler({ cache, fetch: fetchMock as unknown as typeof fetch });
    const first = await h(req(CAPTURE));
    expect(first.headers.get("x-proxy-cache")).toBe("MISS");
    const second = await h(req(CAPTURE));
    expect(second.headers.get("x-proxy-cache")).toBe("HIT");
    expect(await second.text()).toBe("page");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does not cache failures", async () => {
    const put = vi.fn(async () => undefined);
    const cache: ProxyCache = { get: async () => undefined, put };
    const h = createHandler({ cache, sleep: noSleep, fetch: (async () => new Response("", { status: 503 })) as unknown as typeof fetch });
    await h(req(CAPTURE));
    expect(put).not.toHaveBeenCalled();
  });

  it("rate limits per client with 429 and Retry-After, and a different client is not affected", async () => {
    const limiter = createRateLimiter(2, 60_000, () => 1000);
    const fetchMock = vi.fn(async () => new Response("p", { status: 200 }));
    const make = (clientKey: string) => createHandler({ limiter, clientKey, fetch: fetchMock as unknown as typeof fetch });
    const a = make("1.2.3.4");
    expect((await a(req(CAPTURE))).status).toBe(200);
    expect((await a(req(CAPTURE))).status).toBe(200);
    const blocked = await a(req(CAPTURE));
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBe("60");
    expect((await make("5.6.7.8")(req(CAPTURE))).status).toBe(200);
  });

  it("the limiter opens a new window after the old one ends", () => {
    let t = 0;
    const l = createRateLimiter(1, 1000, () => t);
    expect(l.allow("a")).toBe(true);
    expect(l.allow("a")).toBe(false);
    t = 1000;
    expect(l.allow("a")).toBe(true);
  });

  it("never has more than 2 upstream requests in flight", async () => {
    let now = 0;
    let peak = 0;
    const h = createHandler({
      fetch: (async () => {
        now += 1;
        peak = Math.max(peak, now);
        await new Promise((r) => setTimeout(r, 5));
        now -= 1;
        return new Response("p");
      }) as unknown as typeof fetch,
    });
    const targets = Array.from({ length: 8 }, (_, i) => `https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/00000000${String(i).padStart(2, "0")}`);
    await Promise.all(targets.map((t) => h(req(t))));
    expect(peak).toBeLessThanOrEqual(PROXY_MAX_UPSTREAM_IN_FLIGHT);
  });

  it("is not an open relay: no body, no header or path is forwarded", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const h = createHandler({
      fetch: (async (url: string, init: RequestInit) => {
        seen.push({ url, init });
        return new Response("p");
      }) as unknown as typeof fetch,
    });
    await h(req(CAPTURE, { headers: { Authorization: "Bearer secret", Cookie: "a=b" } }));
    expect(seen).toHaveLength(1);
    expect(seen[0]?.init.body).toBeUndefined();
    expect(JSON.stringify(seen[0]?.init.headers)).not.toMatch(/secret|Cookie/i);
  });
});

describe("local proxy", () => {
  it("serves an allow-listed capture and refuses others over real HTTP", async () => {
    const upstream = vi.fn(async () => new Response("<p>capture</p>", { status: 200 }));
    const server = startLocalProxy(0, {} as NodeJS.ProcessEnv, upstream as unknown as typeof fetch);
    await new Promise((r) => server.once("listening", r));
    const addr = server.address();
    const port = typeof addr === "object" && addr !== null ? addr.port : 0;
    try {
      const ok = await fetch(`http://127.0.0.1:${port}/?url=${encodeURIComponent(CAPTURE)}`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe("<p>capture</p>");
      const bad = await fetch(`http://127.0.0.1:${port}/?url=${encodeURIComponent("https://example.org/")}`);
      expect(bad.status).toBe(403);
      expect(upstream).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });

  it("passes the Origin header on, so ALLOW_ORIGIN works behind the local server", async () => {
    const upstream = vi.fn(async () => new Response("x", { status: 200 }));
    const server = startLocalProxy(0, { ALLOW_ORIGIN: "https://me.github.io" } as NodeJS.ProcessEnv, upstream as unknown as typeof fetch);
    await new Promise((r) => server.once("listening", r));
    const addr = server.address();
    const port = typeof addr === "object" && addr !== null ? addr.port : 0;
    try {
      const url = `http://127.0.0.1:${port}/?url=${encodeURIComponent(CAPTURE)}`;
      expect((await fetch(url, { headers: { Origin: "https://other.example" } })).status).toBe(403);
      expect((await fetch(url, { headers: { Origin: "https://me.github.io" } })).status).toBe(200);
      expect(upstream).toHaveBeenCalledTimes(1);
    } finally {
      server.close();
    }
  });
});
