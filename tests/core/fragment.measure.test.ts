import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FRAGMENT_LENGTH_LIMIT,
  decodeFragment,
  encodeFragment,
  type FragmentPayload,
} from "../../core/src/fragment";

/**
 * Task 6.5: measure encoded fragment lengths for representative lessons.
 * All lessons are written here for this project; none is a real Trinket lesson.
 * Results are recorded in docs/fragment-encoding.md.
 */

const PROVENANCE = {
  lastUpdated: "2021-03-14T09:26:53.000Z",
  captureTimestamp: "20240115123456",
  originalUrl: "https://trinket.io/embed/python/0123456789?toggleCode=true",
} as const;

const SMALL_MAIN = `# Greeting
name = input("Name? ")
for i in range(3):
    print("Hello,", name, i)
`;

function turtleFile(i: number): string {
  return `import turtle

t = turtle.Turtle()
t.speed(0)
sides = ${3 + i}
for step in range(sides):
    t.forward(${40 + i})
    t.left(360 / sides)
print("shape ${i} drawn with", sides, "sides")
`;
}

/** Deterministic pseudo-random identifier text so the worst case does not compress well. */
function noisyFile(seed: number, lines: number): string {
  let s = seed >>> 0;
  const next = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s;
  };
  const out: string[] = [];
  for (let i = 0; i < lines; i++) {
    const a = next().toString(36);
    const b = next().toString(36);
    const c = next() % 1000;
    out.push(`value_${a} = compute_${b}(${c}, "${next().toString(36)}")`);
  }
  return out.join("\n") + "\n";
}

function payload(files: { name: string; content: string }[]): FragmentPayload {
  return { files, name: "Measurement lesson", language: "python", ...PROVENANCE };
}

const cases: { label: string; payload: FragmentPayload }[] = [
  { label: "small single file", payload: payload([{ name: "main.py", content: SMALL_MAIN }]) },
  {
    label: "five turtle files",
    payload: payload([
      { name: "main.py", content: turtleFile(0) },
      ...[1, 2, 3, 4].map((i) => ({ name: `shape${i}.py`, content: turtleFile(i) })),
    ]),
  },
  {
    label: "20 near-duplicate large files",
    payload: payload(
      Array.from({ length: 20 }, (_, i) => ({
        name: i === 0 ? "main.py" : `part${i}.py`,
        content: turtleFile(i).repeat(40),
      })),
    ),
  },
  {
    label: "10 files of pseudo-random code, 60 lines each (poorly compressible)",
    payload: payload(
      Array.from({ length: 10 }, (_, i) => ({
        name: i === 0 ? "main.py" : `part${i}.py`,
        content: noisyFile(i + 1, 60),
      })),
    ),
  },
];

/** Reads the value recorded as `FRAGMENT_LENGTH_LIMIT = <n>` in the docs. */
function documentedLimit(): number {
  const text = readFileSync(
    new URL("../../docs/fragment-encoding.md", import.meta.url),
    "utf8",
  );
  const m = /FRAGMENT_LENGTH_LIMIT\s*=\s*(\d+)/.exec(text);
  if (!m) throw new Error("docs/fragment-encoding.md does not record FRAGMENT_LENGTH_LIMIT = <n>");
  return Number(m[1]);
}

describe("fragment length measurement", () => {
  for (const c of cases) {
    it(`encodes and round-trips: ${c.label}`, () => {
      const fragment = encodeFragment(c.payload);
      const raw = JSON.stringify(c.payload).length;
      console.log(
        `[fragment-measure] ${c.label}: json=${raw} chars, fragment=${fragment.length} chars, ` +
          `within limit ${FRAGMENT_LENGTH_LIMIT}: ${fragment.length <= FRAGMENT_LENGTH_LIMIT}`,
      );
      const decoded = decodeFragment(fragment);
      expect(decoded).toEqual({ ok: true, payload: c.payload });
    });
  }

  it("provenance fields alone add a bounded number of characters", () => {
    const bare = encodeFragment({
      files: [{ name: "main.py", content: SMALL_MAIN }],
      name: "Measurement lesson",
      language: "python",
      captureTimestamp: "",
      originalUrl: "",
    });
    const full = encodeFragment(cases[0]!.payload);
    console.log(`[fragment-measure] provenance overhead: ${full.length - bare.length} chars`);
    expect(full.length - bare.length).toBeLessThan(200);
  });

  it("asset names add a bounded number of characters", () => {
    const base = cases[0]!.payload;
    const typical = encodeFragment({ ...base, assetNames: ["logo.png", "background.jpg", "sprite.gif"] });
    const worst = encodeFragment({
      ...base,
      assetNames: Array.from({ length: 20 }, (_, i) => `${i}-${noisyFile(i + 7, 3)}`.replace(/\W/g, "x").padEnd(100, "q")),
    });
    const none = encodeFragment(base).length;
    console.log(
      `[fragment-measure] asset names: 3 typical names add ${typical.length - none} chars; ` +
        `20 names of 100 chars add ${worst.length - none} chars`,
    );
    expect(typical.length - none).toBeLessThan(100);
    expect(worst.length - none).toBeLessThan(3000);
  });

  it("FRAGMENT_LENGTH_LIMIT is not larger than the documented value", () => {
    expect(FRAGMENT_LENGTH_LIMIT).toBeLessThanOrEqual(documentedLimit());
  });

  it("a small lesson fits comfortably within the limit", () => {
    expect(encodeFragment(cases[0]!.payload).length).toBeLessThan(FRAGMENT_LENGTH_LIMIT);
  });
});
