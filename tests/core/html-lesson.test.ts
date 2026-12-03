import { describe, expect, it } from "vitest";
import {
  BLANK_IMAGE,
  BRIDGE_SCRIPT,
  assembleHtml,
  chooseHtmlPage,
  htmlFramePolicy,
  normalizeRef,
  originOf,
  scanHtmlLesson,
  validOrigins,
} from "../../core/src/html-lesson";
import { makeShow, parseFromFrame, parseToFrame } from "../../core/src/frame-messages";
import { classifyLessonFidelity } from "../../core/src/fidelity";

const f = (name: string, content: string) => ({ name, content });

describe("names", () => {
  it.each([
    ["style.css", "", "style.css"],
    ["./style.css", "", "style.css"],
    ["/style.css", "sub", "style.css"],
    ["img/a%20b.png?x=1#top", "", "img/a b.png"],
    ["../up.js", "sub", "up.js"],
    ["a/./b//c.css", "", "a/b/c.css"],
  ])("normalizeRef(%j, %j) is %j", (value, dir, expected) => {
    expect(normalizeRef(value, dir)).toBe(expected);
  });
  it("a reference that climbs out of the lesson has no name", () => {
    expect(normalizeRef("../../x.js", "a")).toBeNull();
    expect(normalizeRef("?x=1", "")).toBeNull();
  });
  it("chooses index.html, then the first page with text, then the first page", () => {
    expect(chooseHtmlPage([f("a.html", "x"), f("index.html", "y")])).toBe("index.html");
    expect(chooseHtmlPage([f("a.html", " "), f("b.htm", "x")])).toBe("b.htm");
    expect(chooseHtmlPage([f("a.html", ""), f("b.html", "")])).toBe("a.html");
    expect(chooseHtmlPage([f("main.py", "x")])).toBeNull();
  });
  it("reads origins and skips namespaces", () => {
    expect(originOf("https://Cdn.Example.com/x.js?y")).toEqual({ origin: "https://cdn.example.com", host: "cdn.example.com" });
    expect(originOf("//img.example.org:8080/a.png")).toEqual({ origin: "https://img.example.org:8080", host: "img.example.org:8080" });
    expect(originOf("http://www.w3.org/2000/svg")).toBeNull();
    expect(originOf("style.css")).toBeNull();
    expect(originOf("javascript:alert(1)")).toBeNull();
  });
});

describe("assembling a page", () => {
  it("puts a style sheet and a script inline and removes the src", () => {
    const a = assembleHtml([
      f("index.html", '<!DOCTYPE html><html><head><link rel="stylesheet" href="style.css"></head><body><p id="x">hi</p><script src="calc.js"></script></body></html>'),
      f("style.css", "p { color: red; }"),
      f("calc.js", "document.getElementById('x').textContent = '2 + 2 = ' + (2 + 2);"),
    ]);
    expect(a.page).toBe("index.html");
    expect(a.html.startsWith("<!doctype html>\n")).toBe(true);
    expect(a.html).toContain("<style>p { color: red; }</style>");
    expect(a.html).toContain("<script>document.getElementById('x')");
    expect(a.html).not.toContain('href="style.css"');
    expect(a.html).not.toContain('src="calc.js"');
    expect(a.missing).toEqual([]);
    expect(a.hosts).toEqual([]);
    expect(a.html.match(/<!doctype/gi)).toHaveLength(1);
  });

  it("puts the bridge first in the head, once", () => {
    const a = assembleHtml([f("index.html", "<html><head><title>t</title></head><body></body></html>")]);
    expect(a.html.indexOf(BRIDGE_SCRIPT)).toBeGreaterThan(a.html.indexOf("<head>"));
    expect(a.html.indexOf(BRIDGE_SCRIPT)).toBeLessThan(a.html.indexOf("<title>"));
    expect(a.html.split(BRIDGE_SCRIPT)).toHaveLength(2);
    expect(assembleHtml([f("index.html", "plain text")]).html.split(BRIDGE_SCRIPT)).toHaveLength(2);
  });

  it("keeps a deferred script's order and runs it after the body", () => {
    const a = assembleHtml([
      f("index.html", '<html><head><script defer src="a.js"></script><script defer src="b.js"></script></head><body><p>x</p></body></html>'),
      f("a.js", "window.order=[1];"),
      f("b.js", "window.order.push(2);"),
    ]);
    const iBody = a.html.indexOf("</body>");
    expect(a.html.indexOf("window.order=[1]")).toBeGreaterThan(a.html.indexOf("<p>x</p>"));
    expect(a.html.indexOf("window.order=[1]")).toBeLessThan(a.html.indexOf("window.order.push(2)"));
    expect(a.html.indexOf("window.order.push(2)")).toBeLessThan(iBody);
    expect(a.html).not.toContain("defer");
  });

  it("does not let an inlined script end its element or open a comment", () => {
    const a = assembleHtml([f("index.html", '<script src="x.js"></script>'), f("x.js", 'var s = "</script><b>"; // <!-- c')]);
    expect(a.html).toContain('"<\\/script><b>"');
    expect(a.html).toContain("<\\!-- c");
    expect(a.html.match(/<\/script>/g)).toHaveLength(2);
  });

  it("resolves images to assets or to data, and everything else to the empty image", () => {
    const refs = [{ name: "dog photo.png", url: "https://trinket.io/proxy/https://trinket-user-assets.trinket.io/aa-bb.png" }];
    const files = [
      f("index.html", '<img src="dog%20photo.png"><img src="logo.svg"><img src="gone.png"><img src="DOG PHOTO.PNG">'),
      f("logo.svg", '<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
    ];
    const off = assembleHtml(files, undefined, { assetRefs: refs });
    expect(off.assetsUsed).toEqual(["dog photo.png"]);
    expect(off.missing).toEqual(["gone.png"]);
    expect(off.html).toContain(`src="${BLANK_IMAGE}"`);
    expect(off.html).toContain("data:image/svg+xml;charset=utf-8,");
    expect(off.hosts).toEqual([]);
    const on = assembleHtml(files, undefined, { assetRefs: refs, assetUrls: new Map([["dog photo.png", "https://web.archive.org/web/2im_/https://x/y.png"]]) });
    expect(on.html).toContain('src="https://web.archive.org/web/2im_/https://x/y.png"');
  });

  it("an absolute asset address is an asset, not a host", () => {
    const url = "https://trinket.io/proxy/https://trinket-user-assets.trinket.io/aa-bb.png";
    const a = assembleHtml([f("index.html", `<img src="${url}">`)], undefined, { assetRefs: [{ name: "pic.png", url }] });
    expect(a.assetsUsed).toEqual(["pic.png"]);
    expect(a.hosts).toEqual([]);
  });

  it("rewrites url() and @import in style sheets, style elements and style attributes", () => {
    const refs = [{ name: "bg.png", url: "https://x/bg.png" }];
    const a = assembleHtml(
      [
        f("index.html", '<link rel="stylesheet" href="main.css"><style>body{background:url(bg.png)}</style><div style="background: url(\'bg.png\')"></div>'),
        f("main.css", '@import "base.css";\n.a{background:url("bg.png")} .b{background:url(missing.png)} .c{background:url(https://cdn.example.com/x.png)}'),
        f("base.css", "h1{color:blue}"),
      ],
      undefined,
      { assetRefs: refs },
    );
    expect(a.html).toContain("h1{color:blue}");
    expect(a.html).not.toContain("@import");
    expect(a.assetsUsed).toEqual(["bg.png"]);
    expect(a.missing).toEqual(["missing.png"]);
    expect(a.hosts).toEqual([{ origin: "https://cdn.example.com", host: "cdn.example.com", kinds: ["image"] }]);
    expect(a.html).not.toMatch(/url\(\s*['"]?bg\.png/);
  });

  it("lists external hosts by kind and mentions in scripts, and ignores namespaces and anchors", () => {
    const a = assembleHtml([
      f(
        "index.html",
        '<iframe src="https://video.example.net/embed/1"></iframe><img src="//blog.example.org/p.jpg"><script src="http://lib.example.com/x.js"></script>' +
          '<link rel="stylesheet" href="https://fonts.example.com/css"><a href="https://news.example.com/story">story</a>' +
          '<svg xmlns="http://www.w3.org/2000/svg"></svg><script>fetch("https://api.example.io/data")</script>',
      ),
    ]);
    expect(a.hosts.map((h) => [h.origin, h.kinds])).toEqual([
      ["http://lib.example.com", ["script"]],
      ["https://api.example.io", ["text in a script"]],
      ["https://blog.example.org", ["image"]],
      ["https://fonts.example.com", ["style sheet"]],
      ["https://video.example.net", ["frame"]],
    ]);
    expect(a.linksOut).toEqual(["https://news.example.com/story"]);
    expect(a.html).toContain('data-afterclass-link="https://news.example.com/story"');
    expect(a.html).not.toContain('href="https://news.example.com/story"');
  });

  it("links between pages go through the bridge", () => {
    const a = assembleHtml(
      [f("index.html", '<a href="about.html#team" target="_blank">About</a><a href="#top">Top</a><a href="mailto:a@b.c">m</a>'), f("about.html", "<p>about</p>")],
    );
    expect(a.pages).toEqual(["index.html", "about.html"]);
    expect(a.html).toContain('<a href="#" data-afterclass-page="about.html">About</a>');
    expect(a.html).toContain('<a href="#top">Top</a>');
    expect(a.html).toContain('<a href="mailto:a@b.c">');
    expect(a.linksOut).toEqual([]);
    const second = assembleHtml([f("index.html", "x"), f("about.html", "<p>about</p>")], "about.html");
    expect(second.page).toBe("about.html");
    expect(second.html).toContain("<p>about</p>");
  });

  it("removes base and meta refresh, and says so", () => {
    const a = assembleHtml([f("index.html", '<head><base href="https://x.example.com/"><meta http-equiv="Refresh" content="0;url=https://y.example.com/"><meta charset="utf-8"></head>')]);
    expect(a.html).not.toContain("<base");
    expect(a.html).not.toMatch(/refresh/i);
    expect(a.html).toContain('<meta charset="utf-8">');
    expect(a.notes.join(" ")).toContain("meta refresh");
  });

  it("reads quoted values that hold '>' and tags that are never closed", () => {
    const a = assembleHtml([f("index.html", '<img alt="a > b" src="gone.png"><p>1 < 2 and <b</p><div')]);
    expect(a.html).toContain('alt="a > b"');
    expect(a.missing).toEqual(["gone.png"]);
    expect(a.html).toContain("1 < 2 and");
    expect(a.html.endsWith("<div")).toBe(true);
  });

  it("keeps entities in attribute values as written and escapes what it adds", () => {
    const a = assembleHtml([f("index.html", '<img alt="Tom &amp; Jerry" src="gone.png"><a href="https://x.example.com/?a=1&amp;b=2">x</a><div style="background:url(gone.png)" title="1 &lt; 2"></div>')]);
    expect(a.html).toContain('alt="Tom &amp; Jerry"');
    expect(a.html).toContain('data-afterclass-link="https://x.example.com/?a=1&amp;b=2"');
    expect(a.html).toContain('title="1 &lt; 2"');
  });

  it("a lesson without an .html file has no page", () => {
    const a = assembleHtml([f("main.py", "print(1)")]);
    expect(a.page).toBeNull();
    expect(a.html).toBe("");
  });

  it("works from a subdirectory", () => {
    const a = assembleHtml([f("site/index.html", '<link rel="stylesheet" href="css/s.css">'), f("site/css/s.css", "a{background:url(../img/x.svg)}"), f("site/img/x.svg", "<svg/>")]);
    expect(a.html).toContain("<style>");
    expect(a.html).toContain("data:image/svg+xml");
    expect(a.missing).toEqual([]);
  });
});

describe("the policy", () => {
  it("with no origins allows no request", () => {
    const p = htmlFramePolicy();
    expect(p).toContain("default-src 'none'");
    expect(p).toContain("connect-src 'none'");
    expect(p).toContain("frame-src 'none'");
    expect(p).toContain("img-src data:");
    expect(p).not.toMatch(/https?:/);
    expect(p).toContain("form-action 'none'");
  });
  it("names an allowed origin and web.archive.org only when asked", () => {
    const p = htmlFramePolicy({ origins: ["https://blog.example.org", "javascript:x", "*", "https://a.example.com:81"], archiveImages: true });
    expect(new Set(p.match(/https?:\/\/[^\s;]+/g))).toEqual(new Set(["https://a.example.com:81", "https://blog.example.org", "https://web.archive.org"]));
    expect(validOrigins(["https://blog.example.org", "javascript:x", "*", "https://a.example.com:81", "HTTPS://B.EXAMPLE.COM"])).toEqual([
      "https://a.example.com:81",
      "https://b.example.com",
      "https://blog.example.org",
    ]);
    expect(p).toContain("img-src data: https://a.example.com:81 https://blog.example.org https://web.archive.org");
    expect(p).not.toContain("javascript");
    expect(htmlFramePolicy({ origins: ["https://blog.example.org"] })).not.toContain("web.archive.org");
    expect(p.split("; ").find((d) => d.startsWith("script-src"))).toContain("'unsafe-eval'");
    expect(p.replace(/script-src[^;]*/, "")).not.toContain("unsafe-eval");
  });
});

describe("the class of an html lesson", () => {
  const cls = (files: { name: string; content: string }[], extra: object = {}) => classifyLessonFidelity({ files, language: "html", ...extra }, { type: "html" });
  it("runs here for a page that needs nothing", () => {
    const r = cls([f("index.html", "<h1>hi</h1>"), f("style.css", "")]);
    expect(r.fidelityClass).toBe("runs here");
    expect(r.runner).toBe("html");
    expect(r.runOffered).toBe(true);
  });
  it("runs with notes for images, hosts, missing files and links out", () => {
    const r = cls(
      [f("index.html", '<img src="a.png"><img src="https://img.example.org/x.png"><script src="nope.js"></script><a href="https://x.example.com/">x</a>')],
      { assetNames: ["a.png"], assetReferences: [{ name: "a.png", url: "https://trinket.io/x/a.png" }] },
    );
    expect(r.fidelityClass).toBe("runs with notes");
    const text = r.notes.join("\n");
    expect(text).toContain("a.png");
    expect(text).toContain("img.example.org");
    expect(text).toContain("nope.js");
    expect(text).toContain("1 link leads out");
  });
  it("cannot run here without a page, with the cause named", () => {
    const none = cls([f("main.py", "print(1)")]);
    expect(none.fidelityClass).toBe("cannot run here");
    expect(none.causes).toEqual(["no .html file in the lesson"]);
    expect(none.runOffered).toBe(false);
    const empty = cls([f("index.html", "  \n"), f("other.html", "")]);
    expect(empty.fidelityClass).toBe("cannot run here");
    expect(empty.causes).toEqual(["every .html file is empty"]);
  });
  it("agrees with the scan the runner page reads", () => {
    const files = [f("index.html", '<img src="https://img.example.org/x.png">'), f("two.html", '<link rel="stylesheet" href="s.css">')];
    const scan = scanHtmlLesson(files);
    expect(scan.hosts.map((h) => h.host)).toEqual(["img.example.org"]);
    expect(scan.missing).toEqual(["s.css"]);
    expect(cls(files).fidelityClass).toBe("runs with notes");
  });
});

describe("frame messages", () => {
  it("accept exactly the shapes", () => {
    expect(parseToFrame(makeShow("default-src 'none'", "<p>x</p>"))).toEqual(makeShow("default-src 'none'", "<p>x</p>"));
    expect(parseToFrame({ ...makeShow("a", "b"), version: 2 })).toBeNull();
    expect(parseToFrame({ ...makeShow("a", "b"), type: "other" })).toBeNull();
    expect(parseToFrame(null)).toBeNull();
    expect(parseFromFrame({ protocol: "afterclass-lesson-frame", version: 1, type: "frame-status", state: "shown" })).not.toBeNull();
    expect(parseFromFrame({ protocol: "afterclass-lesson-frame", version: 1, type: "frame-status", state: "other" })).toBeNull();
    expect(parseFromFrame({ protocol: "afterclass-lesson-frame", version: 1, type: "page-link", name: "a.html" })).not.toBeNull();
    expect(parseFromFrame({ protocol: "afterclass-lesson-frame", version: 1, type: "link-out", url: 5 })).toBeNull();
  });
});
