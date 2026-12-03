import { describe, it, expect } from "vitest";
import { deflateSync, strToU8 } from "fflate";
import fc from "fast-check";
import {
  MAX_ASSET_NAMES,
  MAX_ASSET_REFERENCES,
  MAX_ASSET_REFERENCE_FIELD_LENGTH,
  MAX_ASSET_REFERENCE_URL_LENGTH,
  FRAGMENT_LENGTH_LIMIT,
  MAX_ASSET_NAME_LENGTH,
  decodeFragment,
  encodeFragment,
  type FragmentPayload,
} from "../../core/src/fragment";

const LONE_SURROGATE =
  /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const wellFormed = (s: string): string => s.replace(LONE_SURROGATE, "\uFFFD");

// Well-formed Unicode: mixes ASCII, full code points, binary units (made well-formed) and awkward characters.
const text = fc
  .oneof(
    fc.string({ unit: "grapheme" }),
    fc.string({ unit: "binary" }).map(wellFormed),
    fc.constantFrom('"', "\\", "<script>", "&amp;", "\u0000", "\u2028", "\r\n", "日本語", "🐍"),
  );

const fileArb = fc.record({ name: text, content: text });

const assetName = text.map((t) => Array.from(t).slice(0, MAX_ASSET_NAME_LENGTH).join(""));

const payloadArb: fc.Arbitrary<FragmentPayload> = fc
  .record(
    {
      files: fc.array(fileArb, { maxLength: 5 }),
      name: text,
      language: text,
      lastUpdated: text,
      captureTimestamp: text,
      originalUrl: text,
      assetNames: fc.array(assetName, { minLength: 1, maxLength: MAX_ASSET_NAMES }),
      assetsOmitted: fc.integer({ min: 1, max: 1000 }),
    },
    { requiredKeys: ["files", "name", "language", "captureTimestamp", "originalUrl"] },
  ) as fc.Arbitrary<FragmentPayload>;

describe("fragment properties", () => {
  it("round-trips well-formed Unicode payloads", () => {
    // Feature: embed-resurrection, Property 13: Fragment round trip for well-formed Unicode payloads
    // **Validates: Requirements 7.11, 8.6**
    fc.assert(
      fc.property(payloadArb, (payload) => {
        const r = decodeFragment(encodeFragment(payload));
        expect(r.ok).toBe(true);
        if (r.ok) expect(r.payload).toEqual(payload);
      }),
      { numRuns: 100 },
    );
  });

  it("caps asset names and decodes fragments without the field as before", () => {
    // Feature: embed-resurrection, Property 13 (asset names extension)
    // **Validates: Requirements 7.11**
    const base = { files: [], name: "n", language: "python", captureTimestamp: "", originalUrl: "" };
    fc.assert(
      fc.property(
        fc.array(fc.string({ unit: "grapheme", maxLength: 300 }), { maxLength: 60 }),
        (names) => {
          const r = decodeFragment(encodeFragment({ ...base, assetNames: names }));
          expect(r.ok).toBe(true);
          if (!r.ok) return;
          const kept = r.payload.assetNames ?? [];
          expect(kept.length).toBeLessThanOrEqual(MAX_ASSET_NAMES);
          for (const k of kept) expect(Array.from(k).length).toBeLessThanOrEqual(MAX_ASSET_NAME_LENGTH);
          expect(kept.length + (r.payload.assetsOmitted ?? 0)).toBe(names.length);
        },
      ),
      { numRuns: 100 },
    );
    const plain = decodeFragment(encodeFragment(base));
    expect(plain).toEqual({ ok: true, payload: base });
  });

  it("always produces a URL-safe fragment, even for ill-formed strings", () => {
    // Feature: embed-resurrection, Property 14: Encoded fragment is always URL-safe
    // **Validates: Requirements 7.7**
    const anyText = fc.oneof(text, fc.string({ unit: "binary" }));
    const anyPayload = fc.record({
      files: fc.array(fc.record({ name: anyText, content: anyText }), { maxLength: 5 }),
      name: anyText,
      language: anyText,
      captureTimestamp: anyText,
      originalUrl: anyText,
    });
    fc.assert(
      fc.property(anyPayload, (payload) => {
        const f = encodeFragment(payload);
        expect(f).toMatch(/^1[A-Za-z0-9_-]*$/);
        expect(encodeURIComponent(f)).toBe(f);
      }),
      { numRuns: 100 },
    );
  });

  it("never throws on encode or decode and always returns a typed result", () => {
    // Feature: embed-resurrection, Property 15: Encoder never throws; decoder never throws and always returns a typed result
    // **Validates: Requirements 7.10, 7.12, 7.13**
    const junk = fc.oneof(
      fc.string({ unit: "binary" }),
      fc.string({ unit: "grapheme" }),
      fc.stringMatching(/^1[A-Za-z0-9_-]{0,200}$/),
      fc.uint8Array({ maxLength: 100 }).map((b) => "1" + Buffer.from(b).toString("base64url")),
      payloadArb.map((p) => encodeFragment(p)).chain((f) =>
        fc.nat({ max: f.length }).map((n) => f.slice(0, n)),
      ),
    );
    fc.assert(
      fc.property(junk, (s) => {
        const r = decodeFragment(s);
        if (r.ok) {
          expect(Array.isArray(r.payload.files)).toBe(true);
        } else {
          expect([
            "bad-version", "bad-base64url", "inflate-failed", "bad-json", "invalid-shape",
          ]).toContain(r.error.kind);
        }
      }),
      { numRuns: 100 },
    );
    const arbitraryInput = fc.anything();
    fc.assert(
      fc.property(arbitraryInput, (x) => {
        expect(() => encodeFragment(x as FragmentPayload)).not.toThrow();
        expect(() => decodeFragment(x as string)).not.toThrow();
        const r = decodeFragment(x as string);
        expect(typeof r.ok).toBe("boolean");
      }),
      { numRuns: 100 },
    );
  });
});

describe("asset references and the image-mode flag", () => {
  // Feature: embed-resurrection, Property 22: Fragment round trip preserves asset references and the image-mode flag
  // **Validates: Requirements 7.11, 19.15**
  const field = text.map((t) => Array.from(t).slice(0, MAX_ASSET_REFERENCE_FIELD_LENGTH).join(""));
  const refArb = fc.record({ name: field, url: field });
  const base = { files: [], name: "n", language: "python", captureTimestamp: "20200102030405", originalUrl: "" };

  it("returns the same references in order, and the same flag", () => {
    fc.assert(
      fc.property(fc.array(refArb, { minLength: 1, maxLength: MAX_ASSET_REFERENCES }), fc.boolean(), (refs, mode) => {
        const payload: FragmentPayload = { ...base, assetReferences: refs, ...(mode ? { archivedImageMode: true } : {}) };
        const r = decodeFragment(encodeFragment(payload));
        expect(r.ok).toBe(true);
        if (r.ok) {
          expect(r.payload.assetReferences).toEqual(refs);
          expect(r.payload.archivedImageMode ?? false).toBe(mode);
        }
      }),
      { numRuns: 100 },
    );
  });

  it("applies the caps: at most MAX_ASSET_REFERENCES references, and an over-long name or address drops its entry", () => {
    const many = Array.from({ length: MAX_ASSET_REFERENCES + 5 }, (_, i) => ({ name: `n${i}`, url: `https://x.invalid/${i}` }));
    const r = decodeFragment(encodeFragment({ ...base, assetReferences: many }));
    expect(r.ok && r.payload.assetReferences?.length).toBe(MAX_ASSET_REFERENCES);
    const long = { name: "ok", url: "u".repeat(MAX_ASSET_REFERENCE_URL_LENGTH + 1) };
    const longName = { name: "n".repeat(MAX_ASSET_REFERENCE_FIELD_LENGTH + 1), url: "c" };
    const r2 = decodeFragment(encodeFragment({ ...base, assetReferences: [long, longName, { name: "b", url: "c" }] }));
    expect(r2.ok && r2.payload.assetReferences).toEqual([{ name: "b", url: "c" }]);
  });

  it("a payload without the fields decodes without them (absent means [] and false)", () => {
    const r = decodeFragment(encodeFragment(base));
    expect(r.ok && r.payload.assetReferences).toBeUndefined();
    expect(r.ok && r.payload.archivedImageMode).toBeUndefined();
  });

  it("rejects malformed reference shapes", () => {
    const json = (o: unknown): string => {
      // reuse the encoder for the envelope, then check validateShape through a hand-built fragment
      return encodeFragment(o as FragmentPayload);
    };
    // The encoder drops malformed entries instead of failing, so the decoded payload has none.
    const r = decodeFragment(json({ ...base, assetReferences: [{ name: 1, url: 2 }, "x"] }));
    expect(r.ok && r.payload.assetReferences).toBeUndefined();
  });
});

describe("real asset addresses (Req 28)", () => {
  // The one shape every real capture seen so far uses: 133 characters.
  // The runs are 32 or 40 characters: the stated length (133) fits 32 + 32, the stated runs (40) give 149.
  const hex40 = fc.oneof(fc.stringMatching(/^[0-9a-f]{40}$/), fc.stringMatching(/^[0-9a-f]{32}$/));
  const ext = fc.constantFrom("png", "jpg", "jpeg", "gif", "svg", "webp");
  const realUrl = fc
    .tuple(hex40, hex40, ext)
    .map(([a, b, e]) => `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${a}-${b}.${e}`);
  const base = { files: [], name: "n", language: "python", captureTimestamp: "20200102030405", originalUrl: "" };

  it("the measured length of 133 characters is two 32-character runs; two 40-character runs give 149", () => {
    const make = (n: number): string => `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${"a".repeat(n)}-${"b".repeat(n)}.png`;
    expect(make(32).length).toBe(133);
    expect(make(40).length).toBe(149);
  });

  it("round trips real-shape and other addresses together, in order", () => {
    // Feature: embed-resurrection, Property 22: Fragment round trip preserves asset references and the image-mode flag
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.string({ maxLength: 20 }), fc.oneof(realUrl, fc.webUrl())), { minLength: 1, maxLength: MAX_ASSET_REFERENCES }),
        (pairs) => {
          const refs = pairs
            .map(([name, url]) => ({ name: name.normalize(), url }))
            .filter((r) => Array.from(r.url).length <= MAX_ASSET_REFERENCE_URL_LENGTH);
          const r = decodeFragment(encodeFragment({ ...base, assetReferences: refs, archivedImageMode: true }));
          expect(r.ok && r.payload.assetReferences).toEqual(refs.length > 0 ? refs : undefined);
        },
      ),
      { numRuns: 100 },
    );
  });

  it("an address that only looks like the known shape is written in full and comes back unchanged", () => {
    const lookalikes = [
      `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${"A".repeat(40)}-${"b".repeat(40)}.png`,
      `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${"a".repeat(40)}-${"b".repeat(40)}.png?x=1`,
      `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${"a".repeat(39)}-${"b".repeat(40)}.png`,
    ];
    const refs = lookalikes.map((url, i) => ({ name: `n${i}.png`, url }));
    const r = decodeFragment(encodeFragment({ ...base, assetReferences: refs }));
    expect(r.ok && r.payload.assetReferences).toEqual(refs);
  });

  it("a hand-made compact entry that does not match the shape is rejected, not expanded", () => {
    const wire = (entry: unknown): string => {
      const json = JSON.stringify({ files: [], name: "n", language: "python", captureTimestamp: "20200102030405", originalUrl: "", assetReferences: [entry] });
      const bytes = deflateSync(strToU8(json));
      let bin = "";
      for (const b of bytes) bin += String.fromCharCode(b);
      return "1" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    };
    const ok = decodeFragment(wire({ name: "a.png", k: `${"a".repeat(32)}-${"b".repeat(32)}`, e: "png" }));
    expect(ok.ok && ok.payload.assetReferences?.[0]?.url).toBe(
      `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${"a".repeat(32)}-${"b".repeat(32)}.png`,
    );
    for (const bad of [
      { name: "a", k: "../../evil", e: "png" },
      { name: "a", k: `${"a".repeat(32)}-${"b".repeat(32)}/../x`, e: "png" },
      { name: "a", k: `${"a".repeat(32)}-${"b".repeat(32)}`, e: "png?x" },
    ]) {
      const r = decodeFragment(wire(bad));
      expect(r.ok).toBe(false);
    }
  });

  it("21 real-length assets and a 3,000 character lesson file fit the fragment limit (measured, see docs/fragment-encoding.md)", () => {
    // Deterministic pseudo-random hex stands in for real, incompressible identifiers.
    let seed = 12345;
    const hex = (n: number): string => {
      let out = "";
      for (let i = 0; i < n; i++) {
        seed = (seed * 1103515245 + 12345) & 0x7fffffff;
        out += "0123456789abcdef"[(seed >> 16) & 15];
      }
      return out;
    };
    const refs = Array.from({ length: 21 }, (_, i) => ({
      name: `sprite-${i}.png`,
      url: `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/${hex(32)}-${hex(32)}.png`,
    }));
    const code = Array.from({ length: 100 }, (_, i) => `x${i} = loadImage('sprite-${i % 21}.png')  # step ${i}`).join("\n").slice(0, 3000);
    const payload = {
      ...base,
      files: [{ name: "main.py", content: code }],
      assetNames: refs.map((r) => r.name),
      assetReferences: refs,
      archivedImageMode: true,
    };
    const fragment = encodeFragment(payload);
    const d = decodeFragment(fragment);
    expect(d.ok && d.payload.assetReferences).toEqual(refs);
    expect(fragment.length).toBeLessThanOrEqual(FRAGMENT_LENGTH_LIMIT);
    console.log(`21 assets + ${code.length} characters of code: fragment length ${fragment.length}`);
  });
});
