import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extractLesson, wrapLessonInCapturePage } from "../../core/src/extract";
import { decodeQuotedPrintable, decodeSavedPage, savedPageWriters } from "../../core/src/saved-page";
import { FIXTURES } from "../fixtures/index";
import type { Lesson } from "../../core/src/types";

const LOCATION = "https://web.archive.org/web/20260101000000id_/https://trinket.io/embed/python/0123456789";
const capture = (name: string): string => readFileSync(join(__dirname, "..", "fixtures", "captures", FIXTURES.find((f) => f.name === name)!.captureFile), "utf8");
const lessonOf = (text: string): unknown => {
  const r = extractLesson(text);
  return r.ok ? r.lesson : r.error.kind;
};

describe("decodeSavedPage: what each save produces", () => {
  for (const name of ["print-lesson", "multi-file-lesson", "entities-lesson"]) {
    const html = capture(name);
    const want = lessonOf(html);
    it(`${name}: the lesson reads the same from every container`, () => {
      expect(want).toHaveProperty("files");
      expect(decodeSavedPage(html)).toEqual({ text: html, container: "text" });
      const qp = decodeSavedPage(savedPageWriters.mhtml(html, LOCATION));
      expect(qp.container).toBe("mhtml");
      expect(lessonOf(qp.text)).toEqual(want);
      const b64 = decodeSavedPage(savedPageWriters.mhtml(html, LOCATION, "base64"));
      expect(lessonOf(b64.text)).toEqual(want);
      const xml = decodeSavedPage(savedPageWriters.webarchiveXml(html, LOCATION));
      expect(xml.container).toBe("webarchive");
      expect(lessonOf(xml.text)).toEqual(want);
      const bin = decodeSavedPage(savedPageWriters.webarchiveBinary(html, LOCATION));
      expect(bin.container).toBe("webarchive");
      expect(lessonOf(bin.text)).toEqual(want);
      // The same files as bytes (a dropped file) and as pasted text.
      expect(lessonOf(decodeSavedPage(new TextEncoder().encode(savedPageWriters.mhtml(html, LOCATION))).text)).toEqual(want);
      expect(lessonOf(decodeSavedPage(new TextEncoder().encode(html)).text)).toEqual(want);
    });
  }

  it("reads non-ASCII text out of quoted-printable and base64 parts", () => {
    const lesson: Lesson = { files: [{ name: "main.py", content: "print('héllo 日本 😀 =3D')\n" }], name: "ü", language: "python", assetNames: [], assetReferences: [] };
    const html = wrapLessonInCapturePage(lesson, { timestamp: "20260101000000", originalUrl: "https://trinket.io/embed/python/0123456789" });
    for (const enc of ["quoted-printable", "base64"] as const) {
      const r = extractLesson(decodeSavedPage(savedPageWriters.mhtml(html, LOCATION, enc)).text);
      expect(r.ok && r.lesson.files).toEqual(lesson.files);
      expect(r.ok && r.lesson.name).toBe("ü");
    }
  });

  it("decodes quoted-printable soft breaks, escapes and a stray equals sign", () => {
    const bytes = decodeQuotedPrintable("a=3Db=\r\nc=\nd =ZZ e=41");
    expect(new TextDecoder().decode(bytes)).toBe("a=bcd =ZZ eA");
  });

  it("says nothing was found in an MHTML file whose scripts were left out", () => {
    // Chromium's own MHTML save: measured, the inline script holding the lesson is missing.
    const noScript = "<!DOCTYPE html><html><head><title>t</title></head><body><p>player</p></body></html>";
    const d = decodeSavedPage(savedPageWriters.mhtml(noScript, LOCATION));
    expect(d.container).toBe("mhtml");
    expect(extractLesson(d.text).ok).toBe(false);
  });

  it("reads a web archive whose first data value isn't the page", () => {
    const html = capture("print-lesson");
    const xml = savedPageWriters.webarchiveXml(html, LOCATION).replace("<key>WebMainResource</key>", "<key>WebMainResource</key><dict><key>WebResourceData</key><data>AAAA</data></dict><key>Other</key>");
    expect(lessonOf(decodeSavedPage(xml).text)).toEqual(lessonOf(html));
  });
});

describe("decodeSavedPage: properties", () => {
  // Feature: embed-resurrection, Property 44: a lesson survives every saved-page container
  it("round-trips any lesson text through MHTML (both encodings) and web archives", () => {
    const code = fc.string({ maxLength: 200, unit: "binary" }).filter((s) => !s.includes("\u0000"));
    fc.assert(
      fc.property(code, fc.string({ maxLength: 20 }), (content, name) => {
        const lesson: Lesson = { files: [{ name: "main.py", content }], name, language: "python", assetNames: [], assetReferences: [] };
        const html = wrapLessonInCapturePage(lesson, { timestamp: "20260101000000", originalUrl: "https://trinket.io/embed/python/0123456789" });
        const want = lessonOf(html);
        expect(lessonOf(decodeSavedPage(savedPageWriters.mhtml(html, LOCATION)).text)).toEqual(want);
        expect(lessonOf(decodeSavedPage(savedPageWriters.mhtml(html, LOCATION, "base64")).text)).toEqual(want);
        expect(lessonOf(decodeSavedPage(savedPageWriters.webarchiveXml(html, LOCATION)).text)).toEqual(want);
        expect(lessonOf(decodeSavedPage(savedPageWriters.webarchiveBinary(html, LOCATION)).text)).toEqual(want);
      }),
      { numRuns: 100 },
    );
  });

  // Feature: embed-resurrection, Property 45: decoding never throws and always returns text
  it("never throws on arbitrary strings or bytes", () => {
    fc.assert(
      fc.property(fc.oneof(fc.string({ maxLength: 300 }), fc.uint8Array({ maxLength: 300 })), (input) => {
        const r = decodeSavedPage(input);
        expect(typeof r.text).toBe("string");
        expect(["text", "mhtml", "webarchive"]).toContain(r.container);
      }),
      { numRuns: 300 },
    );
    // Cut-off containers too.
    const html = capture("print-lesson");
    for (const whole of [savedPageWriters.mhtml(html, LOCATION), savedPageWriters.webarchiveXml(html, LOCATION)]) {
      for (let cut = 0; cut < whole.length; cut += 97) expect(() => decodeSavedPage(whole.slice(0, cut))).not.toThrow();
    }
    const bin = savedPageWriters.webarchiveBinary(html, LOCATION);
    for (let cut = 0; cut < bin.length; cut += 97) expect(() => decodeSavedPage(bin.slice(0, cut))).not.toThrow();
  });
});
