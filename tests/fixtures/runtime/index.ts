/**
 * Fidelity_Fixtures (Req 16.1): one original lesson per construct whose behaviour differs
 * between Skulpt engines. Written for this project; no code from any real Trinket lesson.
 * Capture pages in tests/fixtures/runtime/captures/ are generated from this table:
 *   npx tsx tests/fixtures/runtime/generate.ts
 * Pure data (no Node APIs).
 */

import type { Lesson } from "../../../core/src/types";

export interface RuntimeFixture {
  /** Stable key and capture file base name. */
  name: string;
  /** What the fixture exercises, in plain words. */
  construct: string;
  lesson: Lesson;
  /** Fake capture details for the page wrapper. */
  timestamp: string;
  originalUrl: string;
  /** The Python module (if any) the fixture depends on. */
  module?: string;
}

function mk(name: string, construct: string, code: string, n: number, module?: string): RuntimeFixture {
  const id = `f1d0${String(n).padStart(6, "0")}`;
  const f: RuntimeFixture = {
    name,
    construct,
    lesson: {
      files: [{ name: "main.py", content: code }],
      name: `Fidelity fixture: ${name}`,
      language: "python",
      lastUpdated: "2020-01-02T03:04:05.000Z",
      assetNames: [],
      assetReferences: [],
    },
    timestamp: "20200102030405",
    originalUrl: `https://trinket.io/embed/python/${id}`,
  };
  if (module !== undefined) f.module = module;
  return f;
}

/** A valid 1x1 GIF as a data URI: the "image argument" of the addshape fixture. */
export const TINY_GIF_DATA_URI = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

export const RUNTIME_FIXTURES: readonly RuntimeFixture[] = [
  mk(
    "turtle-color-form",
    "turtle colour set with three integers, color(255, 0, 0)",
    [
      "import turtle",
      "t = turtle.Turtle()",
      "t.color(255, 0, 0)",
      "t.forward(40)",
      "t.right(90)",
      "t.forward(40)",
      "print('drew two lines')",
      "",
    ].join("\n"),
    1,
    "turtle",
  ),
  mk(
    "addshape-image",
    "Screen.addshape(name, image) with an image argument",
    [
      "import turtle",
      "screen = turtle.Screen()",
      `screen.addshape('badge', '${TINY_GIF_DATA_URI}')`,
      "t = turtle.Turtle()",
      "t.shape('badge')",
      "t.forward(20)",
      "print('shape registered')",
      "",
    ].join("\n"),
    2,
    "turtle",
  ),
  mk(
    "turtle-handlers",
    "turtle onclick and onkey handlers",
    [
      "import turtle",
      "t = turtle.Turtle()",
      "screen = turtle.Screen()",
      "def on_click(x, y):",
      "    print('clicked', x, y)",
      "def on_key():",
      "    print('key pressed')",
      "t.onclick(on_click)",
      "screen.onclick(on_click)",
      "screen.onkey(on_key, 'a')",
      "screen.listen()",
      "print('handlers registered')",
      "",
    ].join("\n"),
    3,
    "turtle",
  ),
  mk(
    "processing-sketch",
    "processing module: size, setup, draw and a mouse handler",
    [
      "from processing import *",
      "frames = 0",
      "def setup():",
      "    size(120, 80)",
      "    frameRate(30)",
      "def draw():",
      "    global frames",
      "    background(20)",
      "    rect(10, 10, 30, 30)",
      "    frames = frames + 1",
      "    if frames >= 3:",
      "        print('drew', frames, 'frames')",
      "        exit()",
      "def mouseClicked():",
      "    print('mouse clicked')",
      "run()",
      "print('sketch ended')",
      "",
    ].join("\n"),
    4,
    "processing",
  ),
  mk(
    "emoji-print",
    "printed string literal containing an emoji, Python 2 style print",
    ["print('party \u{1F389} time')", ""].join("\n"),
    5,
  ),
  mk(
    "sensehat-basic",
    "sense_hat: SenseHat(), clear(), get_temperature_from_pressure(), one LED matrix call",
    [
      "from sense_hat import SenseHat",
      "sense = SenseHat()",
      "sense.clear()",
      "temperature = sense.get_temperature_from_pressure()",
      "print('temperature reading taken')",
      "sense.set_pixel(0, 0, 255, 0, 0)",
      "print('pixel set')",
      "",
    ].join("\n"),
    6,
    "sense_hat",
  ),
];
