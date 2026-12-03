import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CAPTURE_CUTOFF,
  buildEntries,
  decideRow,
  parseCdxLine,
  renderIndex,
} from "../../core/src/index-build";
import { decodeShard, resolveReferences, type IndexManifest, type IndexSource } from "../../core/src/index-lookup";
import type { EmbedReference, TypeSegment } from "../../core/src/types";
import { parseReferences } from "../../core/src/parse-refs";
import { build as buildCaptureUrl, validate as validateCaptureUrl } from "../../core/src/wayback-url";
import { cdxUrl } from "../../scripts/build-index";

const row = (id: string, ts: string, query = "", type = "python", status = "200", mime = "text/html"): string =>
  `https://trinket.io/embed/${type}/${id}${query} ${ts} ${status} ${mime}`;

describe("row decisions", () => {
  it("accepts a capture and keeps the exact original URL with its query string", () => {
    const d = decideRow(parseCdxLine(row("007ce36640", "20190304101112", "?toggleCode=true&start=result")));
    expect(d).toEqual({
      ok: true,
      entry: {
        trinketId: "007ce36640",
        type: "python",
        newestCaptureTimestamp: "20190304101112",
        originalUrl: "https://trinket.io/embed/python/007ce36640?toggleCode=true&start=result",
        httpStatus: 200,
      },
    });
  });

  it.each([
    ["not four fields", "https://trinket.io/embed/python/007ce36640 20190304101112", "malformed row"],
    ["short timestamp", row("007ce36640", "2019"), "timestamp not 14 digits"],
    ["status 302", row("007ce36640", "20190304101112", "", "python", "302"), "status not 200"],
    ["warc/revisit", row("007ce36640", "20190304101112", "", "python", "200", "warc/revisit"), "media type not text/html"],
    ["post-shutdown notice", row("007ce36640", "20260901000000"), "after capture cutoff"],
    ["shutdown day", row("007ce36640", CAPTURE_CUTOFF), "after capture cutoff"],
    ["http scheme", "http://trinket.io/embed/python/007ce36640 20190304101112 200 text/html", "not an https://trinket.io/embed/ URL"],
    ["other host", "https://example.org/embed/python/007ce36640 20190304101112 200 text/html", "not an https://trinket.io/embed/ URL"],
    ["14-hex id", row("5bd87309252b50", "20190304101112"), "ID is not 10, 12 or 24 hex characters"],
    ["22-hex id", row("5bd87309252b505228f1eb", "20190304101112"), "ID is not 10, 12 or 24 hex characters"],
    ["upper-case 24-hex id", row("5BD87309252B505228F1EBE4", "20190304101112"), "ID is not 10, 12 or 24 hex characters"],
    ["no id", "https://trinket.io/embed/python?start=result 20190304101112 200 text/html", "no ID in the path"],
    ["unrecognized type", row("007ce36640", "20190304101112", "", "glowscript-blocks"), "type not recognized"],
    ["extra path", "https://trinket.io/embed/python/007ce36640/extra 20190304101112 200 text/html", "path continues after the ID"],
  ])("skips %s", (_n, line, reason) => {
    expect(decideRow(parseCdxLine(line))).toEqual({ ok: false, reason });
  });

  it("takes the type from the address, not from the query that returned the row", () => {
    const d = decideRow(parseCdxLine(row("007ce36640", "20190304101112", "", "python3")));
    expect(d.ok && d.entry.type).toBe("python3");
  });

  it("keeps the last eligible capture before the cutoff, not the day of the notice", () => {
    expect(decideRow(parseCdxLine(row("007ce36640", "20260830235958"))).ok).toBe(true);
  });
});

describe("24-character IDs (Req 29)", () => {
  const id24 = "5bd87309252b505228f1ebe4";
  it("an eligible row with a 24-character ID becomes an entry, with its sharePage query kept", () => {
    const d = decideRow(parseCdxLine(row(id24, "20250101000000", "?sharePage=true&start=result", "python3")));
    expect(d).toEqual({
      ok: true,
      entry: {
        trinketId: id24,
        type: "python3",
        newestCaptureTimestamp: "20250101000000",
        originalUrl: `https://trinket.io/embed/python3/${id24}?sharePage=true&start=result`,
        httpStatus: 200,
      },
    });
  });

  it("the entry survives a shard, the lookup and the capture URL", async () => {
    const built = buildEntries(new Map<TypeSegment, string[]>([["python3", [row(id24, "20250101000000", "?sharePage=true", "python3")]]]));
    expect(built.entries).toHaveLength(1);
    const { files } = renderIndex(built.entries, built.totalsByType, [], "2026-12-03");
    expect([...files.keys()].sort()).toEqual(["5b.json", "manifest.json"]);
    const manifest = JSON.parse(files.get("manifest.json") ?? "{}") as IndexManifest;
    const source: IndexSource = {
      loadManifest: async () => ({ ok: true, manifest }),
      loadShard: async (p) => {
        const decoded = decodeShard(JSON.parse(files.get(`${p}.json`) ?? "null"));
        return decoded === null ? { ok: false } : { ok: true, entries: decoded };
      },
    };
    const [r] = await resolveReferences(parseReferences(`https://trinket.io/embed/python3/${id24}?sharePage=true`), source);
    expect(r?.status).toBe("recoverable");
    expect(r?.entry?.trinketId).toBe(id24);
    const url = buildCaptureUrl("20250101000000", r?.entry?.originalUrl ?? "");
    expect(url).toBe(`https://web.archive.org/web/20250101000000id_/https://trinket.io/embed/python3/${id24}?sharePage=true`);
    expect(validateCaptureUrl(url)).toEqual({ ok: true });
  });
});

describe("best capture per ID", () => {
  it("prefers the latest eligible capture and never a post-cutoff one", () => {
    const built = buildEntries(
      new Map<TypeSegment, string[]>([
        ["python", [row("aaaaaaaaaa", "20190101000000"), row("aaaaaaaaaa", "20230101000000", "?x=1"), row("aaaaaaaaaa", "20260905000000"), row("bbbbbbbbbb", "20260905000000")]],
      ]),
    );
    expect(built.entries).toHaveLength(1);
    expect(built.entries[0]).toMatchObject({ trinketId: "aaaaaaaaaa", newestCaptureTimestamp: "20230101000000", originalUrl: "https://trinket.io/embed/python/aaaaaaaaaa?x=1" });
    expect(built.skipped["after capture cutoff"]).toBe(2);
  });

  // Feature: embed-resurrection, Property: newest eligible capture per ID is kept; every entry is found by lookup
  it("keeps the newest eligible capture per ID, and lookup finds every entry", async () => {
    const idArb = fc.oneof(fc.stringMatching(/^[0-9a-f]{10}$/), fc.stringMatching(/^[0-9a-f]{12}$/), fc.stringMatching(/^[0-9a-f]{24}$/));
    const rowArb = fc.record({
      id: idArb,
      ts: fc.integer({ min: 20150101, max: 20261231 }).chain((d) => fc.constant(`${d}120000`)),
      q: fc.constantFrom("", "?a=1", "?b=2"),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(rowArb, { maxLength: 60 }), async (rows) => {
        const lines = rows.map((r) => row(r.id, r.ts, r.q));
        const built = buildEntries(new Map<TypeSegment, string[]>([["python", lines]]));
        const expected = new Map<string, string>();
        for (const r of rows) if (r.ts < CAPTURE_CUTOFF && (expected.get(r.id) ?? "") < r.ts) expected.set(r.id, r.ts);
        expect(new Map(built.entries.map((e) => [e.trinketId, e.newestCaptureTimestamp]))).toEqual(expected);
        for (const e of built.entries) expect(e.newestCaptureTimestamp < CAPTURE_CUTOFF).toBe(true);
        // order of rows does not matter
        const reversed = buildEntries(new Map<TypeSegment, string[]>([["python", [...lines].reverse()]]));
        expect(reversed.entries.map((e) => e.trinketId)).toEqual(built.entries.map((e) => e.trinketId));
        expect(reversed.entries.map((e) => e.newestCaptureTimestamp)).toEqual(built.entries.map((e) => e.newestCaptureTimestamp));
        // round trip through shards and the lookup
        const { files } = renderIndex(built.entries, built.totalsByType, [], "2026-12-03");
        const manifest = JSON.parse(files.get("manifest.json") ?? "{}") as IndexManifest;
        const source: IndexSource = {
          loadManifest: async () => ({ ok: true, manifest }),
          loadShard: async (p) => {
            const text = files.get(`${p}.json`);
            const decoded = text === undefined ? null : decodeShard(JSON.parse(text));
            return decoded === null ? { ok: false } : { ok: true, entries: decoded };
          },
        };
        const refs: EmbedReference[] = built.entries.map((e) => ({ trinketId: e.trinketId, typeSegment: "unspecified", occurrenceCount: 1 }));
        const results = await resolveReferences(refs, source);
        results.forEach((r, i) => {
          expect(r.status).toBe("recoverable");
          expect(r.entry).toEqual(built.entries[i]);
        });
      }),
      { numRuns: 100 },
    );
  });
});

describe("rendering", () => {
  const entries = buildEntries(new Map<TypeSegment, string[]>([["python", [row("00aa000011", "20190304101112", "?q=1"), row("ffbb000011", "20200304101112")]], ["html", [row("00aa000012", "20190304101112", "", "html")]]])).entries;

  it("is byte-identical for identical input", () => {
    const a = renderIndex(entries, { python: 2, html: 1 }, [], "2026-12-03");
    const b = renderIndex([...entries].reverse(), { python: 2, html: 1 }, [], "2026-12-03");
    expect([...a.files]).toEqual([...b.files]);
  });

  it("writes the five-tuple and records completeness", () => {
    const full = renderIndex(entries, { python: 2, html: 1 }, [], "2026-12-03");
    expect(JSON.parse(full.files.get("00.json") ?? "[]")).toEqual([
      ["00aa000011", "python", "20190304101112", "https://trinket.io/embed/python/00aa000011?q=1", 200],
      ["00aa000012", "html", "20190304101112", "https://trinket.io/embed/html/00aa000012", 200],
    ]);
    expect(full.manifest).toMatchObject({ complete: true, missing: [], entryCount: 3, shardPrefixes: ["00", "ff"], captureCutoff: CAPTURE_CUTOFF });
    const partial = renderIndex(entries, { python: 2 }, ["python3: page 2 (last status 503)", "R: page count unavailable"], "2026-12-03");
    expect(partial.manifest.complete).toBe(false);
    expect(partial.manifest.missing).toEqual(["R: page count unavailable", "python3: page 2 (last status 503)"]);
  });
});

describe("CDX query shape", () => {
  it("asks for the newest eligible capture per URL key, page by page", () => {
    const u = new URL(cdxUrl("python", 3));
    expect(u.searchParams.get("url")).toBe("trinket.io/embed/python/");
    expect(u.searchParams.get("matchType")).toBe("prefix");
    expect(u.searchParams.getAll("filter")).toEqual(["statuscode:200", "mimetype:text/html"]);
    expect(u.searchParams.get("collapse")).toBe("urlkey");
    expect(u.searchParams.get("sort")).toBe("reverse");
    expect(u.searchParams.get("to")).toBe("20260830235959");
    expect(u.searchParams.get("page")).toBe("3");
    expect(new URL(cdxUrl("R", "count")).searchParams.get("showNumPages")).toBe("true");
  });
});
