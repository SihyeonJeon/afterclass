import { describe, it, expect } from "vitest";
import { extractLesson, decodeFilesVariant, NO_LESSON_OBJECT_MESSAGE } from "../../core/src/extract";
import { build, validate } from "../../core/src/wayback-url";

/**
 * Regression tests for the observed capture layout. The pages below are written
 * for this project (invented lesson text) but follow the layout seen in real
 * Wayback captures: an unescaped JSON object assigned in a plain <script>, then
 * other assignments. Found by checking against real captures, not by fast-check.
 */

const baseObject = {
  id: 1,
  code: "print('hi')",
  lang: "python",
  name: "Fixture",
  description: null,
  shortCode: "0123456789",
  lastUpdated: "2020-01-02T03:04:05.000Z",
  assets: [],
  settings: { testsEnabled: false },
  _owner: { id: 2 },
  hash: "x",
  snapshot: null,
  metrics: {},
};

function page(obj: object, assign = " = "): string {
  return (
    "<html><script>\nwindow.foo = 1;\n" +
    `trinketObject${assign}${JSON.stringify(obj)};\n` +
    "draftObject   = undefined;\n" +
    "</script></html>"
  );
}

describe("observed capture layout", () => {
  it("variant A: plain code is entity-decoded once; semicolons, braces and script-close text are kept", () => {
    // What a real single-file capture holds: quotes as &#39;, angle brackets as &lt; and &gt;.
    const code = [
      "import turtle",
      "t = turtle.Turtle()",
      "t.shape(&#39;turtle&#39;)",
      "if 1 &lt; 2 &amp;&amp; 3 &gt; 2: print(&quot;ok&quot;)",
      "d = {&#39;a&#39;: 1}; e = &#39;}&#39; ; f = &#39;&lt;/script&gt;&#39;",
      "print(&#39;é 日本 😀 \\n&#39;)",
    ].join("\n");
    const decoded = [
      "import turtle",
      "t = turtle.Turtle()",
      "t.shape('turtle')",
      'if 1 < 2 && 3 > 2: print("ok")',
      "d = {'a': 1}; e = '}' ; f = '</script>'",
      "print('é 日本 😀 \\n')",
    ].join("\n");
    const r = extractLesson(page({ ...baseObject, code }));
    expect(r).toEqual({
      ok: true,
      lesson: {
        files: [{ name: "main.py", content: decoded }],
        name: "Fixture",
        language: "python",
        lastUpdated: "2020-01-02T03:04:05.000Z",
        assetNames: [],
        assetReferences: [],
        shortCode: "0123456789",
      },
    });
  });

  it("a doubly escaped source is decoded one level only, a partly escaped one decodes to its quotes", () => {
    const read = (code: string): string | undefined => {
      const r = extractLesson(page({ ...baseObject, code }));
      return r.ok ? r.lesson.files[0]?.content : undefined;
    };
    // Twice escaped: one level of entities stays visible. No second pass, because a lesson that
    // really contains the text `&quot;` is written the same way once escaped.
    expect(read("print(&amp;quot;a&amp;quot;)")).toBe("print(&quot;a&quot;)");
    expect(read("x = &amp;#39;a&amp;#39;")).toBe("x = &#39;a&#39;");
    // Partly escaped: raw characters pass through and entities decode.
    expect(read("print(\"a\"); print(&quot;b&quot;); y = &lt;")).toBe('print("a"); print("b"); y = <');
    // Ampersands that start no known entity stay as written.
    expect(read("a = b & c && d; &nbsp; &amp &#39 &#xD800; &#x110000;")).toBe("a = b & c && d; &nbsp; &amp &#39 &#xD800; &#x110000;");
  });

  it.each(["=", " = ", "  =   ", "\t=\n"])("tolerates whitespace %j around =", (assign) => {
    expect(extractLesson(page(baseObject, assign)).ok).toBe(true);
  });

  it("reads JSON-escaped script-close text (<\\/script>) and \\u003c", () => {
    const text = page(baseObject).replace("print('hi')", "a<\\/script>b\\u003cc");
    const r = extractLesson(text);
    expect(r.ok && r.lesson.files[0]?.content).toBe("a</script>b<c");
  });

  it("variant B: entity-escaped JSON array of files, with entity-like text inside the files", () => {
    const files = [
      { name: "main.py", content: 'print("a < b")\nx = "&lt;"' },
      { name: "data.txt", content: "&amp;quot; ; }" },
    ];
    const code = JSON.stringify(files)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
    const r = extractLesson(page({ ...baseObject, code }));
    expect(r.ok && r.lesson.files).toEqual(files);
  });

  it("falls back to variant A when code is not a strict non-empty array of {name, content} strings", () => {
    for (const code of ["[]", '[{"name":"a"}]', '[{"name":"a","content":1}]', '{"name":"a","content":"b"}', "[1]", "print(1)"]) {
      // These contain no entity, so the decoded text is the text.
      const r = extractLesson(page({ ...baseObject, code }));
      expect(r.ok && r.lesson.files).toEqual([{ name: "main.py", content: code }]);
    }
  });

  it("a plain-text lesson whose whole source is a valid variant B array is read as variant B (documented ambiguity)", () => {
    const code = '[{"name": "a.py", "content": "b"}]';
    expect(decodeFilesVariant(code)).toEqual([{ name: "a.py", content: "b" }]);
    const r = extractLesson(page({ ...baseObject, code }));
    expect(r.ok && r.lesson.files).toEqual([{ name: "a.py", content: "b" }]);
  });

  it("lists asset names and counts every entry, without fetching", () => {
    const assets = [
      { id: 1, name: "a.png", url: "https://assets.invalid/1", thumbnail: null },
      { id: 2, name: 5, url: "https://assets.invalid/2", thumbnail: null },
    ];
    const r = extractLesson(page({ ...baseObject, assets }));
    expect(r.ok && r.lesson.assetNames).toEqual(["a.png", ""]);
    // Req 19.1: the url is returned as written in the capture; nothing is fetched.
    expect(r.ok && r.lesson.assetReferences).toEqual([
      { name: "a.png", url: "https://assets.invalid/1" },
      { name: "", url: "https://assets.invalid/2" },
    ]);
  });

  it("keeps an asset url exactly as written and gives empty text when it is missing", () => {
    const assets = [{ id: 1, name: "b.png", url: "//cdn.invalid/x y.png?a=1&b=2" }, { id: 2, name: "c.png" }];
    const r = extractLesson(page({ ...baseObject, assets }));
    expect(r.ok && r.lesson.assetReferences).toEqual([
      { name: "b.png", url: "//cdn.invalid/x y.png?a=1&b=2" },
      { name: "c.png", url: "" },
    ]);
  });

  it("tolerates null name, null/missing lastUpdated and missing assets", () => {
    const { assets: _a, ...rest } = baseObject;
    const r = extractLesson(page({ ...rest, name: null, lastUpdated: null }));
    expect(r).toEqual({
      ok: true,
      lesson: { files: [{ name: "main.py", content: "print('hi')" }], name: "", language: "python", assetNames: [], assetReferences: [], shortCode: "0123456789" },
    });
  });

  it("there is no `files` key: an object that has files but no code is invalid-shape on code", () => {
    const { code: _c, ...rest } = baseObject;
    const r = extractLesson(page({ ...rest, files: [{ name: "main.py", content: "x" }] }));
    expect(!r.ok && r.error).toMatchObject({ kind: "invalid-shape", field: "code" });
  });

  it.each([
    ["lang", 3],
    ["code", null],
    ["name", 3],
    ["lastUpdated", 3],
    ["assets", "x"],
  ])("invalid-shape names %s", (key, value) => {
    const r = extractLesson(page({ ...baseObject, [key]: value }));
    expect(!r.ok && r.error).toMatchObject({ kind: "invalid-shape", field: key });
  });

  it("an object ending without a closing brace is truncated-input", () => {
    const r = extractLesson('<script>trinketObject = {"code": "a;}";');
    expect(!r.ok && r.error.kind).toBe("truncated-input");
  });

  it("Wayback's own 'page not available' page has no marker; the message hints at the query string", () => {
    const r = extractLesson("<html><title>Wayback Machine</title><p>This page is not available.</p></html>");
    expect(r).toEqual({ ok: false, error: { kind: "no-lesson-object", message: NO_LESSON_OBJECT_MESSAGE } });
    expect(NO_LESSON_OBJECT_MESSAGE).toContain("?toggleCode=true");
  });

  it("a mention of the name without an assignment is not a lesson object", () => {
    const r = extractLesson(`<p>trinketObject.foo()</p>${page(baseObject)}`);
    expect(r.ok).toBe(true);
  });
});

describe("capture URL uses the stored original URL verbatim", () => {
  it("keeps the query string", () => {
    const original = "https://trinket.io/embed/python/007ce36640?toggleCode=true";
    const url = build("20240101000000", original);
    expect(url).toBe(`https://web.archive.org/web/20240101000000id_/${original}`);
    expect(validate(url)).toEqual({ ok: true });
  });
});

describe("identity keys of the lesson object (Req 35.1)", () => {
  it("keeps shortCode and a string id, and ignores them when they are not strings", () => {
    const withIds = extractLesson(page({ ...baseObject, shortCode: "007ce36640", id: "5a1b2c3d4e5f60718293a4b5" }));
    expect(withIds.ok && [withIds.lesson.shortCode, withIds.lesson.objectId]).toEqual(["007ce36640", "5a1b2c3d4e5f60718293a4b5"]);
    const odd = extractLesson(page({ ...baseObject, shortCode: 7, id: 1 }));
    expect(odd.ok && [odd.lesson.shortCode, odd.lesson.objectId]).toEqual([undefined, undefined]);
    const none = extractLesson(page({ ...baseObject, shortCode: undefined, id: undefined }));
    expect(none.ok && "shortCode" in none.lesson).toBe(false);
  });
});
