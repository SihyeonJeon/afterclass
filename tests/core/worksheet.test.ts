import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { PROXY_RATE_LIMIT } from "../../proxy/src/handler";
import { WORKSHEET_PAUSE_MS, buildWorksheetBlock, recoverQueue, worksheetCountText, type ItemState, type QueueItem } from "../../core/src/worksheet";

const items = (n: number): QueueItem[] => Array.from({ length: n }, (_, i) => ({ key: `k${i}` }));

describe("recoverQueue (Req 56.2)", () => {
  it("has one request in flight, and pauses between requests but not after the last", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const log: string[] = [];
    const summary = await recoverQueue({
      items: items(4),
      fetchOne: async (it) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        log.push(`fetch ${it.key}`);
        await Promise.resolve();
        inFlight -= 1;
        return { ok: true };
      },
      onState: () => {},
      sleep: async (ms) => void log.push(`sleep ${ms}`),
    });
    expect(maxInFlight).toBe(1);
    expect(log).toEqual(["fetch k0", `sleep ${WORKSHEET_PAUSE_MS}`, "fetch k1", `sleep ${WORKSHEET_PAUSE_MS}`, "fetch k2", `sleep ${WORKSHEET_PAUSE_MS}`, "fetch k3"]);
    expect(summary).toEqual({ read: 4, failed: 0, cancelled: 0, stopped: false });
    expect(WORKSHEET_PAUSE_MS).toBe(2000);
  });

  it("gives each item a state word in order, and records a failure with its reason and carries on", async () => {
    const states = new Map<string, ItemState[]>();
    const summary = await recoverQueue({
      items: items(3),
      fetchOne: async (it) => (it.key === "k1" ? { ok: false, reason: "The proxy could not be reached." } : { ok: true }),
      onState: (it, s) => states.set(it.key, [...(states.get(it.key) ?? []), s]),
      sleep: async () => {},
    });
    expect(states.get("k0")?.map((s) => s.phase)).toEqual(["waiting", "fetching", "read"]);
    expect(states.get("k1")?.map((s) => s.phase)).toEqual(["waiting", "fetching", "failed"]);
    expect(states.get("k1")?.at(-1)?.reason).toBe("The proxy could not be reached.");
    expect(states.get("k2")?.at(-1)?.phase).toBe("read");
    expect(summary).toMatchObject({ read: 2, failed: 1 });
  });

  it("counts a rejected request as a failure and carries on", async () => {
    const summary = await recoverQueue({
      items: items(2),
      fetchOne: async (it) => {
        if (it.key === "k0") throw new Error("boom");
        return { ok: true };
      },
      onState: () => {},
      sleep: async () => {},
    });
    expect(summary).toMatchObject({ read: 1, failed: 1 });
  });

  it("stops after the request in hand when cancelled, and marks the rest cancelled without asking for them", async () => {
    const controller = new AbortController();
    const asked: string[] = [];
    const final = new Map<string, string>();
    const summary = await recoverQueue({
      items: items(5),
      signal: controller.signal,
      fetchOne: async (it) => {
        asked.push(it.key);
        if (it.key === "k1") controller.abort(); // the visitor presses Cancel during the second request
        return { ok: true };
      },
      onState: (it, s) => final.set(it.key, s.phase),
      sleep: async () => {},
    });
    expect(asked).toEqual(["k0", "k1"]);
    expect([...final.values()]).toEqual(["read", "read", "cancelled", "cancelled", "cancelled"]);
    expect(summary).toEqual({ read: 2, failed: 0, cancelled: 3, stopped: true });
  });

  it("a cancel during the pause ends the pause at once", async () => {
    const controller = new AbortController();
    const started = Date.now();
    const asked: string[] = [];
    const run = recoverQueue({
      items: items(3),
      signal: controller.signal,
      fetchOne: async (it) => {
        asked.push(it.key);
        return { ok: true };
      },
      onState: () => {},
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      pauseMs: 5000,
    });
    setTimeout(() => controller.abort(), 30);
    const summary = await run;
    expect(Date.now() - started).toBeLessThan(1000);
    expect(asked).toEqual(["k0"]);
    expect(summary.stopped).toBe(true);
  });

  it("asks for every item exactly once, for any number of items and any pattern of failures (property)", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.boolean(), { maxLength: 12 }), async (outcomes) => {
        const asked: string[] = [];
        const list = outcomes.map((_, i) => ({ key: `k${i}` }));
        const summary = await recoverQueue({
          items: list,
          fetchOne: async (it) => {
            asked.push(it.key);
            return outcomes[Number(it.key.slice(1))] ? { ok: true } : { ok: false, reason: "x" };
          },
          onState: () => {},
          sleep: async () => {},
        });
        expect(asked).toEqual(list.map((i) => i.key));
        expect(summary.read + summary.failed).toBe(list.length);
        expect(summary.read).toBe(outcomes.filter(Boolean).length);
      }),
      { numRuns: 100 },
    );
  });
});

describe("the pause and the proxy's limit", () => {
  it("keeps one client under the proxy's requests per minute even when every answer is cached", () => {
    expect(60_000 / WORKSHEET_PAUSE_MS).toBeLessThanOrEqual(PROXY_RATE_LIMIT);
  });
});

describe("the block the author copies (Req 56.3, 56.5)", () => {
  it("maps each original address to its replacement, and says what to do for one that has none", () => {
    const text = buildWorksheetBlock([
      { address: "https://trinket.io/embed/python/007ce36640?toggleCode=true", replacementUrl: "https://x.example/runner.html#1.abc", snippet: '<iframe src="https://x.example/runner.html#1.abc"></iframe>' },
      { address: "https://trinket.io/embed/python/0123456789", note: "the proxy could not be reached; use the manual step on its lesson panel" },
    ]);
    expect(text).toBe(
      "https://trinket.io/embed/python/007ce36640?toggleCode=true\n  replacement address: https://x.example/runner.html#1.abc\n  replacement iframe: <iframe src=\"https://x.example/runner.html#1.abc\"></iframe>\n\nhttps://trinket.io/embed/python/0123456789\n  no replacement: the proxy could not be reached; use the manual step on its lesson panel\n",
    );
    expect(buildWorksheetBlock([])).toBe("");
  });
  it("says how many embeds there are and how many have a capture", () => {
    expect(worksheetCountText(14, 14)).toBe("14 distinct embeds found; 14 have a capture to read.");
    expect(worksheetCountText(1, 0)).toBe("1 distinct embed found; 0 have a capture to read.");
    expect(worksheetCountText(3, 1)).toBe("3 distinct embeds found; 1 has a capture to read.");
  });
});
