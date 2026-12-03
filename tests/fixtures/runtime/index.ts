/**
 * Fidelity_Fixtures (Req 16.1): one original lesson per construct whose behaviour differs
 * between Skulpt engines. Written for this project; no code from any real Trinket lesson.
 * Capture pages in tests/fixtures/runtime/captures/ are generated from this table:
 *   npx tsx tests/fixtures/runtime/generate.ts
 * Pure data (no Node APIs).
 */

import { fixtureAssetUrl } from "../assets";
import type { AssetReference, Lesson, LessonFile } from "../../../core/src/types";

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
  /** What the program must print, exactly. A run that finishes with other output is not a pass. */
  expectedOutput: string;
  /** Lines given to input() and raw_input(), in order. */
  inputs?: string[];
  /** What the Runner must be given for this fixture: assets, the image mode, and a stand-in archive. */
  runner?: {
    archivedImageMode: boolean;
    /** Answer requests to web.archive.org with a 1x1 image instead of the network. */
    fakeArchive: "image";
  };
}

function mk(name: string, construct: string, code: string | LessonFile[], n: number, module: string | undefined, expectedOutput: string): RuntimeFixture {
  const id = `f1d0${String(n).padStart(6, "0")}`;
  const f: RuntimeFixture = {
    name,
    construct,
    expectedOutput,
    lesson: {
      files: typeof code === "string" ? [{ name: "main.py", content: code }] : code,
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

export const RUNTIME_FIXTURES: readonly RuntimeFixture[] = withInputs([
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
    "drew two lines\n",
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
    "shape registered\n",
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
    "handlers registered\n",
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
      "        print('drew %d frames' % frames)",
      "        exit()",
      "def mouseClicked():",
      "    print('mouse clicked')",
      "run()",
      "print('sketch ended')",
      "",
    ].join("\n"),
    4,
    "processing",
    "drew 3 frames\nsketch ended\n",
  ),
  mk(
    "emoji-print",
    "printed string literal with non-ASCII text (an emoji, an accented letter, a symbol) and a backslash escape in the same literal",
    ["print('party \u{1F389} time, caf\u00e9 \\\\ \u2603')", ""].join("\n"),
    5,
    undefined,
    "party \u{1F389} time, caf\u00e9 \\ \u2603\n",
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
    "temperature reading taken\npixel set\n",
  ),
  mk(
    "turtle-color-variables",
    "three integers (0-255) passed to color() and bgcolor() through variables, in a sibling module",
    [
      {
        name: "main.py",
        content: ["import turtle", "import palette", "t = turtle.Turtle()", "screen = turtle.Screen()", "palette.paint(screen, t)", "t.forward(30)", "print('painted with the palette module')", ""].join("\n"),
      },
      {
        name: "palette.py",
        content: [
          "def paint(screen, t):",
          "    r = 200",
          "    g = 40",
          "    b = 90",
          "    screen.bgcolor(r, g, b)",
          "    t.color(r, g, b)",
          "",
        ].join("\n"),
      },
    ],
    7,
    "turtle",
    "painted with the palette module\n",
  ),
  mk(
    "turtle-color-tuple-variable",
    "a tuple variable built earlier, passed to color()",
    [
      "import turtle",
      "t = turtle.Turtle()",
      "red = 255",
      "c = (red, 0, 128)",
      "t.color(c)",
      "t.pencolor(c)",
      "t.forward(30)",
      "print('tuple colour used')",
      "",
    ].join("\n"),
    8,
    "turtle",
    "tuple colour used\n",
  ),
  mkAssets(
    "processing-loadimage",
    "processing sketch that calls loadImage() for a name in the lesson's asset list",
    [
      "from processing import *",
      "img = None",
      "def setup():",
      "    global img",
      "    size(100, 60)",
      "    img = loadImage('badge.png')",
      "def draw():",
      "    background(0)",
      "    image(img, 0, 0)",
      "    print('image drawn')",
      "    exit()",
      "run()",
      "print('sketch ended')",
      "",
    ].join("\n"),
    9,
    "processing",
    "image drawn\nsketch ended\n",
    [{ name: "badge.png", url: fixtureAssetUrl(11) }],
  ),
  mk(
    "fstring-print",
    "an f-string (Python 3.6 syntax) in a lesson of type python",
    ["name = 'ada'", "print(f'hello {name}')", ""].join("\n"),
    11,
    undefined,
    "hello ada\n",
  ),
  mk(
    "print-statement",
    "a print statement with a format operator, and one with two items (Trinket's default rules for type python)",
    ["x = 3", "print 'value is %d' % (x * 2)", "print 'two', 'words'", ""].join("\n"),
    12,
    undefined,
    "value is 6\ntwo words\n",
  ),
  mk(
    "raw-input",
    "raw_input() read into a variable, then used in a print statement",
    ["name = raw_input('Name? ')", "print 'name length', len(name)", ""].join("\n"),
    13,
    undefined,
    "name length 3\n",
  ),
  mk(
    "integer-division",
    "/ and // between integers, and ** with a negative exponent, under the default rules",
    ["print 7 / 2", "print 7 // 2", "print 2 ** -1", ""].join("\n"),
    14,
    undefined,
    "3.5\n3\n0.5\n",
  ),
  mk(
    "hashbang-python2",
    "a first line #!/usr/bin/python2 switches to the Python 2 rules: / between integers gives an integer",
    ["#!/usr/bin/python2", "print 7 / 2", "print 7 // 2", ""].join("\n"),
    15,
    undefined,
    "3\n3\n",
  ),
  mk(
    "hashbang-python3",
    "a first line #!/usr/bin/env python3 switches to the Python 3 rules: print is a function",
    ["#!/usr/bin/env python3", "print('a', 'b')", "print(7 / 2)", ""].join("\n"),
    16,
    undefined,
    "a b\n3.5\n",
  ),
  mk(
    "version-comment-python2",
    "a first line comment # python 2 switches to the Python 2 rules",
    ["# python 2", "print 7 / 2", ""].join("\n"),
    17,
    undefined,
    "3\n",
  ),
], { "raw-input": ["Ada"] });

/** Attaches the lines a fixture's input() and raw_input() read. */
function withInputs(fixtures: RuntimeFixture[], inputs: Record<string, string[]>): RuntimeFixture[] {
  return fixtures.map((f) => (inputs[f.name] !== undefined ? { ...f, inputs: inputs[f.name]! } : f));
}

/** Asset references the fixtures above use use the real address shape and length (see ../assets.ts); nothing is ever requested from them. */
function mkAssets(name: string, construct: string, code: string, n: number, module: string, expectedOutput: string, assets: AssetReference[]): RuntimeFixture {
  const f = mk(name, construct, code, n, module, expectedOutput);
  f.lesson.assetNames = assets.map((a) => a.name);
  f.lesson.assetReferences = assets;
  f.runner = { archivedImageMode: true, fakeArchive: "image" };
  return f;
}

/**
 * Lessons whose own structure decides the result, not the engine: a circular import. They are
 * run through the Runner by `npm run verify:runtime` and compared with CPython by hand (see
 * docs/runtime-fidelity.md). They are not in the engine table or the agreement test.
 */
export const LESSON_DEFECT_FIXTURES: readonly RuntimeFixture[] = [
  mk(
    "circular-import",
    "a sibling module does `import main` and reads a name from it while main.py is importing the module",
    [
      {
        name: "main.py",
        content: ["import turtle", "import events", "", "def on_click_func(x, y):", "    print('clicked', x, y)", "", "events.register()", "print('registered')", ""].join("\n"),
      },
      {
        name: "events.py",
        content: ["import main", "", "handler = main.on_click_func", "", "def register():", "    print('handler is', handler)", ""].join("\n"),
      },
    ],
    10,
    "turtle",
    "",
  ),
];
