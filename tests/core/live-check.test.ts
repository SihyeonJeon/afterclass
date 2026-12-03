import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyLiveOutcome,
  buildAvailabilityUrl,
  liveCheckReference,
  liveCheckTargets,
  needsLiveCheck,
  readAvailability,
} from "../../core/src/live-check";
import type { EmbedReference, LookupResult } from "../../core/src/types";

const ref = (over: Partial<EmbedReference> = {}): EmbedReference => ({ trinketId: "007ce36640", typeSegment: "python", occurrenceCount: 1, ...over });
const snap = (ts: string, original = "https://trinket.io/embed/python/007ce36640", status = "200") => ({
  url: "https://trinket.io/embed/python/007ce36640",
  archived_snapshots: { closest: { status, available: true, url: `http://web.archive.org/web/${ts}/${original}`, timestamp: ts } },
});

describe("readAvailability", () => {
  it("finds a snapshot before the shutdown and returns an entry marked as live-checked", () => {
    const r = readAvailability(snap("20250211183314"), "python", "007ce36640");
    expect(r).toEqual({
      kind: "snapshot",
      entry: {
        trinketId: "007ce36640",
        type: "python",
        newestCaptureTimestamp: "20250211183314",
        originalUrl: "https://trinket.io/embed/python/007ce36640",
        httpStatus: 200,
        foundBy: "live check",
      },
    });
  });

  it("treats a snapshot at or after the cutoff as post-shutdown, not as a lesson", () => {
    expect(readAvailability(snap("20260905000000"), "python", "007ce36640")).toEqual({ kind: "post-cutoff" });
    expect(readAvailability(snap("20260831000000"), "python", "007ce36640")).toEqual({ kind: "post-cutoff" });
  });

  it("an empty answer is nothing found, and so is a non-200 snapshot", () => {
    expect(readAvailability({ url: "x", archived_snapshots: {} }, "python", "007ce36640")).toEqual({ kind: "none" });
    expect(readAvailability(snap("20250211183314", undefined, "302"), "python", "007ce36640")).toEqual({ kind: "none" });
  });

  it("an `error` member means the archive did not answer, even with empty snapshots", () => {
    const timeout = { url: "x", archived_snapshots: {}, error: { code: "timeout", message: "client timeout at 5.0 seconds" } };
    expect(readAvailability(timeout, "python", "007ce36640").kind).toBe("unavailable");
  });

  it.each([
    ["not an object", "x"],
    ["null", null],
    ["no snapshots member", { url: "x" }],
    ["bad timestamp", snap("2025")],
    ["snapshot for another embed", snap("20250211183314", "https://trinket.io/embed/python/aaaaaaaaaa")],
    ["snapshot for another host", snap("20250211183314", "https://example.org/embed/python/007ce36640")],
    ["snapshot for another type", snap("20250211183314", "https://trinket.io/embed/html/007ce36640")],
  ])("is unavailable for %s", (_n, json) => {
    expect(readAvailability(json, "python", "007ce36640").kind).toBe("unavailable");
  });

  it("reads an http original as https, as the index and the runner use", () => {
    const r = readAvailability(snap("20250211183314", "http://trinket.io/embed/python/007ce36640"), "python", "007ce36640");
    expect(r.kind === "snapshot" && r.entry.originalUrl).toBe("https://trinket.io/embed/python/007ce36640");
  });

  // Feature: embed-resurrection, Property: the availability reader never throws and never returns a post-cutoff entry
  it("never throws on arbitrary JSON and never returns an entry at or after the cutoff", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (j) => {
        const r = readAvailability(j, "python", "007ce36640");
        if (r.kind === "snapshot") expect(r.entry.newestCaptureTimestamp < "20260831000000").toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});

describe("targets and URLs", () => {
  it("asks about one type, or python then python3 for a bare ID, and nothing for an unrecognized type", () => {
    expect(liveCheckTargets(ref()).map((t) => t.url)).toEqual(["https://trinket.io/embed/python/007ce36640"]);
    expect(liveCheckTargets(ref({ typeSegment: "unspecified" })).map((t) => t.type)).toEqual(["python", "python3"]);
    expect(liveCheckTargets(ref({ typeSegment: "unrecognized", rawTypeSegment: "x" }))).toEqual([]);
  });

  it("builds the availability URL on archive.org only, with the address encoded", () => {
    const u = new URL(buildAvailabilityUrl("https://trinket.io/embed/python/007ce36640"));
    expect(u.origin).toBe("https://archive.org");
    expect(u.pathname).toBe("/wayback/available");
    expect(u.searchParams.get("url")).toBe("https://trinket.io/embed/python/007ce36640");
    expect(u.searchParams.get("timestamp")).toBe("20260830235959");
    expect(new URL(buildAvailabilityUrl("https://trinket.io/embed/python/007ce36640", "earliest")).searchParams.get("timestamp")).toBe("20140101000000");
  });
});

describe("liveCheckReference", () => {
  const answer = (map: (url: string) => unknown) => async (url: string) => map(url);

  it("found", async () => {
    const o = await liveCheckReference(ref(), answer(() => snap("20250211183314")));
    expect(o.kind).toBe("found");
  });

  it("nothing found when every question is answered with nothing", async () => {
    const o = await liveCheckReference(ref({ typeSegment: "unspecified" }), answer(() => ({ archived_snapshots: {} })));
    expect(o).toEqual({ kind: "nothing found" });
  });

  it("unavailable when the request throws or the archive reports an error", async () => {
    expect((await liveCheckReference(ref(), async () => { throw new Error("offline"); })).kind).toBe("unavailable");
    expect((await liveCheckReference(ref(), answer(() => ({ archived_snapshots: {}, error: { code: "timeout" } })))).kind).toBe("unavailable");
  });

  it("a bare ID is unavailable when python says nothing and python3 does not answer", async () => {
    const o = await liveCheckReference(ref({ typeSegment: "unspecified" }), async (url) => {
      if (url.includes("python3")) throw new Error("timeout");
      return { archived_snapshots: {} };
    });
    expect(o.kind).toBe("unavailable");
  });

  it("a bare ID is found when python3 has a capture, even if python says nothing", async () => {
    const o = await liveCheckReference(ref({ typeSegment: "unspecified" }), async (url) =>
      url.includes("python3") ? snap("20240101000000", "https://trinket.io/embed/python3/007ce36640") : { archived_snapshots: {} },
    );
    expect(o.kind === "found" && o.entry.type).toBe("python3");
  });

  it("asks again for the earliest capture when the closest one is post-shutdown", async () => {
    const asked: string[] = [];
    const o = await liveCheckReference(ref(), async (url) => {
      asked.push(new URL(url).searchParams.get("timestamp") ?? "");
      return asked.length === 1 ? snap("20260905000000") : snap("20190822010030");
    });
    expect(asked).toEqual(["20260830235959", "20140101000000"]);
    expect(o.kind === "found" && o.entry.newestCaptureTimestamp).toBe("20190822010030");
  });

  it("is nothing found when only post-shutdown captures exist", async () => {
    const o = await liveCheckReference(ref(), async () => snap("20260905000000"));
    expect(o).toEqual({ kind: "nothing found" });
  });

  it("makes no request for an unrecognized type", async () => {
    let calls = 0;
    const o = await liveCheckReference(ref({ typeSegment: "unrecognized" }), async () => { calls++; return {}; });
    expect(calls).toBe(0);
    expect(o.kind).toBe("unavailable");
  });
});

describe("applying outcomes", () => {
  const miss: LookupResult = { reference: ref(), status: "not captured" };
  it("which results need a live check", () => {
    expect(needsLiveCheck(miss)).toBe(true);
    expect(needsLiveCheck({ ...miss, capturedType: "python3" })).toBe(false);
    expect(needsLiveCheck({ reference: ref(), status: "lookup unavailable" })).toBe(false);
    expect(needsLiveCheck({ reference: ref(), status: "recoverable" })).toBe(false);
    expect(needsLiveCheck({ reference: ref({ typeSegment: "unrecognized" }), status: "not captured" })).toBe(false);
  });

  it("each outcome gives exactly one of the three statuses", () => {
    const found = readAvailability(snap("20250211183314"), "python", "007ce36640");
    if (found.kind !== "snapshot") throw new Error("setup");
    expect(applyLiveOutcome(miss, { kind: "found", entry: found.entry })).toMatchObject({ status: "recoverable", basis: "live check found" });
    expect(applyLiveOutcome(miss, { kind: "nothing found" })).toMatchObject({ status: "not captured", basis: "live check nothing" });
    expect(applyLiveOutcome(miss, { kind: "unavailable", reason: "r" })).toMatchObject({ status: "lookup unavailable", basis: "live check unavailable", liveCheckReason: "r" });
  });
});
