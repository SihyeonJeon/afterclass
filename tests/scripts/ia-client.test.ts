import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BACKOFF_MAX_DELAY_MS, backoffDelayMs } from "../../core/src/backoff";
import { buildUserAgent, loadConfig } from "../../scripts/config";
import { createIaClient, IaRequestError } from "../../scripts/ia-client";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ia-client-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const noSleep = async (): Promise<void> => {};
const ok = (body: string): Response => new Response(body, { status: 200 });
const UA = buildUserAgent(undefined);

describe("user agent and config", () => {
  it("names the project and holds no personal detail", () => {
    expect(UA).toContain("embed-resurrection/");
    expect(UA).not.toMatch(/@/);
  });
  it("adds the contact URL only when configured", () => {
    expect(buildUserAgent("https://example.org/project")).toContain("+https://example.org/project");
    expect(loadConfig({ CONTACT_URL: "https://example.org/p" } as NodeJS.ProcessEnv, join(dir, "none.json")).contactUrl).toBe("https://example.org/p");
    expect(loadConfig({ CONTACT_URL: "not a url" } as NodeJS.ProcessEnv, join(dir, "none.json")).contactUrl).toBeUndefined();
  });
  it("refuses to send anything without a User-Agent", () => {
    expect(() => createIaClient({ userAgent: " ", cacheDir: dir })).toThrow();
  });
});

describe("ia-client", () => {
  it("sends the User-Agent header", async () => {
    let seen: Headers | undefined;
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      fetch: (async (_u: unknown, init?: RequestInit) => {
        seen = new Headers(init?.headers);
        return ok("x");
      }) as typeof fetch,
    });
    await client.getText("https://web.archive.org/a");
    expect(seen?.get("user-agent")).toBe(UA);
  });

  it("never has more than 2 requests in flight, across callers", async () => {
    let now = 0;
    let peak = 0;
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      maxInFlight: 5, // asking for more is capped at 2
      fetch: (async () => {
        now += 1;
        peak = Math.max(peak, now);
        await new Promise((r) => setTimeout(r, 5));
        now -= 1;
        return ok("x");
      }) as typeof fetch,
    });
    await Promise.all(Array.from({ length: 8 }, (_, i) => client.getText(`https://web.archive.org/${i}`)));
    expect(peak).toBeLessThanOrEqual(2);
    expect(client.peakInFlight).toBeLessThanOrEqual(2);
  });

  it("retries 503 then succeeds, waiting longer each time", async () => {
    const statuses = [503, 504, 503, 200];
    const waits: number[] = [];
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      sleep: async (ms) => void waits.push(ms),
      fetch: (async () => {
        const s = statuses.shift() ?? 200;
        return new Response("body", { status: s });
      }) as typeof fetch,
    });
    const r = await client.getText("https://web.archive.org/r");
    expect(r.text).toBe("body");
    expect(client.requestsSent).toBe(4);
    expect(waits).toEqual([...waits].sort((a, b) => a - b));
    expect(waits.length).toBe(3);
  });

  it("gives up at the cap and reports the URL and the last status", async () => {
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      maxRetries: 2,
      sleep: noSleep,
      fetch: (async () => new Response("", { status: 503 })) as typeof fetch,
    });
    const err = await client.getText("https://web.archive.org/never").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IaRequestError);
    expect((err as IaRequestError).url).toBe("https://web.archive.org/never");
    expect((err as IaRequestError).lastStatus).toBe(503);
    expect(client.requestsSent).toBe(3);
    expect(readdirSync(dir)).toEqual([]); // a failure is never cached
  });

  it("does not retry a 404", async () => {
    const client = createIaClient({ userAgent: UA, cacheDir: dir, sleep: noSleep, fetch: (async () => new Response("", { status: 404 })) as typeof fetch });
    await expect(client.getText("https://web.archive.org/x")).rejects.toMatchObject({ lastStatus: 404 });
    expect(client.requestsSent).toBe(1);
  });

  it("retries a network failure", async () => {
    let n = 0;
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      sleep: noSleep,
      fetch: (async () => {
        if (n++ === 0) throw new Error("socket hang up");
        return ok("fine");
      }) as typeof fetch,
    });
    expect((await client.getText("https://web.archive.org/n")).text).toBe("fine");
  });

  it("a cache hit sends no request, also for a second client", async () => {
    const make = (): ReturnType<typeof createIaClient> =>
      createIaClient({ userAgent: UA, cacheDir: dir, fetch: (async () => ok("once")) as typeof fetch });
    const a = make();
    expect((await a.getText("https://web.archive.org/c")).fromCache).toBe(false);
    const b = make();
    const r = await b.getText("https://web.archive.org/c");
    expect(r).toEqual({ text: "once", fromCache: true });
    expect(b.requestsSent).toBe(0);
  });

  it("stops retrying when the time budget is used up", async () => {
    let expired = false;
    const client = createIaClient({
      userAgent: UA,
      cacheDir: dir,
      sleep: async () => void (expired = true),
      isExpired: () => expired,
      fetch: (async () => new Response("", { status: 503 })) as typeof fetch,
    });
    await expect(client.getText("https://web.archive.org/b")).rejects.toBeInstanceOf(IaRequestError);
    expect(client.requestsSent).toBe(1);
  });
});

describe("backoff", () => {
  // Feature: embed-resurrection, Property: backoff delay never decreases and respects the cap
  it("never decreases across attempts and never exceeds the cap", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 60_000 }), fc.integer({ min: 1, max: 600_000 }), (base, cap) => {
        let prev = 0;
        for (let a = 0; a < 40; a++) {
          const d = backoffDelayMs(a, base, cap);
          expect(d).toBeGreaterThanOrEqual(prev);
          expect(d).toBeLessThanOrEqual(cap);
          prev = d;
        }
      }),
      { numRuns: 100 },
    );
  });
  it("uses the shared cap by default and does not throw on junk", () => {
    expect(backoffDelayMs(100)).toBe(BACKOFF_MAX_DELAY_MS);
    expect(backoffDelayMs(Number.NaN)).toBeGreaterThanOrEqual(0);
    expect(backoffDelayMs(-5, Number.NaN, Number.POSITIVE_INFINITY)).toBe(0);
  });
});
