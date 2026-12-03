import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isAllowed } from "../../proxy/src/allow";
import { build } from "../../core/src/wayback-url";

const ts = fc.stringMatching(/^\d{14}$/);
const id = fc.stringMatching(/^[0-9a-f]{10}$/);
const type = fc.constantFrom("python", "python3", "html", "glowscript", "blocks", "pygame", "music", "java", "R");

describe("allow-list", () => {
  // Feature: embed-resurrection, Property 16: Allow-list accepts exactly the capture URL shape
  it("accepts every URL the shared builder makes from a valid timestamp and trinket embed URL", () => {
    fc.assert(
      fc.property(ts, type, id, fc.constantFrom("", "?toggleCode=true", "?a=1&b=2"), (t, ty, i, q) => {
        expect(isAllowed(build(t, `https://trinket.io/embed/${ty}/${i}${q}`))).toBe(true);
      }),
      { numRuns: 500 },
    );
  });

  // Feature: embed-resurrection, Property 16: Allow-list accepts exactly the capture URL shape
  it("returns a boolean for arbitrary strings and never throws", () => {
    fc.assert(fc.property(fc.string(), (s) => typeof isAllowed(s) === "boolean"), { numRuns: 500 });
    fc.assert(fc.property(fc.anything(), (x) => typeof isAllowed(x as string) === "boolean"), { numRuns: 500 });
  });

  // Feature: embed-resurrection, Property 16: Allow-list accepts exactly the capture URL shape
  it("rejects a timestamp that is not exactly 14 digits", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^\d{1,13}$/), id, (t, i) => {
        expect(isAllowed(`https://web.archive.org/web/${t}id_/https://trinket.io/embed/python/${i}`)).toBe(false);
      }),
      { numRuns: 500 },
    );
  });

  const good = "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640?toggleCode=true";
  it("accepts the fixed examples", () => {
    expect(isAllowed(good)).toBe(true);
    expect(isAllowed("https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python3/007ce36640")).toBe(true);
  });

  it.each([
    ["other host", "https://example.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
    ["host with suffix", "https://web.archive.org.evil.example/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
    ["userinfo", "https://user@web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
    ["port", "https://web.archive.org:8443/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
    ["http", "http://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640"],
    ["no id_ flag", "https://web.archive.org/web/20240101000000/https://trinket.io/embed/python/007ce36640"],
    ["im_ flag", "https://web.archive.org/web/20240101000000im_/https://trinket.io/embed/python/007ce36640"],
    ["short timestamp", "https://web.archive.org/web/2024id_/https://trinket.io/embed/python/007ce36640"],
    ["inner host not trinket", "https://web.archive.org/web/20240101000000id_/https://example.org/embed/python/007ce36640"],
    ["inner path not embed", "https://web.archive.org/web/20240101000000id_/https://trinket.io/api/secret"],
    ["inner http", "https://web.archive.org/web/20240101000000id_/http://trinket.io/embed/python/007ce36640"],
    ["dot segments", "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/../api/secret"],
    ["encoded dot segments", "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/%2e%2e/api"],
    ["backslash", "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python\\007ce36640"],
    ["whitespace", "https://web.archive.org/web/20240101000000id_/https://trinket.io/embed/python/007ce36640 x"],
    ["other archive path", "https://web.archive.org/cdx/search/cdx?url=trinket.io/embed/python/"],
    ["archive save", "https://web.archive.org/save/https://trinket.io/embed/python/007ce36640"],
    ["empty", ""],
  ])("rejects %s", (_n, url) => {
    expect(isAllowed(url)).toBe(false);
  });
});
