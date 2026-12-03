import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { deflateSync, strToU8 } from "fflate";
import {
  HANDOFF_KEY,
  MAX_HANDOFF_FRAGMENT_CHARS,
  MAX_HANDOFF_TEXT_BYTES,
  bookmarkletSource,
  bookmarkletUrl,
  decodeHandoff,
  encodeHandoff,
} from "../../core/src/handoff";

describe("handoff fragment", () => {
  it("round-trips any text, with or without a leading #", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 500, unit: "binary" }).filter((s) => s !== "" && !/[\ud800-\udfff]/.test(s)), (text) => {
        const f = encodeHandoff(text);
        expect(f.startsWith(HANDOFF_KEY)).toBe(true);
        expect(f).toMatch(/^capture=[A-Za-z0-9_-]+$/);
        expect(decodeHandoff(f)).toEqual({ ok: true, text });
        expect(decodeHandoff(`#${f}`)).toEqual({ ok: true, text });
      }),
      { numRuns: 200 },
    );
  });

  it("returns a typed error for anything else and never throws", () => {
    expect(decodeHandoff("")).toEqual({ ok: false, error: { kind: "not-handoff" } });
    expect(decodeHandoff("#other=abc")).toEqual({ ok: false, error: { kind: "not-handoff" } });
    expect(decodeHandoff("capture=!!!!")).toEqual({ ok: false, error: { kind: "bad-base64url" } });
    expect(decodeHandoff("capture=abcde")).toEqual({ ok: false, error: { kind: "bad-base64url" } });
    expect(decodeHandoff("capture=AAAA").ok).toBe(false);
    expect(decodeHandoff(`capture=${"A".repeat(MAX_HANDOFF_FRAGMENT_CHARS + 1)}`)).toMatchObject({ ok: false, error: { kind: "too-long" } });
    fc.assert(fc.property(fc.string({ maxLength: 300 }), (s) => {
      expect(() => decodeHandoff(s)).not.toThrow();
      expect(() => decodeHandoff(`capture=${s}`)).not.toThrow();
    }), { numRuns: 300 });
  });

  it("stops a small fragment that inflates past the limit", () => {
    const bomb = deflateSync(strToU8("a".repeat(MAX_HANDOFF_TEXT_BYTES + 10)));
    expect(bomb.length).toBeLessThan(10_000);
    let bin = "";
    for (const b of bomb) bin += String.fromCharCode(b);
    const fragment = `capture=${btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
    expect(decodeHandoff(fragment)).toMatchObject({ ok: false, error: { kind: "too-large" } });
  });
});

describe("bookmarklet", () => {
  const APP = "https://example.invalid/afterclass/index.html?x=1#old";

  it("is valid JavaScript, opens only the app address, and holds no lesson text", () => {
    const src = bookmarkletSource(APP);
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('"https://example.invalid/afterclass/index.html"');
    expect(src).not.toContain("x=1");
    expect(src).not.toContain("#old");
    expect(src).toContain("location.hostname!=='web.archive.org'");
    expect(src).toContain("credentials:'omit'");
    // The only network call is the fetch of the page it runs on.
    expect(src.match(/fetch\(/g)).toHaveLength(1);
    expect(src).toContain("fetch(location.href");
    expect(src.match(/window\.open\(/g)).toHaveLength(1);
  });

  it("is a javascript: address that survives being a bookmark", () => {
    const url = bookmarkletUrl(APP);
    expect(url.startsWith("javascript:")).toBe(true);
    expect(decodeURIComponent(url.slice("javascript:".length))).toBe(bookmarkletSource(APP));
    expect(url).not.toMatch(/\s/);
  });

  it("rejects an address that isn't a URL", () => {
    expect(() => bookmarkletSource("not a url")).toThrow();
  });
});
