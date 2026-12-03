import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { assembleHtml, htmlFramePolicy, scanHtmlLesson, validOrigins, BRIDGE_SCRIPT } from "../../core/src/html-lesson";
import { classifyLessonFidelity } from "../../core/src/fidelity";

const f = (name: string, content: string) => ({ name, content });

const junk = fc.oneof(
  fc.string({ unit: "binary", maxLength: 200 }),
  fc.constantFrom("<", "<a", '<a href="', "<script", "<script src=x", "</script", "<style>", "<!--", "<!", '<img src="', "url(", "@import", "&amp;", "<link rel=stylesheet href=", "\0", "<>", "</", "<a b=c d='e"),
);
const htmlish = fc.array(junk, { maxLength: 12 }).map((a) => a.join(""));
const fileName = fc.oneof(fc.constantFrom("index.html", "a.html", "style.css", "x.js", "pic.png", "sub/page.htm", "../x.html", ""), fc.string({ maxLength: 12 }));
const fileList = fc.array(fc.record({ name: fileName, content: htmlish }), { maxLength: 5 });

describe("Property 26: assembly never throws, is stable, and leaves reference-free text unchanged", () => {
  it("never throws for any files, any page name, any assets", () => {
    fc.assert(
      fc.property(fileList, fc.option(fileName, { nil: undefined }), (files, page) => {
        const a = assembleHtml(files, page, { assetRefs: [{ name: "pic.png", url: "https://x.invalid/pic.png" }] });
        expect(typeof a.html).toBe("string");
        scanHtmlLesson(files);
      }),
      { numRuns: 400 },
    );
    for (const bad of [null, undefined, [null], [{ name: 5, content: 1 }]]) {
      expect(() => assembleHtml(bad as never)).not.toThrow();
      expect(() => scanHtmlLesson(bad as never)).not.toThrow();
    }
  });

  const word = fc.constantFrom("alpha", "beta", "x", " ", "\n", "1 < 2", "a & b", "&amp;", "<p>", "</p>", "<b>", "<i class=\"c\">", "<!-- c -->", "<br>");
  it("text with no resource, script, style or link is unchanged apart from the doctype and the bridge", () => {
    fc.assert(
      fc.property(fc.array(word, { maxLength: 15 }), (parts) => {
        const src = parts.join("");
        const out = assembleHtml([f("index.html", src)]).html;
        expect(out.startsWith("<!doctype html>\n")).toBe(true);
        expect(out.slice("<!doctype html>\n".length).replace(BRIDGE_SCRIPT, "")).toBe(src);
      }),
      { numRuns: 300 },
    );
  });

  const ref = fc.constantFrom("a.png", "gone.png", "dir/b.css", "./c.js", "style.css", "calc.js", "Pic.PNG", "https://cdn.example.com/x.js", "data:image/gif;base64,AAAA", "#top", "../up.png", "x.png?v=2");
  const tag = fc.tuple(fc.constantFrom("img", "script", "link", "video", "source", "div"), ref).map(([t, r]) => {
    if (t === "img") return `<img src="${r}">`;
    if (t === "script") return `<script src="${r}"></script>`;
    if (t === "link") return `<link rel="stylesheet" href="${r}">`;
    if (t === "video") return `<video poster="${r}"></video>`;
    if (t === "source") return `<source src="${r}">`;
    return `<div style="background:url(${r})"></div>`;
  });
  const files = [f("a.png", "x"), f("style.css", "a{background:url(gone.png)}"), f("calc.js", "var a=1;"), f("dir/b.css", "b{}"), f("c.js", "var c;"), f("up.png", "x")];

  it("assembling an assembled page gives the same page", () => {
    fc.assert(
      fc.property(fc.array(tag, { maxLength: 6 }), (tags) => {
        const once = assembleHtml([f("index.html", `<html><head></head><body>${tags.join("")}</body></html>`), ...files]).html;
        const twice = assembleHtml([f("index.html", once)]).html;
        expect(twice).toBe(once);
      }),
      { numRuns: 200 },
    );
  });

  describe("Property 27: no relative reference survives assembly", () => {
    it("every resource value in the output is data, a fragment, an address with a host or about:blank, and the unresolved are listed", () => {
      fc.assert(
        fc.property(fc.array(tag, { maxLength: 8 }), (tags) => {
          const a = assembleHtml([f("index.html", tags.join("")), ...files]);
          for (const m of a.html.matchAll(/\b(?:src|href|poster|background|data)="([^"]*)"/g)) {
            expect(m[1]).toMatch(/^(?:data:|#|about:|https?:|\/\/|mailto:|tel:|javascript:)/);
          }
          const css = [...a.html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>|\bstyle="([^"]*)"/g)].map((m) => m[1] ?? m[2] ?? "").join("\n");
          for (const m of css.replace(/&quot;/g, '"').replace(/data:[^"')]*/g, "data:").matchAll(/url\(\s*["']?([^"')]*)["']?\s*\)/g)) {
            expect(m[1]).toMatch(/^(?:data:|#|about:|https?:|\/\/)/);
          }
          if (tags.some((t) => /"gone\.png"|\(gone\.png\)/.test(t))) expect(a.missing).toContain("gone.png");
        }),
        { numRuns: 300 },
      );
    });
  });
});

describe("Property 28: the policy names exactly the allowed origins", () => {
  const origin = fc.oneof(
    fc.tuple(fc.constantFrom("http", "https"), fc.constantFrom("a.example.com", "B.Example.org", "cdn.test", "127.0.0.1"), fc.option(fc.integer({ min: 1, max: 65535 }), { nil: undefined })).map(([s, h, p]) => `${s}://${h}${p === undefined ? "" : `:${p}`}`),
    fc.string({ maxLength: 20 }),
    fc.constantFrom("*", "'self'", "data:", "javascript:alert(1)", "https://", "https://a b", "https://x;script-src *", "ftp://x.test"),
  );
  it("names only valid origins, with no change from the order, and the archive only when asked", () => {
    fc.assert(
      fc.property(fc.array(origin, { maxLength: 8 }), fc.boolean(), (list, archive) => {
        const valid = validOrigins(list);
        const p = htmlFramePolicy({ origins: list, archiveImages: archive });
        const named = new Set(p.match(/https?:\/\/[^\s;]+/g) ?? []);
        const expected = new Set([...valid, ...(archive ? ["https://web.archive.org"] : [])]);
        expect(named).toEqual(expected);
        expect(htmlFramePolicy({ origins: [...list].reverse(), archiveImages: archive })).toBe(p);
        expect(p.replace(/script-src[^;]*/, "")).not.toContain("unsafe-eval");
        expect(p.split("; ").map((d) => d.split(" ")[0])).toEqual([
          "default-src", "script-src", "style-src", "img-src", "font-src", "media-src", "connect-src", "frame-src", "object-src", "base-uri", "form-action",
        ]);
        expect(p).not.toMatch(/[*]/);
      }),
      { numRuns: 400 },
    );
  });
});

describe("Property 29: the classifier and the assembler agree", () => {
  const page = fc.record({
    name: fc.constantFrom("index.html", "two.html", "x.js", "main.py"),
    content: fc.oneof(fc.constant(""), fc.constant("  \n"), fc.constant("<p>plain</p>"), fc.constant('<img src="https://img.example.org/a.png">'), fc.constant('<script src="nope.js"></script>'), fc.constant('<a href="https://x.example.com/">x</a>'), fc.constant('<img src="pic.png">')),
  });
  it("cannot run here exactly when no non-empty .html file; runs here exactly when the scan finds nothing", () => {
    fc.assert(
      fc.property(fc.array(page, { maxLength: 4 }), fc.boolean(), (list, withAsset) => {
        const assetNames = withAsset ? ["pic.png"] : [];
        const assetReferences = withAsset ? [{ name: "pic.png", url: "https://trinket.io/x/pic.png" }] : [];
        const r = classifyLessonFidelity({ files: list, language: "html", assetNames, assetReferences }, { type: "html" });
        const pages = list.filter((x) => /\.html?$/.test(x.name));
        const anyText = pages.some((x) => x.content.trim() !== "");
        expect(r.fidelityClass === "cannot run here").toBe(!anyText);
        if (anyText) {
          const scan = scanHtmlLesson(list, assetReferences);
          const nothing = scan.assetsUsed.length + scan.hosts.length + scan.missing.length + scan.linksOut.length + scan.notes.length === 0;
          expect(r.fidelityClass === "runs here").toBe(nothing);
          expect(r.runOffered).toBe(true);
        } else expect(r.runOffered).toBe(false);
        expect(r.runner).toBe("html");
      }),
      { numRuns: 300 },
    );
  });
});
