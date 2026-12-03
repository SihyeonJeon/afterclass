import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  ENGINE_FACTS,
  SKULPT_MISSING_MODULES,
  SENSE_HAT_SUPPORTED_CALLS,
  cannotRunMessage,
  classifyLessonFidelity,
  type ClassifiableLesson,
} from "../../core/src/fidelity";
import { SUPPORTED_CALLS } from "../../app/src/runner/sense-hat";

const CLASSES = ["runs here", "runs with notes", "cannot run here"];

// Plain lines that change nothing about how a lesson classifies.
const filler = fc.constantFrom("x = 1", "print('hello')", "for i in range(3):\n    print(i)", "import turtle", "import random", "# note");
const missingModule = fc.constantFrom(...SKULPT_MISSING_MODULES);

interface Shape {
  missing: string | null;
  assets: boolean;
  senseHat: boolean;
  python3: boolean;
  lines: string[];
}

const shapeArb: fc.Arbitrary<Shape> = fc.record({
  missing: fc.option(missingModule, { nil: null }),
  assets: fc.boolean(),
  senseHat: fc.boolean(),
  python3: fc.boolean(),
  lines: fc.array(filler, { maxLength: 5 }),
});

function lessonOf(s: Shape): ClassifiableLesson {
  const lines = [...s.lines];
  if (s.missing !== null) lines.push(`import ${s.missing}`);
  if (s.senseHat) lines.push("from sense_hat import SenseHat", "hat = SenseHat()", "hat.clear()");
  return {
    files: [{ name: "main.py", content: lines.join("\n") + "\n" }],
    language: s.python3 ? "python3" : "python",
    assetNames: s.assets ? ["a.png"] : [],
    assetReferences: s.assets ? [{ name: "a.png", url: "https://assets.invalid/a.png" }] : [],
  };
}

describe("Property 23: fidelity classification rules", () => {
  it("returns exactly one class for arbitrary source text and never throws", () => {
    fc.assert(
      fc.property(fc.string({ unit: "binary" }), fc.string(), (code, language) => {
        const r = classifyLessonFidelity({ files: [{ name: "main.py", content: code }], language });
        expect(CLASSES).toContain(r.fidelityClass);
      }),
      { numRuns: 200 },
    );
    // Malformed inputs
    for (const bad of [null, undefined, {}, { files: null }, { files: [null, { content: 5 }] }]) {
      expect(() => classifyLessonFidelity(bad as unknown as ClassifiableLesson)).not.toThrow();
    }
  });

  it("is idempotent", () => {
    fc.assert(
      fc.property(shapeArb, (s) => {
        const l = lessonOf(s);
        expect(classifyLessonFidelity(l)).toEqual(classifyLessonFidelity(l));
      }),
    );
  });

  it("follows the rules for every lesson shape", () => {
    fc.assert(
      fc.property(shapeArb, (s) => {
        const r = classifyLessonFidelity(lessonOf(s));
        if (s.missing !== null) {
          expect(r.fidelityClass).toBe("cannot run here");
          expect(r.causes).toContain(s.missing);
          expect(cannotRunMessage(r)).toContain(s.missing);
          expect(r.runOffered).toBe(false);
        } else if (s.assets || s.senseHat || s.python3) {
          expect(r.fidelityClass).toBe("runs with notes");
          expect(r.notes.length).toBeGreaterThan(0);
          expect(r.runOffered).toBe(true);
          if (s.python3) expect(r.notes.join(" ")).toContain("unknown");
          if (s.senseHat) expect(r.notes.join(" ")).toContain("emulated values");
        } else {
          expect(r.fidelityClass).toBe("runs here");
          expect(r.notes).toEqual([]);
        }
        // python3 is never plain `runs`.
        if (s.python3) expect(r.fidelityClass).not.toBe("runs here");
      }),
      { numRuns: 200 },
    );
  });

  it("a type other than python or python3 cannot run and is named", () => {
    fc.assert(
      fc.property(fc.constantFrom("html", "java", "blocks", "pygame", "glowscript", "R", "music", "unrecognized"), (type) => {
        const r = classifyLessonFidelity({ files: [{ name: "a", content: "x" }] }, { type });
        expect(r.fidelityClass).toBe("cannot run here");
        expect(r.causes.join(" ")).toContain(type);
      }),
    );
  });

  it("a non-ASCII literal is `cannot run here` when the chosen engine is recorded as rejecting it, and not otherwise", () => {
    const lesson: ClassifiableLesson = { files: [{ name: "main.py", content: "print('party \u{1F389}')\n" }], language: "python" };
    expect(classifyLessonFidelity(lesson).fidelityClass).toBe("runs here");
    const facts = { ...ENGINE_FACTS, rejectedConstructs: { stock: ["emoji-literal"], fork: ["emoji-literal"] } };
    const r = classifyLessonFidelity(lesson, { facts });
    expect(r.fidelityClass).toBe("cannot run here");
    expect(r.causes.join(" ")).toContain("non-ASCII");
  });

  it("a construct only the fork runs selects the fork and still runs", () => {
    const r = classifyLessonFidelity({ files: [{ name: "main.py", content: "import turtle\nt = turtle.Turtle()\nt.color(255, 0, 0)\n" }], language: "python" });
    expect(r.engine).toBe("fork");
    expect(r.fidelityClass).toBe("runs here");
  });

  it("a processing lesson is `cannot run here` and names the module when no engine provides it", () => {
    const lesson: ClassifiableLesson = { files: [{ name: "main.py", content: "from processing import *\nrun()\n" }], language: "python" };
    expect(classifyLessonFidelity(lesson).fidelityClass).toBe("runs here");
    const facts = {
      ...ENGINE_FACTS,
      rejectedModules: { stock: ENGINE_FACTS.rejectedModules.stock, fork: [...ENGINE_FACTS.rejectedModules.fork, "processing"] },
    };
    const r = classifyLessonFidelity(lesson, { facts, causes: { processing: "the Runner could not create the Processing canvas" } });
    expect(r.fidelityClass).toBe("cannot run here");
    expect(r.causes).toEqual(["processing"]);
    const message = cannotRunMessage(r);
    expect(message).toContain("processing");
    expect(r.notes.join(" ")).toContain("Processing canvas");
    expect(message).not.toMatch(/recovered|revived|restored/i);
  });

  it("lists unsupported Sense HAT calls found in the source as notes", () => {
    const r = classifyLessonFidelity({
      files: [{ name: "main.py", content: "from sense_hat import SenseHat\ns = SenseHat()\ns.get_accelerometer()\n" }],
      language: "python",
    });
    expect(r.fidelityClass).toBe("runs with notes");
    expect(r.notes.join(" ")).toContain("get_accelerometer()");
  });

  it("the supported-call list in core matches the emulator's", () => {
    expect([...SENSE_HAT_SUPPORTED_CALLS]).toEqual([...SUPPORTED_CALLS]);
  });
});
