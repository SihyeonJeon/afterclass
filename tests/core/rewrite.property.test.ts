import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { documentKind, findEmbedRanges, rewriteDocument, type Replacement } from "../../core/src/rewrite";
import { embedKey, parseReferences } from "../../core/src/parse-refs";
import { referenceKey } from "../../app/src/ui/batch-state";

const hex = (n: number) => fc.stringMatching(new RegExp(`^[0-9a-f]{${n}}$`));
const id = fc.oneof(hex(10), hex(12), hex(24));
const type = fc.constantFrom("python", "python3", "html", "blocks");
const query = fc.constantFrom("", "?toggleCode=true", "?showInstructions=true&start=result", "#top");
/** Text that cannot hold, or join with its neighbours into, an embed address or a hex ID. */
const filler = fc.array(fc.constantFrom(" ", "\n", ",", ";", "g", "h", "x", "Z", "é", "日", "\u{1F47B}", "<p>", "</p>", "# Title", "- item", "[a](", ")"), { maxLength: 8 }).map((a) => a.join(""));

type Piece = { kind: "text"; text: string } | { kind: "embed"; shape: "iframe" | "address" | "markdown"; type: string; id: string; query: string };
const piece: fc.Arbitrary<Piece> = fc.oneof(
  filler.map((text) => ({ kind: "text", text }) as Piece),
  fc.record({ kind: fc.constant("embed" as const), shape: fc.constantFrom("iframe" as const, "address" as const, "markdown" as const), type, id, query }),
);
const address = (p: Extract<Piece, { kind: "embed" }>) => `https://trinket.io/embed/${p.type}/${p.id}${p.query}`;
const render = (p: Piece): string =>
  p.kind === "text"
    ? p.text
    : p.shape === "iframe"
      ? `<iframe src="${address(p)}" width="100%" height="356" frameborder="0"></iframe>`
      : p.shape === "markdown"
        ? `[run it](${address(p)})`
        : address(p);

const SNIPPET = (n: string): string => `<iframe src="https://example.org/afterclass/runner.html#1.${n}" title="Archived" sandbox="allow-scripts"></iframe>`;
const URL_OF = (n: string): string => `https://example.org/afterclass/runner.html#1.${n}`;
const mapFor = (pieces: Piece[], take: (i: number) => boolean): Map<string, Replacement> => {
  const m = new Map<string, Replacement>();
  pieces.forEach((p, i) => {
    if (p.kind === "embed" && take(i)) m.set(embedKey(p.type, p.id), { url: URL_OF(p.id), snippet: SNIPPET(p.id) });
  });
  return m;
};

describe("embedKey agrees with the batch state's key", () => {
  it("for every reference parseReferences finds in an address", () => {
    fc.assert(
      fc.property(type, id, (t, i) => {
        const [ref] = parseReferences(`https://trinket.io/embed/${t}/${i}`);
        expect(ref).toBeDefined();
        expect(embedKey(t, i)).toBe(referenceKey(ref!));
      }),
    );
    const [odd] = parseReferences("https://trinket.io/embed/widgets/007ce36640");
    expect(embedKey("widgets", "007ce36640")).toBe(referenceKey(odd!));
  });
});

describe("rewriteDocument", () => {
  // Feature: embed-resurrection, Property 30: A rewrite touches only the replaced ranges
  it("replaces each chosen embed and copies every other byte (constructed documents)", () => {
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 14 }), fc.array(fc.boolean(), { minLength: 14, maxLength: 14 }), (pieces, choose) => {
        const text = pieces.map(render).join(" ");
        const rendered = pieces.map(render);
        // The map is keyed by embed, so every occurrence of a chosen embed is replaced.
        const chosenKeys = new Set(pieces.flatMap((p, i) => (p.kind === "embed" && choose[i] ? [embedKey(p.type, p.id)] : [])));
        const map = new Map<string, Replacement>();
        for (const p of pieces) if (p.kind === "embed" && chosenKeys.has(embedKey(p.type, p.id))) map.set(embedKey(p.type, p.id), { url: URL_OF(p.id), snippet: SNIPPET(p.id) });
        const expected = pieces
          .map((p, i) => {
            if (p.kind === "text" || !chosenKeys.has(embedKey(p.type, p.id))) return rendered[i]!;
            return p.shape === "iframe" ? SNIPPET(p.id) : p.shape === "markdown" ? `[run it](${URL_OF(p.id)})` : URL_OF(p.id);
          })
          .join(" ");
        const out = rewriteDocument(text, map);
        expect(out.text).toBe(expected);
        expect(out.replaced).toBe(pieces.filter((p) => p.kind === "embed" && chosenKeys.has(embedKey(p.type, p.id))).length);
        expect(out.kept.length).toBe(pieces.filter((p) => p.kind === "embed").length - out.replaced);
      }),
      { numRuns: 300, verbose: true },
    );
  });

  // Feature: embed-resurrection, Property 30: A rewrite touches only the replaced ranges
  it("keeps the gaps between ranges byte for byte, in any text (arbitrary documents)", () => {
    const messy = fc.array(fc.oneof(fc.string({ unit: "grapheme" }), fc.constantFrom("<iframe src=\"https://trinket.io/embed/python/007ce36640?x=1\"></iframe>", "https://trinket.io/embed/python3/0123456789ab", "007ce36640", "<iframe", "</iframe>", "trinket.io/embed/")), { maxLength: 10 }).map((a) => a.join(""));
    fc.assert(
      fc.property(messy, (text) => {
        const ranges = findEmbedRanges(text);
        const map = new Map<string, Replacement>(ranges.map((r) => [r.key, { url: "U", snippet: "S" }]));
        let expected = "";
        let at = 0;
        for (const r of ranges) {
          expect(r.start).toBeGreaterThanOrEqual(at);
          expected += text.slice(at, r.start) + (r.kind === "iframe" ? "S" : "U");
          at = r.end;
        }
        expected += text.slice(at);
        expect(rewriteDocument(text, map).text).toBe(expected);
      }),
      { numRuns: 500, verbose: true },
    );
  });

  // Feature: embed-resurrection, Property 30: A rewrite touches only the replaced ranges
  it("with an empty map the output equals the input, and never throws", () => {
    fc.assert(
      fc.property(fc.string({ unit: "grapheme" }), fc.array(piece, { maxLength: 8 }), (junk, pieces) => {
        const text = junk + pieces.map(render).join("\n") + junk;
        const out = rewriteDocument(text, new Map());
        expect(out.text).toBe(text);
        expect(out.replaced).toBe(0);
      }),
      { numRuns: 200 },
    );
    expect(rewriteDocument(undefined as unknown as string, new Map()).text).toBe("");
  });

  // Feature: embed-resurrection, Property 31: A rewrite is idempotent
  it("rewriting the output again with the same map changes nothing, and no mapped address is left", () => {
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 14 }), fc.array(fc.boolean(), { minLength: 14, maxLength: 14 }), (pieces, choose) => {
        const text = pieces.map(render).join("\n");
        const map = mapFor(pieces, (i) => choose[i] ?? false);
        // Every occurrence of a mapped embed is replaced, so none of its addresses is left.
        const once = rewriteDocument(text, map);
        const twice = rewriteDocument(once.text, map);
        expect(twice.text).toBe(once.text);
        expect(twice.replaced).toBe(0);
        for (const r of findEmbedRanges(once.text)) expect(map.has(r.key)).toBe(false);
      }),
      { numRuns: 300, verbose: true },
    );
  });
});

describe("findEmbedRanges", () => {
  it("takes the whole iframe element when the address is in its opening tag, and only the address elsewhere", () => {
    const text = 'A <iframe src="https://trinket.io/embed/python/007ce36640?toggleCode=true" width="100%"></iframe> and https://trinket.io/embed/html/0123456789ab.';
    const ranges = findEmbedRanges(text);
    expect(ranges.map((r) => [r.kind, text.slice(r.start, r.end)])).toEqual([
      ["iframe", '<iframe src="https://trinket.io/embed/python/007ce36640?toggleCode=true" width="100%"></iframe>'],
      ["address", "https://trinket.io/embed/html/0123456789ab"],
    ]);
  });
  it("does not take the full stop or comma that ends a sentence as part of an address", () => {
    const text = "See https://trinket.io/embed/python/007ce36640?toggleCode=true. Or https://trinket.io/embed/python/0123456789ab, then stop";
    const out = rewriteDocument(text, new Map([[embedKey("python", "007ce36640"), { url: "U", snippet: "S" }], [embedKey("python", "0123456789ab"), { url: "V", snippet: "S" }]]));
    expect(out.text).toBe("See U. Or V, then stop");
  });
  it("leaves an iframe that is not an embed, and a bare ID, alone", () => {
    expect(findEmbedRanges('<iframe src="https://example.org/x"></iframe> 007ce36640')).toEqual([]);
  });
  it("lists an embed with no replacement as kept", () => {
    const out = rewriteDocument("https://trinket.io/embed/python/007ce36640 https://trinket.io/embed/python/0123456789", new Map([[embedKey("python", "007ce36640"), { url: "U", snippet: "S" }]]));
    expect(out.text).toBe("U https://trinket.io/embed/python/0123456789");
    expect(out.kept.map((k) => k.address)).toEqual(["https://trinket.io/embed/python/0123456789"]);
  });
});

describe("documentKind", () => {
  it.each([
    ['<p><iframe src="x"></iframe></p>', "html"],
    ["# Week 3\n\nSee [the lesson](https://trinket.io/embed/python/007ce36640)", "markdown"],
    ["- https://trinket.io/embed/python/007ce36640", "markdown"],
    ["https://trinket.io/embed/python/007ce36640\n007ce36641", "plain"],
  ])("reads %j as %s", (text, kind) => {
    expect(documentKind(text)).toBe(kind);
  });
});
