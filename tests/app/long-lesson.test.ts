// @vitest-environment jsdom
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { strFromU8, unzipSync } from "fflate";
import {
  FRAGMENT_PLACEHOLDER,
  PROVENANCE_PLACEHOLDER,
  README_NAME,
  buildLessonZip,
  buildStandalonePage,
  downloadName,
  fetchTemplate,
  readmeText,
  safeEntryNames,
  tooLongText,
} from "../../app/src/ui/long-lesson";
import { decodeFragment, type FragmentPayload } from "../../core/src/fragment";
import { createTextOutput } from "../../app/src/runner/skulpt-wrapper";
import { FORK_SCRIPTS, standalonePolicy } from "../../scripts/standalone-parts";

const payload: FragmentPayload = {
  files: [
    { name: "main.py", content: "print('a < b')\n" },
    { name: "../notes/data.txt", content: "x" },
  ],
  name: "A lesson",
  language: "python",
  captureTimestamp: "20190310101112",
  originalUrl: "https://trinket.io/embed/python/e5de000005?toggleCode=true",
  lastUpdated: "2019-03-04T10:11:12.000Z",
};

describe("safeEntryNames", () => {
  it("keeps the last path segment and makes every name usable", () => {
    expect(safeEntryNames(["main.py", "../notes/data.txt", "a\\b\\c.py", "", "..", ".", "dir/"])).toEqual([
      "main.py",
      "data.txt",
      "c.py",
      "file",
      "file-2",
      "file-3",
      "file-4",
    ]);
  });

  it("never returns the README's name, a duplicate (any case), a path, or an empty name", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 12 }), (names) => {
        const out = safeEntryNames(names);
        expect(out).toHaveLength(names.length);
        const lower = out.map((n) => n.toLowerCase());
        expect(new Set(lower).size).toBe(out.length);
        for (const n of out) {
          expect(n).not.toBe("");
          expect(n).not.toMatch(/[\\/]/);
          expect(n).not.toBe("..");
          expect(n.toLowerCase()).not.toBe(README_NAME.toLowerCase());
          // eslint-disable-next-line no-control-regex
          expect(/[\u0000-\u001f\u007f]/.test(n)).toBe(false);
        }
      }),
      { numRuns: 300 },
    );
    expect(safeEntryNames(["readme.TXT", "README.txt"])).toEqual(["readme-2.TXT", "README-3.txt"]);
  });
});

describe("the zip and its README", () => {
  it("holds each file's exact text and a README with the provenance statement and address", () => {
    const entries = unzipSync(buildLessonZip(payload));
    expect(Object.keys(entries).sort()).toEqual(["README.txt", "data.txt", "main.py"]);
    expect(strFromU8(entries["main.py"]!)).toBe("print('a < b')\n");
    const readme = strFromU8(entries["README.txt"]!);
    expect(readme).toContain("This is an archived copy by its original author. Captured by the Internet Archive on 2019-03-10 10:11:12 UTC.");
    expect(readme).toContain("https://web.archive.org/web/20190310101112id_/https://trinket.io/embed/python/e5de000005?toggleCode=true");
    expect(readme).toBe(readmeText(payload));
  });

  it("says a demonstration is not an archived copy", () => {
    expect(readmeText({ ...payload, demo: true })).toContain("demonstration lesson written for this project");
  });

  it("names downloads from the lesson name", () => {
    expect(downloadName(payload, "zip")).toBe("a-lesson.zip");
    expect(downloadName({ ...payload, name: "!!!" }, "html")).toBe("lesson.html");
  });
});

describe("the standalone page", () => {
  const template = `<html><!-- x -->${PROVENANCE_PLACEHOLDER}<script type="text/plain" id="afterclass-standalone-fragment">${FRAGMENT_PLACEHOLDER}</script></html>`;

  it("puts this lesson's fragment in the one place and the provenance in a comment", () => {
    const page = buildStandalonePage(template, payload);
    expect(page).not.toContain(FRAGMENT_PLACEHOLDER);
    expect(page).not.toContain(PROVENANCE_PLACEHOLDER);
    const frag = /id="afterclass-standalone-fragment">([^<]*)</.exec(page)![1]!;
    const decoded = decodeFragment(frag);
    expect(decoded.ok && decoded.payload.files).toEqual(payload.files);
    expect(page).toContain("<!-- This is an archived copy by its original author.");
  });

  it("refuses a template of the wrong shape, and keeps `$` text in a lesson name as written", () => {
    expect(() => buildStandalonePage("<html></html>", payload)).toThrow(RangeError);
    expect(() => buildStandalonePage(template + FRAGMENT_PLACEHOLDER, payload)).toThrow(RangeError);
    const page = buildStandalonePage(template, { ...payload, name: "$& $1 --> <script>" });
    const frag = /id="afterclass-standalone-fragment">([^<]*)</.exec(page)![1]!;
    const decoded = decodeFragment(frag);
    expect(decoded.ok && decoded.payload.name).toBe("$& $1 --> <script>");
  });

  it("the build's fork script list is the engine loader's list, and the policy has one hash per script", () => {
    const loader = readFileSync(join(__dirname, "..", "..", "app", "src", "runner", "engine-loader.ts"), "utf8");
    const listed = [...(/const FORK_SCRIPTS = \[([\s\S]*?)\] as const/.exec(loader)![1]!.matchAll(/"([^"]+)"/g))].map((m) => m[1]);
    expect(listed).toEqual([...FORK_SCRIPTS]);
    const policy = standalonePolicy(["'sha256-a'", "'sha256-b'"], ["'sha256-c'"]);
    expect(policy).toContain("script-src 'unsafe-eval' 'sha256-a' 'sha256-b'");
    expect(policy).toContain("connect-src 'none'");
    expect(policy).not.toContain("'unsafe-inline'");
    expect(policy).not.toContain("'self'");
  });

  it("a missing template is a readable error, not a download", async () => {
    await expect(fetchTemplate("https://x.example/", (async () => new Response("no", { status: 404 })) as typeof fetch)).rejects.toThrow(/missing/);
    await expect(fetchTemplate("https://x.example/", (async () => { throw new Error("offline"); }) as typeof fetch)).rejects.toThrow(/could not be loaded/);
    let url = "";
    await fetchTemplate("https://x.example/sub/", (async (u: string) => ((url = u), new Response("t"))) as unknown as typeof fetch);
    expect(url).toBe("https://x.example/sub/standalone/template.html");
  });

  it("states the length, the limit and the reason", () => {
    const text = tooLongText(9981);
    expect(text).toContain("9981 characters");
    expect(text).toContain("at most 8000");
    expect(text).toContain("Why there is no link");
  });
});

describe("createTextOutput", () => {
  it("draws the first write at once, keeps the tail with a drop count, and flush draws what waits", () => {
    const el = document.createElement("pre");
    const cuts: [number, number][] = [];
    const out = createTextOutput(el, { cap: 10, redrawMs: 1_000_000, onCut: (d, k) => cuts.push([d, k]) });
    out.append("abc");
    expect(el.textContent).toBe("abc");
    out.append("defghijklmnopqrstuvwxyz");
    expect(el.textContent).toBe("abc"); // waits: a redraw is not due
    out.flush?.();
    expect(el.textContent).toBe("qrstuvwxyz");
    expect(cuts.at(-1)).toEqual([16, 10]);
    out.clear();
    expect(el.textContent).toBe("");
    expect(cuts.at(-1)).toEqual([0, 0]);
  });
});
