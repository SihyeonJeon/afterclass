/**
 * Fixtures for a lesson too long for a link and for a program that floods its output (Req 45, 46).
 * Both are written for this project; the data in the long one is made by a fixed pseudo-random
 * generator, so every run builds the same text.
 *
 *  Prints use one argument, so they read the same under every language rule (Req 44).
 *  - `LONG_FIXTURE`: embed `e5de000005`. Its encoded fragment is over FRAGMENT_LENGTH_LIMIT and
 *    well under MAX_MESSAGE_FRAGMENT_LENGTH, so it runs in the page but gets no link. It has a
 *    file with a directory part in its name, to check the zip's entry names.
 *  - `FLOOD_FILES`: a program that prints without a pause until stopped.
 */

import type { Lesson } from "../../core/src/types";
import type { IdentityFixture } from "./identity";

/** A fixed linear congruential generator (Numerical Recipes constants). */
function hexData(lines: number, perLine: number): string {
  let x = 12345;
  const rows: string[] = [];
  for (let i = 0; i < lines; i++) {
    let row = "";
    for (let j = 0; j < perLine; j++) {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      row += (x >>> 24).toString(16).padStart(2, "0");
    }
    rows.push(`    "${row}",`);
  }
  return rows.join("\n");
}

export const LONG_MAIN =
  [
    "# A lesson with a long table of made-up data, written for this project.",
    "table = [",
    hexData(320, 32),
    "]",
    "print('rows: %d' % len(table))",
    "print('first row starts ' + table[0][:4])",
    "print('1 < 2 and \"quoted\" and it\\'s fine')",
  ].join("\n") + "\n";

const LONG_ID = "e5de000005";

export const LONG_FIXTURE: IdentityFixture = {
  name: "long-lesson",
  id: LONG_ID,
  type: "python",
  timestamp: "20190310101112",
  originalUrl: `https://trinket.io/embed/python/${LONG_ID}?toggleCode=true`,
  captureFile: "long-lesson.html",
  lesson: {
    files: [
      { name: "main.py", content: LONG_MAIN },
      { name: "../notes/data.txt", content: "notes for the long lesson\n" },
    ],
    name: "A long lesson",
    language: "python",
    lastUpdated: "2019-03-04T10:11:12.000Z",
    assetNames: [],
    assetReferences: [],
  } satisfies Lesson,
};

/** Prints a numbered line in an endless loop. */
export const FLOOD_FILES = [
  {
    name: "main.py",
    content: ["i = 0", "while True:", "    i = i + 1", "    print('flood line %d of a program that never stops' % i)", ""].join("\n"),
  },
];
