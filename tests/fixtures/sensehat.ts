/**
 * Sense HAT lessons (Req 54.5): original programs shaped like classroom lessons, one per group of calls
 * the emulator supports, and one that ends on a call it does not. Written for this project. Each is
 * wrapped in the trinketObject page shape by `tests/fixtures/generate.ts` into
 * `tests/fixtures/captures/sensehat-<name>.html`. Pure data (no Node APIs).
 */

import type { Lesson } from "../../core/src/types";

export interface SenseHatFixture {
  name: string;
  /** 10 hexadecimal characters. */
  id: string;
  /** What the lesson is about, in plain words. */
  topic: string;
  code: string;
  /** The orientation the page's controls are set to for the run (degrees). Default 0, 0, 0. */
  imu?: { pitch: number; roll: number; yaw: number };
  /** Joystick pushes made while the program runs, in milliseconds after it starts. */
  presses?: { afterMs: number; direction: "up" | "down" | "left" | "right" | "middle" }[];
  /** What it must print, exactly. For the unsupported lesson this is what is printed before the run ends. */
  expectedOutput: string;
  /** The error the run must end with, when it is meant to end with one. */
  endsWith?: { type: "AttributeError"; mentions: string };
}

const TIMESTAMP = "20240301101010";

export const SENSE_HAT_FIXTURES: readonly SenseHatFixture[] = [
  {
    name: "orientation",
    id: "5e45e10001",
    topic: "Reading pitch, roll and yaw in degrees and radians",
    imu: { pitch: 30, roll: 10, yaw: 200 },
    code: `from sense_hat import SenseHat

sense = SenseHat()
o = sense.get_orientation()
print("pitch %.1f roll %.1f yaw %.1f" % (o["pitch"], o["roll"], o["yaw"]))
d = sense.orientation
print("same dict: %s" % (d == o))
r = sense.get_orientation_radians()
print("radians pitch %.3f roll %.3f yaw %.3f" % (r["pitch"], r["roll"], r["yaw"]))
print("gyro (orientation from gyro) yaw %.1f" % sense.get_gyroscope()["yaw"])
print("accel (orientation from accel) pitch %.1f" % sense.accel["pitch"])
`,
    expectedOutput: `pitch 30.0 roll 10.0 yaw 200.0
same dict: True
radians pitch 0.524 roll 0.175 yaw -2.793
gyro (orientation from gyro) yaw 200.0
accel (orientation from accel) pitch 30.0
`,
  },
  {
    name: "compass",
    id: "5e45e10002",
    topic: "A compass that shows north on the LED matrix",
    imu: { pitch: 0, roll: 0, yaw: 90 },
    code: `from sense_hat import SenseHat

sense = SenseHat()
north = sense.get_compass()
print("north is at %.1f degrees" % north)
print("same: %s" % (sense.compass == north))
raw = sense.get_compass_raw()
print("raw x %.1f y %.1f z %.1f" % (raw["x"], raw["y"], raw["z"]))
if 45 < north < 135:
    sense.set_pixel(7, 3, 255, 255, 255)
print(sense.get_pixel(7, 3))
`,
    expectedOutput: `north is at 90.0 degrees
same: True
raw x 0.0 y -25.0 z 40.0
[255, 255, 255]
`,
  },
  {
    name: "motion-raw",
    id: "5e45e10003",
    topic: "Raw accelerometer, gyroscope and set_imu_config",
    imu: { pitch: 0, roll: 90, yaw: 0 },
    code: `from sense_hat import SenseHat

sense = SenseHat()
sense.set_imu_config(True, True, True)
a = sense.get_accelerometer_raw()
print("accel x %.2f y %.2f z %.2f" % (a["x"], a["y"], a["z"]))
g = sense.gyro_raw
print("gyro x %.2f y %.2f z %.2f" % (g["x"], g["y"], g["z"]))
sense.set_imu_config(False, False, True)
print("accel again: %s" % (sense.accelerometer_raw == a))
try:
    sense.set_imu_config(1, 0, 1)
except TypeError:
    print("set_imu_config wants True or False")
`,
    expectedOutput: `accel x 0.00 y 1.00 z 0.00
gyro x 0.00 y 0.00 z 0.00
accel again: True
set_imu_config wants True or False
`,
  },
  {
    name: "rotation-flips",
    id: "5e45e10004",
    topic: "Turning and flipping the picture",
    code: `from sense_hat import SenseHat

sense = SenseHat()
sense.clear()
sense.set_pixel(0, 0, 255, 0, 0)
print("rotation %s" % sense.rotation)
sense.set_rotation(90)
print("after set_rotation(90): %s %s" % (sense.rotation, sense.get_pixel(0, 0)))
sense.rotation = 0
sense.flip_h()
print("flip_h: corner now at (7, 0): %s %s" % (sense.get_pixel(7, 0), sense.get_pixel(0, 0)))
sense.flip_v()
print("flip_v: corner now at (7, 7): %s" % sense.get_pixel(7, 7))
sense.set_rotation(180, False)
print("no redraw, (0, 0) now shows what was at (7, 7): %s" % sense.get_pixel(0, 0))
try:
    sense.set_rotation(45)
except ValueError:
    print("rotation has to be 0, 90, 180 or 270")
`,
    expectedOutput: `rotation 0
after set_rotation(90): 90 [255, 0, 0]
flip_h: corner now at (7, 0): [255, 0, 0] [0, 0, 0]
flip_v: corner now at (7, 7): [255, 0, 0]
no redraw, (0, 0) now shows what was at (7, 7): [255, 0, 0]
rotation has to be 0, 90, 180 or 270
`,
  },
  {
    name: "joystick",
    id: "5e45e10005",
    topic: "A dot that moves with the joystick",
    presses: [
      { afterMs: 150, direction: "right" },
      { afterMs: 300, direction: "down" },
      { afterMs: 450, direction: "middle" },
    ],
    code: `from sense_hat import SenseHat, ACTION_PRESSED
import time

sense = SenseHat()
x = 3
y = 3
sense.set_pixel(x, y, 255, 255, 255)
seen = 0
while seen < 3:
    for event in sense.stick.get_events():
        if event.action == ACTION_PRESSED:
            seen += 1
            sense.set_pixel(x, y, 0, 0, 0)
            if event.direction == "right":
                x = min(x + 1, 7)
            elif event.direction == "down":
                y = min(y + 1, 7)
            elif event.direction == "middle":
                x = 3
                y = 3
            sense.set_pixel(x, y, 255, 255, 255)
            print("%s -> %d %d" % (event.direction, x, y))
    time.sleep(0.05)
print("events left: %d" % len(sense.stick.get_events()))
`,
    expectedOutput: `right -> 4 3
down -> 4 4
middle -> 3 3
events left: 0
`,
  },
  {
    name: "joystick-callbacks",
    id: "5e45e10006",
    topic: "Joystick callbacks, with and without the event argument",
    presses: [
      { afterMs: 150, direction: "up" },
      { afterMs: 350, direction: "left" },
    ],
    code: `from sense_hat import SenseHat
import time

sense = SenseHat()

def pushed_up(event):
    print("up: %s" % event.action)

def pushed_left():
    print("left")

sense.stick.direction_up = pushed_up
sense.stick.direction_left = pushed_left
print("waiting")
time.sleep(0.7)
print("done")
`,
    expectedOutput: `waiting
up: pressed
up: released
left
left
done
`,
  },
  {
    name: "colour-and-light",
    id: "5e45e10007",
    topic: "The colour sensor and low light",
    code: `from sense_hat import SenseHat

sense = SenseHat()
print("has colour sensor: %s" % sense.has_colour_sensor())
r, g, b, c = sense.colour.colour
print("red %d green %d blue %d clear %d" % (r, g, b, c))
print("gain %d max_raw %d" % (sense.colour.gain, sense.colour.max_raw))
print("low light: %s" % sense.low_light)
sense.low_light = True
print("low light: %s" % sense.low_light)
sense.gamma_reset()
print("low light: %s" % sense.low_light)
sense.show_message("Hello")
`,
    expectedOutput: `has colour sensor: True
red 200 green 120 blue 60 clear 380
gain 1 max_raw 1024
low light: False
low light: True
low light: False
`,
  },
  {
    name: "unsupported-call",
    id: "5e45e10008",
    topic: "A lesson that loads an image file, which the emulator does not do",
    code: `from sense_hat import SenseHat

sense = SenseHat()
sense.clear()
print("loading the picture")
sense.load_image("smiley.png")
print("never printed")
`,
    expectedOutput: `loading the picture
`,
    endsWith: { type: "AttributeError", mentions: "load_image" },
  },
];

export function senseHatLesson(f: SenseHatFixture): Lesson {
  return {
    files: [{ name: "main.py", content: f.code }],
    name: `Sense HAT: ${f.topic}`,
    language: "python",
    lastUpdated: "2024-03-01T10:10:10.000Z",
    assetNames: [],
    assetReferences: [],
    shortCode: f.id,
  };
}

export const senseHatCaptureFile = (f: SenseHatFixture): string => `sensehat-${f.name}.html`;
export const senseHatOriginalUrl = (f: SenseHatFixture): string => `https://trinket.io/embed/python/${f.id}`;
export const SENSE_HAT_TIMESTAMP = TIMESTAMP;
