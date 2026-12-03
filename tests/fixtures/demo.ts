/**
 * The demonstration lesson (Req 30). Written for this project; it is not a recovered lesson and
 * not a copy of any Trinket lesson. `tests/fixtures/generate.ts` wraps it in the `trinketObject`
 * page shape (marked `"__fixture": true`) and writes the page and a one-entry demo index to
 * `tests/fixtures/demo/`, with a copy under `app/public/demo/` that the first screen loads.
 * The ID is made up and is not in the real index.
 */

import { DEMO_EMBED_ADDRESS, DEMO_ID, DEMO_ORIGINAL_URL, DEMO_TIMESTAMP } from "../../core/src/demo";
import type { IndexEntry, Lesson } from "../../core/src/types";

export { DEMO_ID, DEMO_EMBED_ADDRESS, DEMO_ORIGINAL_URL, DEMO_TIMESTAMP };
export const DEMO_TYPE = "python" as const;

export const DEMO_LESSON: Lesson = {
  name: "Demonstration: turning squares (written for this project)",
  language: "python",
  lastUpdated: "2026-01-01T00:00:00.000Z",
  files: [
    {
      name: "main.py",
      content: [
        "# A demonstration lesson written for this project. It is not a recovered lesson.",
        "import turtle",
        "",
        "t = turtle.Turtle()",
        "t.speed(0)",
        "t.hideturtle()",
        "colors = ['orange', 'purple', 'green', 'red']",
        "",
        "for i in range(48):",
        "    t.color(colors[i % 4])",
        "    for side in range(4):",
        "        t.forward(24 + i * 3)",
        "        t.right(90)",
        "    t.right(7.5)",
        "",
        "print('The demonstration drawing is finished.')",
        "",
      ].join("\n"),
    },
  ],
  assetNames: [],
  assetReferences: [],
};

export const DEMO_EXPECTED_OUTPUT = "The demonstration drawing is finished.\n";

export const DEMO_ENTRY: IndexEntry = {
  trinketId: DEMO_ID,
  type: DEMO_TYPE,
  newestCaptureTimestamp: DEMO_TIMESTAMP,
  originalUrl: DEMO_ORIGINAL_URL,
  httpStatus: 200,
};
