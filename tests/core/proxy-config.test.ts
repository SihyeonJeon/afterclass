import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { proxyBlocks, readProxyBlocks, resolveProxyUrl, validateProxyUrl, writeProxyBlocks, PROXY_BLOCK_NAMES } from "../../core/src/proxy-config";
import { checkProxyUrl } from "../../scripts/check-proxy-url";

describe("validateProxyUrl (Req 52.2)", () => {
  it.each([undefined, "", "   "])("takes %j as no proxy", (v) => {
    expect(validateProxyUrl(v)).toEqual({ ok: true, url: undefined });
  });
  it.each(["https://afterclass-proxy.me.workers.dev/", "https://proxy.example", "https://proxy.example/fetch"])("accepts %s", (v) => {
    expect(validateProxyUrl(v, { strictHttps: true })).toEqual({ ok: true, url: v });
  });
  it.each([
    ["not a URL", "proxy.example"],
    ["credentials", "https://user:secret@proxy.example/"],
    ["a user name", "https://user@proxy.example/"],
    ["a query", "https://proxy.example/?key=1"],
    ["an empty query", "https://proxy.example/?"],
    ["a fragment", "https://proxy.example/#x"],
    ["http on a public host", "http://proxy.example/"],
    ["another scheme", "ftp://proxy.example/"],
  ])("rejects %s", (_n, v) => {
    expect(validateProxyUrl(v).ok).toBe(false);
  });
  it("accepts loopback http only when not strict", () => {
    for (const v of ["http://127.0.0.1:8787/", "http://localhost:8787/", "http://[::1]:8787/"]) {
      expect(validateProxyUrl(v).ok).toBe(true);
      expect(validateProxyUrl(v, { strictHttps: true }).ok).toBe(false);
    }
  });
  it("never prints the password", () => {
    const r = validateProxyUrl("https://user:hunter2@proxy.example/");
    expect(r.ok === false && r.message.includes("hunter2")).toBe(false);
  });

  // Feature: embed-resurrection, Property 32: Proxy address validation
  it("accepts exactly the https URLs without credentials, query and fragment (property)", () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const r = validateProxyUrl(raw, { strictHttps: true });
        let expected = false;
        const v = raw.trim();
        if (v !== "") {
          try {
            const u = new URL(v);
            expected = u.protocol === "https:" && u.username === "" && u.password === "" && u.search === "" && u.hash === "" && !v.includes("?") && !v.includes("#");
          } catch {
            expected = false;
          }
        } else expected = true;
        expect(r.ok).toBe(expected);
      }),
      { numRuns: 500, verbose: true },
    );
  });
  it("never throws and never echoes a password, for any URL with credentials (property)", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9]{3,12}$/), fc.stringMatching(/^[a-z0-9]{6,12}$/), (user, pass) => {
        const r = validateProxyUrl(`https://${user}:${pass}@proxy.example/`);
        expect(r.ok).toBe(false);
        expect(JSON.stringify(r)).not.toContain(`:${pass}@`);
      }),
      { numRuns: 100, verbose: true },
    );
  });
});

describe("resolveProxyUrl", () => {
  it("is undefined with nothing set, takes the variable first, then the constant", () => {
    expect(resolveProxyUrl({}, undefined)).toBeUndefined();
    expect(resolveProxyUrl({ VITE_PROXY_URL: "" }, undefined)).toBeUndefined();
    expect(resolveProxyUrl({}, "https://c.example/")).toBe("https://c.example/");
    expect(resolveProxyUrl({ VITE_PROXY_URL: "https://v.example/" }, "https://c.example/")).toBe("https://v.example/");
  });
  it("`none` builds with no proxy even when the constant is set, and the workflow check refuses it", () => {
    expect(resolveProxyUrl({ VITE_PROXY_URL: "none" }, "https://c.example/")).toBeUndefined();
    expect(resolveProxyUrl({ VITE_PROXY_URL: " none " }, "https://c.example/")).toBeUndefined();
    expect(() => resolveProxyUrl({ VITE_PROXY_URL: "None" }, undefined)).toThrow(/VITE_PROXY_URL/);
    expect(checkProxyUrl("none", "https://c.example/").ok).toBe(false);
    expect(checkProxyUrl("none", undefined).line).toMatch(/`none`/);
  });
  it("throws with the name of the source for a bad value", () => {
    expect(() => resolveProxyUrl({ VITE_PROXY_URL: "http://p.example/" }, undefined)).toThrow(/VITE_PROXY_URL/);
    expect(() => resolveProxyUrl({}, "https://p.example/?a=1")).toThrow(/product\.ts/);
  });
});

describe("the workflow check (Req 52.1, 52.2)", () => {
  it("passes an empty value as the manual path and a good one with its origin", () => {
    expect(checkProxyUrl("", undefined)).toMatchObject({ ok: true });
    expect(checkProxyUrl(undefined, undefined).line).toMatch(/manual step only/);
    expect(checkProxyUrl("https://p.example/x", "https://p.example/x").line).toContain("https://p.example");
  });
  it("fails when the variable and the constant the documents follow disagree", () => {
    expect(checkProxyUrl("https://p.example/", undefined).ok).toBe(false);
    expect(checkProxyUrl("https://p.example/", "https://q.example/").line).toMatch(/^VITE_PROXY_URL differs from PROXY_URL in core\/src\/product\.ts/);
    expect(checkProxyUrl("", "https://q.example/").ok).toBe(true);
    // An empty variable passes and the line names the address the build will use (Req 58.1).
    expect(checkProxyUrl("", "https://q.example/x").line).toBe("VITE_PROXY_URL is empty: the build uses https://q.example from PROXY_URL in core/src/product.ts.");
    expect(checkProxyUrl(undefined, "https://q.example/").line).toContain("https://q.example");
    // The same address with and without the trailing slash is the same address.
    expect(checkProxyUrl("https://q.example/", "https://q.example").ok).toBe(true);
  });
  it("fails a bad value with one message, and refuses local http", () => {
    for (const v of ["http://127.0.0.1:8787/", "https://u:p@p.example/", "https://p.example/?k=1"]) {
      const r = checkProxyUrl(v);
      expect(r.ok).toBe(false);
      expect(r.line).toMatch(/^VITE_PROXY_URL is not usable: /);
      expect(r.line).not.toContain(":p@");
    }
  });
});

describe("marked blocks", () => {
  it("writes each block for each state, and reads them back", () => {
    const doc = PROXY_BLOCK_NAMES.map((n) => `<!-- proxy:${n} -->\nold\n<!-- /proxy:${n} -->`).join("\n");
    for (const url of [undefined, "https://p.example/fetch"]) {
      const out = writeProxyBlocks(doc, url);
      const blocks = proxyBlocks(url);
      for (const n of PROXY_BLOCK_NAMES) expect(readProxyBlocks(out)[n]).toEqual([blocks[n]]);
      expect(writeProxyBlocks(out, url)).toBe(out);
    }
  });
  it("says in one state that nothing is deployed and in the other that a proxy is, never both", () => {
    const off = Object.values(proxyBlocks(undefined)).join("\n");
    const on = Object.values(proxyBlocks("https://p.example/")).join("\n");
    expect(off).toMatch(/not deployed|isn't\s+deployed/);
    expect(off).not.toContain("https://p.example");
    expect(on).not.toMatch(/not deployed|isn't\s+deployed/);
    expect(on).toContain("https://p.example");
    expect(on).toMatch(/manual step/);
    expect(off).toMatch(/manual step/);
  });
});
