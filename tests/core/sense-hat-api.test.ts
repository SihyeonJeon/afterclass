import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SENSE_HAT_PY, SUPPORTED_CALLS } from "../../app/src/runner/sense-hat";
import { SENSE_HAT_API } from "../../core/src/sense-hat-api";

/** The fork's own source of the package, read out of the stdlib file in this repository (not executed with Skulpt). */
function forkFile(name: string): string {
  const text = readFileSync(join(process.cwd(), "app/public/vendor/skulpt-dist/skulpt-stdlib.js"), "utf8");
  const sandbox = { Sk: undefined as unknown };
  new Function("globalThis", `var Sk = {}; globalThis.Sk = Sk; ${text}`)(sandbox);
  const files = (sandbox as unknown as { Sk: { builtinFiles: { files: Record<string, string> } } }).Sk.builtinFiles.files;
  const body = files[`src/lib/sense_hat/${name}`];
  if (body === undefined) throw new Error(`${name} not in the fork's stdlib`);
  return body;
}

/** Public names defined with `def` directly inside `class <owner>` (4 spaces of indentation), in file order. */
function publicNames(source: string, owner: string): string[] {
  const start = source.search(new RegExp(`^class ${owner}\\b`, "m"));
  if (start < 0) throw new Error(`class ${owner} not found`);
  const rest = source.slice(start + 1);
  const next = rest.search(/^class \w+/m);
  const body = next < 0 ? rest : rest.slice(0, next);
  const names = [...body.matchAll(/^ {4}def ([A-Za-z]\w*)\(/gm)].map((m) => m[1] as string);
  return [...new Set(names)];
}

const table = (owner: string): Record<string, string> => SENSE_HAT_API.find((g) => g.owner === owner)?.names ?? {};

describe("the emulator's name table against the fork's own package (Req 54.1)", () => {
  it("lists every public name of class SenseHat in hat.py", () => {
    const names = publicNames(forkFile("hat.py"), "SenseHat");
    expect(names.length).toBeGreaterThan(45);
    expect(names.filter((n) => table("SenseHat")[n] === undefined)).toEqual([]);
  });
  it("lists every public name of class SenseStick in stick.py", () => {
    const names = publicNames(forkFile("stick.py"), "SenseStick");
    expect(names).toContain("get_events");
    expect(names.filter((n) => table("SenseStick")[n] === undefined)).toEqual([]);
  });
  it("lists every name the fork's package exports", () => {
    const init = forkFile("__init__.py");
    const exported = [...init.matchAll(/\b(SenseHat|AstroPi|SenseStick|InputEvent|DIRECTION_\w+|ACTION_\w+)\b/g)].map((m) => m[1] as string);
    expect(new Set(exported).size).toBeGreaterThan(10);
    expect([...new Set(exported)].filter((n) => table("module")[n] === undefined)).toEqual([]);
  });
  it("names only what the fork has", () => {
    const hat = publicNames(forkFile("hat.py"), "SenseHat");
    expect(Object.keys(table("SenseHat")).filter((n) => !hat.includes(n))).toEqual([]);
  });
  it("marks `motion` as unsupported because the fork never defines the class it needs", () => {
    expect(forkFile("hat.py")).not.toMatch(/^class MotionSensor/m);
    expect(table("SenseHat").motion).toBe("unsupported");
    expect(table("SenseHat").load_image).toBe("unsupported");
  });
});

describe("what the emulated Python module defines matches the table", () => {
  const defined = (name: string): boolean => new RegExp(`(?:def ${name}\\(|^${name}\\b|class ${name}\\b|def ${name}\\(self\\):)`, "m").test(SENSE_HAT_PY);
  it("defines every supported name and none of the unsupported ones", () => {
    for (const group of SENSE_HAT_API) {
      for (const [name, support] of Object.entries(group.names)) {
        expect(defined(name), `${group.owner}.${name}`).toBe(support === "supported");
      }
    }
  });
  it("SUPPORTED_CALLS holds only supported names", () => {
    const all = new Set(SENSE_HAT_API.flatMap((g) => Object.entries(g.names).filter(([, s]) => s === "supported").map(([n]) => n)));
    expect(SUPPORTED_CALLS.filter((c) => !all.has(c))).toEqual([]);
  });
});

describe("docs/runtime-fidelity.md", () => {
  it("holds the current name table, as `npm run build:docs` writes it", async () => {
    const { writeSenseHatTable } = await import("../../scripts/build-docs");
    const doc = readFileSync(join(process.cwd(), "docs/runtime-fidelity.md"), "utf8");
    expect(writeSenseHatTable(doc)).toBe(doc);
    expect(doc).toContain("<!-- sensehat:api -->");
  });
});
