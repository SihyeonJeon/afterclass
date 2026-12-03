/**
 * Fixture table: every lesson here was written for this project. No real Trinket lessons.
 * Pure data (no Node APIs) so unit tests and Playwright can both import it.
 * Capture pages under tests/fixtures/captures/ and the sample index under
 * app/public/index/ are generated from this table by tests/fixtures/generate.ts.
 * Re-run it after editing this file: npx tsx tests/fixtures/generate.ts
 */

import type { Lesson, TypeSegment } from "../../core/src/types";

export type CaptureKind = "ok" | "truncated" | "no-marker";
export type ExpectedExtraction = "ok" | "truncated-input" | "no-lesson-object";
export type ExpectedRun = "output" | "turtle" | "import-error" | "never-ends" | "not-run";

export interface Fixture {
  /** Stable key, also the capture file's base name (without extension). */
  name: string;
  /** Fake trinket ID: 10 lowercase hex characters. */
  id: string;
  type: TypeSegment;
  /** 14-digit capture timestamp recorded in the index. */
  timestamp: string;
  originalUrl: string;
  /** File name under tests/fixtures/captures/. */
  captureFile: string;
  captureKind: CaptureKind;
  /** Lesson the page is built from (for "truncated", the lesson before it was cut off). */
  lesson: Lesson;
  /** Exact expected stdout for deterministic, non-turtle lessons. null when not applicable. */
  expectedOutput: string | null;
  /** Lines fed to input() prompts, in order, for lessons that call input(). */
  inputs?: string[];
  /** Expected extractLesson() outcome for this capture page. */
  expectedExtraction: ExpectedExtraction;
  /** Expected behavior when run through the Skulpt runner. */
  expectedRun: ExpectedRun;
  /** For expectedRun === "import-error": the module name the message must name. */
  missingModule?: string;
}

function lesson(
  name: string,
  files: { name: string; content: string }[],
  language = "python",
): Lesson {
  return {
    files,
    name,
    language,
    lastUpdated: "2019-03-04T10:11:12.000Z",
    assetNames: [],
    assetReferences: [],
  };
}

function originalUrlFor(type: TypeSegment, id: string): string {
  return `https://trinket.io/embed/${type}/${id}?toggleCode=true`;
}

interface MakeOpts {
  expectedOutput: string | null;
  expectedExtraction: ExpectedExtraction;
  expectedRun: ExpectedRun;
  inputs?: string[];
  missingModule?: string;
}

function make(
  name: string,
  id: string,
  type: TypeSegment,
  timestamp: string,
  captureKind: CaptureKind,
  theLesson: Lesson,
  opts: MakeOpts,
): Fixture {
  return {
    name,
    id,
    type,
    timestamp,
    originalUrl: originalUrlFor(type, id),
    captureFile: `${name}.html`,
    captureKind,
    lesson: theLesson,
    expectedOutput: opts.expectedOutput,
    inputs: opts.inputs,
    expectedExtraction: opts.expectedExtraction,
    expectedRun: opts.expectedRun,
    missingModule: opts.missingModule,
  };
}

/**
 * Fixtures, keyed by name. Each ID is a distinct fake 10-hex-char string so
 * shard placement (first 2 hex chars) is exercised across different prefixes.
 */
export const FIXTURES: readonly Fixture[] = [
  // --- print lesson: single file, deterministic stdout ---
  make(
    "print-lesson",
    "00aa000011",
    "python",
    "20190304101112",
    "ok",
    lesson("Greeting", [
      { name: "main.py", content: 'print("hello from the resurrection lab")\n' },
    ]),
    { expectedOutput: "hello from the resurrection lab\n", expectedExtraction: "ok", expectedRun: "output" },
  ),

  // --- multi-file lesson: main.py imports a sibling module ---
  make(
    "multi-file-lesson",
    "11bb000022",
    "python",
    "20190305101112",
    "ok",
    lesson(
      "Multi file",
      [
        { name: "main.py", content: "import helper\nprint(helper.greet())\n" },
        { name: "helper.py", content: 'def greet():\n    return "hello from helper.py"\n' },
      ],
    ),
    { expectedOutput: "hello from helper.py\n", expectedExtraction: "ok", expectedRun: "output" },
  ),

  // --- turtle lesson: draws a deterministic fixed-size square ---
  make(
    "turtle-lesson",
    "22cc000033",
    "python",
    "20190306101112",
    "ok",
    lesson("Square", [
      {
        name: "main.py",
        content:
          "import turtle\nt = turtle.Turtle()\nfor _ in range(4):\n    t.forward(50)\n    t.right(90)\n",
      },
    ]),
    { expectedOutput: null, expectedExtraction: "ok", expectedRun: "turtle" },
  ),

  // --- lesson that open()s a sibling text file and prints from it ---
  make(
    "file-read-lesson",
    "33dd000044",
    "python",
    "20190307101112",
    "ok",
    lesson(
      "Colors",
      [
        {
          name: "main.py",
          content: 'with open("colors.txt") as f:\n    for line in f:\n        print(line.strip())\n',
        },
        { name: "colors.txt", content: "crimson\ngoldenrod\nteal\n" },
      ],
    ),
    { expectedOutput: "crimson\ngoldenrod\nteal\n", expectedExtraction: "ok", expectedRun: "output" },
  ),

  // --- lesson using input() ---
  make(
    "input-lesson",
    "44ee000055",
    "python",
    "20190308101112",
    "ok",
    lesson("Ask name", [
      {
        name: "main.py",
        content: 'name = input("What is your name? ")\nprint("hello, " + name)\n',
      },
    ]),
    {
      expectedOutput: "hello, graveyard keeper\n",
      inputs: ["graveyard keeper"],
      expectedExtraction: "ok",
      expectedRun: "output",
    },
  ),

  // --- python3-typed lesson: server-side originally, fidelity in browser unknown ---
  make(
    "python3-lesson",
    "55ff000066",
    "python3",
    "20190309101112",
    "ok",
    lesson("Python 3 demo", [
      {
        name: "main.py",
        // An f-string: Python 3 only, and Skulpt 1.2.0 supports it. (Assignment
        // expressions such as `:=` are a SyntaxError in Skulpt 1.2.0, so a fixture
        // that expects output must not use them.)
        content: "n = 7\nprint(f\"n is {n}\")\n",
      },
    ], "python3"),
    { expectedOutput: "n is 7\n", expectedExtraction: "ok", expectedRun: "output" },
  ),

  // --- lesson with entities, quotes, backslashes and non-ASCII text ---
  make(
    "entities-lesson",
    "66aa110077",
    "python",
    "20190310101112",
    "ok",
    lesson("Entities and unicode", [
      {
        name: "main.py",
        content:
          'print("quote: \\" apostrophe: \' backslash: \\\\ entity-like: &lt;tag&gt; &amp; &quot; unicode: caf\u00e9 \u2603 \u0645\u0631\u062d\u0628\u0627")\n',
      },
    ]),
    {
      expectedOutput:
        'quote: " apostrophe: \' backslash: \\ entity-like: &lt;tag&gt; &amp; &quot; unicode: caf\u00e9 \u2603 \u0645\u0631\u062d\u0628\u0627\n',
      expectedExtraction: "ok",
      expectedRun: "output",
    },
  ),

  // --- lesson importing an unsupported module (a module neither engine has) ---
  make(
    "unsupported-import-lesson",
    "77bb220088",
    "python",
    "20190311101112",
    "ok",
    lesson("Missing helper demo", [
      {
        name: "main.py",
        content: "import classroom_helpers\nprint(classroom_helpers.banner())\n",
      },
    ]),
    { expectedOutput: null, expectedExtraction: "ok", expectedRun: "import-error", missingModule: "classroom_helpers" },
  ),

  // --- lesson that loops forever, for the Stop control ---
  make(
    "infinite-loop-lesson",
    "88cc330099",
    "python",
    "20190312101112",
    "ok",
    lesson("Never stops", [
      {
        name: "main.py",
        content: "count = 0\nwhile True:\n    count += 1\n",
      },
    ]),
    { expectedOutput: null, expectedExtraction: "ok", expectedRun: "never-ends" },
  ),

  // --- truncated capture page: cut off before the lesson object closes ---
  make(
    "truncated-page",
    "99dd4400aa",
    "python",
    "20190313101112",
    "truncated",
    lesson("Cut off", [{ name: "main.py", content: 'print("will never load")\n' }]),
    { expectedOutput: null, expectedExtraction: "truncated-input", expectedRun: "not-run" },
  ),

  // --- capture page with no trinketObject marker at all ---
  make(
    "no-marker-page",
    "aaee5500bb",
    "python",
    "20190314101112",
    "no-marker",
    lesson("Missing marker", [{ name: "main.py", content: 'print("unreachable")\n' }]),
    { expectedOutput: null, expectedExtraction: "no-lesson-object", expectedRun: "not-run" },
  ),
];

export function fixtureByName(name: string): Fixture {
  const found = FIXTURES.find((f) => f.name === name);
  if (!found) throw new Error(`no fixture named ${name}`);
  return found;
}
