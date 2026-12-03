import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLesson } from "../../core/src/extract";
import { classifyLessonFidelity, cannotRunMessage } from "../../core/src/fidelity";
import { assembleHtml, scanHtmlLesson } from "../../core/src/html-lesson";
import { TYPE_SUPPORT, TYPE_ORDER, describeTypeSupport, isRunType, typeCounts } from "../../core/src/type-support";
import { FILES_ONLY_FIXTURES, HTML_FIXTURES, TYPE_FIXTURES, BLOG_HOST, VIDEO_HOST, libraryText, typeFixture } from "../fixtures/types";

const CAPTURES = join(__dirname, "..", "fixtures", "captures");
const read = (f: { captureFile: string }) => readFileSync(join(CAPTURES, f.captureFile), "utf8");

describe("the type fixtures are read back as written", () => {
  for (const fx of TYPE_FIXTURES) {
    it(fx.name, () => {
      const r = extractLesson(read(fx));
      expect(r.ok).toBe(true);
      if (r.ok) {
        expect(r.lesson.files).toEqual(fx.lesson.files);
        expect(r.lesson.language).toBe(fx.type);
        expect(r.lesson.assetNames).toEqual(fx.lesson.assetNames);
        expect(r.lesson.shortCode).toBe(fx.id);
      }
    });
  }
  it("cover the nine recognized types and the shapes of requirement 49.10", () => {
    expect(new Set(TYPE_FIXTURES.map((f) => f.type))).toEqual(new Set(TYPE_ORDER.filter((t) => t !== "python" && t !== "python3")));
    expect(TYPE_FIXTURES.some((f) => f.originalUrl.includes("?"))).toBe(true);
    expect(TYPE_FIXTURES.some((f) => !f.originalUrl.includes("?"))).toBe(true);
    expect(libraryText().length).toBeGreaterThan(11_000);
    expect(libraryText().length).toBeLessThan(14_000);
    expect(typeFixture("html-images-3").lesson.assetNames).toHaveLength(3);
    expect(typeFixture("html-images-11").lesson.assetNames).toHaveLength(11);
    expect(typeFixture("html-empty-extra").lesson.files.some((f) => f.content === "")).toBe(true);
  });
});

describe("the class of each HTML fixture", () => {
  const cls = (name: string) => {
    const l = typeFixture(name).lesson;
    return classifyLessonFidelity(l, { type: "html" });
  };
  it.each([
    ["html-plain", "runs here"],
    ["html-style", "runs here"],
    ["html-script", "runs here"],
    ["html-library", "runs here"],
    ["html-empty-extra", "runs here"],
    ["html-pages", "runs here"],
    ["html-network", "runs here"],
    ["html-navigate", "runs here"],
    ["html-images-3", "runs with notes"],
    ["html-images-11", "runs with notes"],
    ["html-external", "runs with notes"],
    ["html-no-page", "cannot run here"],
  ])("%s is %s", (name, expected) => {
    expect(cls(name).fidelityClass).toBe(expected);
  });
  it("names the images, the hosts and the link out", () => {
    expect(cls("html-images-11").notes.join(" ")).toContain("11 assets");
    const ext = scanHtmlLesson(typeFixture("html-external").lesson.files);
    expect(ext.hosts.map((h) => h.host)).toEqual([BLOG_HOST, VIDEO_HOST]);
    expect(ext.hosts.find((h) => h.host === VIDEO_HOST)?.kinds).toEqual(["frame"]);
    expect(ext.linksOut).toEqual(["https://news.example.com/story"]);
  });
  it("resolves the sibling files of each shape", () => {
    expect(assembleHtml(typeFixture("html-style").lesson.files).html).toContain("<style>.big");
    expect(assembleHtml(typeFixture("html-script").lesson.files).html).toContain("document.getElementById('out')");
    const lib = assembleHtml(typeFixture("html-library").lesson.files);
    expect(lib.html).toContain("lib.fn199");
    expect(lib.html).toContain("fixtureLib.fn7(3)");
    expect(assembleHtml(typeFixture("html-empty-extra").lesson.files).html).toContain("<style></style>");
    expect(assembleHtml(typeFixture("html-pages").lesson.files, "about.html").page).toBe("about.html");
    const pages = scanHtmlLesson(typeFixture("html-pages").lesson.files);
    expect(pages.pages).toEqual(["index.html", "about.html", "contact.html"]);
  });
});

describe("the files-only types (Req 50.2)", () => {
  for (const fx of FILES_ONLY_FIXTURES) {
    it(`${fx.type}: cannot run here, the type is the cause, no Run`, () => {
      const r = classifyLessonFidelity(fx.lesson, { type: fx.type });
      expect(r.fidelityClass).toBe("cannot run here");
      expect(r.causes).toEqual([`type ${fx.type}`]);
      expect(r.runOffered).toBe(false);
      expect(cannotRunMessage(r)).toContain(`type ${fx.type}`);
      expect(isRunType(fx.type)).toBe(false);
      expect(TYPE_SUPPORT[fx.type].runner).toBeNull();
      expect(describeTypeSupport(fx.type)).toContain("isn't run here");
    });
  }
  it("blocks and music hold one plain text, not Python, and are not named .py", () => {
    for (const name of ["type-blocks", "type-music"]) {
      const r = extractLesson(read(typeFixture(name)));
      expect(r.ok && r.lesson.files).toHaveLength(1);
      if (r.ok) expect(r.lesson.files[0]!.name).not.toMatch(/\.py$/);
    }
  });
});

describe("the type table", () => {
  it("runs python, python3 and html, and reads six types as files", () => {
    expect(TYPE_ORDER.filter(isRunType)).toEqual(["python", "python3", "html"]);
    expect(TYPE_ORDER.filter((t) => !isRunType(t))).toEqual(["glowscript", "blocks", "pygame", "music", "java", "R"]);
    expect(TYPE_SUPPORT.html.runner).toBe("html");
    expect(TYPE_SUPPORT.python3.runner).toBe("python");
  });
  it("sums the shipped manifest as the documents state it", () => {
    const m = JSON.parse(readFileSync(join(__dirname, "..", "..", "app", "public", "index", "manifest.json"), "utf8")) as { totalsByType: Record<string, number>; entryCount: number };
    const c = typeCounts(m.totalsByType);
    expect(c.total).toBe(m.entryCount);
    expect(c.runs).toBe(13_161);
    expect(c.filesOnly).toBe(2_338);
    expect(c.rows.map((r) => [r.type, r.count])).toEqual([
      ["python", 7601], ["python3", 4457], ["html", 1103], ["glowscript", 1122], ["blocks", 113], ["pygame", 329], ["music", 220], ["java", 456], ["R", 98],
    ]);
  });
  it("counts a type the manifest lacks as 0", () => {
    expect(typeCounts({}).total).toBe(0);
    expect(typeCounts({ html: -3, python: Number.NaN }).total).toBe(0);
  });
  it("the HTML fixtures are all of type html", () => {
    expect(HTML_FIXTURES.every((f) => f.type === "html")).toBe(true);
  });
});
