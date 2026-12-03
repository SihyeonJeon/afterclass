import { describe, expect, it } from "vitest";
import { circularImportNote, classifyLessonFidelity, scanCircularImports } from "../../core/src/fidelity";

const f = (name: string, content: string) => ({ name, content });

describe("circular import through main (Req 23.4)", () => {
  const main = f("main.py", "import events\nevents.go()\n");
  const events = f("events.py", "import main\nhandler = main.on_click\ndef go():\n    pass\n");

  it("finds a module that imports main while main.py imports it", () => {
    expect(scanCircularImports([main, events])).toEqual(["events"]);
  });

  it("finds nothing when only one direction exists, or main.py is absent, or the import is in a comment", () => {
    expect(scanCircularImports([main, f("events.py", "def go():\n    pass\n")])).toEqual([]);
    expect(scanCircularImports([f("main.py", "print(1)\n"), events])).toEqual([]);
    expect(scanCircularImports([events])).toEqual([]);
    expect(scanCircularImports([main, f("events.py", "# import main\n")])).toEqual([]);
  });

  it("handles `from main import x` and `import a, main`", () => {
    expect(scanCircularImports([main, f("events.py", "from main import on_click\n")])).toEqual(["events"]);
    expect(scanCircularImports([main, f("events.py", "import os, main\n")])).toEqual(["events"]);
  });

  it("never throws on junk", () => {
    expect(() => scanCircularImports([{ name: 1, content: null } as never])).not.toThrow();
  });

  it("adds the note, keeps the class `runs with notes` and keeps Run offered", () => {
    const v = classifyLessonFidelity({ files: [main, events], language: "python" });
    expect(v.fidelityClass).toBe("runs with notes");
    expect(v.runOffered).toBe(true);
    const note = v.notes.find((n) => n.includes("A module imports main"));
    expect(note).toBeDefined();
    expect(note).toContain("events.py");
    expect(note).toContain("This circular import also fails in standard Python when");
    expect(note).toContain("Nothing shows this lesson ever ran as written");
    expect(note).toBe(circularImportNote(["events"]));
  });

  it("does not add the note to a lesson without the cycle", () => {
    const v = classifyLessonFidelity({ files: [main, f("events.py", "def go():\n    pass\n")], language: "python" });
    expect(v.notes.join(" ")).not.toContain("circular");
    expect(v.fidelityClass).toBe("runs here");
  });
});
