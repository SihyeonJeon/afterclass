import { describe, it, expect } from "vitest";
import {
  classifyFidelity,
  scanImports,
  missingSkulptModules,
  missingModulesNote,
  importErrorNote,
  assetsNote,
  SENSE_HAT_NOTE,
  SKULPT_MISSING_MODULES,
  FIDELITY_TEXT_PYTHON,
  FIDELITY_TEXT_PYTHON3,
  FIDELITY_TEXT_UNSUPPORTED,
} from "../../core/src/fidelity";

const BANNED = /recovered|revived|restored|matches?\b.*\boriginal|identical/i;

describe("classifyFidelity", () => {
  it("python: runs, Skulpt note", () => {
    expect(classifyFidelity("python")).toEqual({
      text: FIDELITY_TEXT_PYTHON,
      runOffered: true,
      kind: "python",
    });
  });

  it("python3: runs, fidelity unknown", () => {
    const n = classifyFidelity("python3");
    expect(n.runOffered).toBe(true);
    expect(n.kind).toBe("python3");
    expect(n.text).toBe(FIDELITY_TEXT_PYTHON3);
    expect(n.text).toContain("unknown");
  });

  it.each(["html", "java", "blocks", "pygame", "r", "unrecognized", "unspecified", ""])(
    "unsupported type %j: read-only, no Run",
    (t) => {
      expect(classifyFidelity(t)).toEqual({
        text: FIDELITY_TEXT_UNSUPPORTED,
        runOffered: false,
        kind: "unsupported",
      });
    },
  );

  it("no note text uses banned words", () => {
    for (const t of ["python", "python3", "html", "unrecognized"]) {
      expect(classifyFidelity(t).text).not.toMatch(BANNED);
    }
    expect(missingModulesNote(["numpy"])).not.toMatch(BANNED);
    expect(importErrorNote("numpy")).not.toMatch(BANNED);
  });
});

describe("scanImports", () => {
  it("handles import, aliases, lists, and from-imports", () => {
    const code = [
      "import turtle",
      "import os.path, sys as s",
      "from random import randint",
      "from a.b.c import d",
      "  import math  ",
    ].join("\n");
    expect(scanImports(code)).toEqual(["turtle", "os", "sys", "random", "a", "math"]);
  });

  it("ignores comments and non-import lines, dedupes, handles CRLF", () => {
    const code = "# import numpy\nx = 1  # import pandas\r\nimport time\r\nimport time\r\nprint('import foo')";
    expect(scanImports(code)).toEqual(["time"]);
  });

  it("does not throw on junk or non-string input", () => {
    expect(scanImports("")).toEqual([]);
    expect(scanImports("import\nfrom import\nimport 1x\n\u0000")).toEqual([]);
    expect(scanImports(undefined as unknown as string)).toEqual([]);
  });
});

describe("missingSkulptModules", () => {
  it("returns known-missing top-level names, deduped", () => {
    expect(missingSkulptModules(["turtle", "numpy", "numpy.linalg", "pandas"])).toEqual(["numpy", "pandas"]);
  });

  it("returns empty when none missing", () => {
    expect(missingSkulptModules(["turtle", "math", "random"])).toEqual([]);
  });

  it("does not list modules Skulpt is known to provide", () => {
    for (const m of ["turtle", "math", "random", "time", "re", "json"]) {
      expect(SKULPT_MISSING_MODULES).not.toContain(m);
    }
  });
});

describe("notes", () => {
  it("missingModulesNote is empty for none and names modules otherwise", () => {
    expect(missingModulesNote([])).toBe("");
    const note = missingModulesNote(["numpy", "pandas"]);
    expect(note).toContain("numpy, pandas");
    expect(note).toContain("Skulpt 1.2.0");
  });

  it("importErrorNote names the module and attributes the failure to the runtime", () => {
    const note = importErrorNote("requests");
    expect(note).toContain('"requests"');
    expect(note).toContain("browser runtime");
  });
});

describe("sense_hat and assets", () => {
  it("scanImports + missingSkulptModules classify sense_hat as an unsupported module", () => {
    const mods = scanImports("from sense_hat import SenseHat\nimport turtle");
    expect(missingSkulptModules(mods)).toEqual(["sense_hat"]);
    const note = missingModulesNote(["sense_hat"]);
    expect(note).toContain("does not provide: sense_hat");
    expect(note).toContain(SENSE_HAT_NOTE);
    expect(missingModulesNote(["numpy"])).not.toContain("Sense HAT");
  });

  it("assetsNote counts assets and lists names; empty for none", () => {
    expect(assetsNote([])).toBe("");
    expect(assetsNote(["a.png"])).toBe("1 asset was hosted by Trinket and is not recovered. Names: a.png.");
    expect(assetsNote(["a.png", "b.png"])).toBe(
      "2 assets were hosted by Trinket and are not recovered. Names: a.png, b.png.",
    );
    expect(assetsNote([""])).toBe("1 asset was hosted by Trinket and is not recovered.");
  });
});
