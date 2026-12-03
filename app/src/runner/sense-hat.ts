/**
 * Sense HAT emulator (Req 17).
 *
 * Trinket ran `sense_hat` lessons on its own Sense HAT emulator. Neither Skulpt engine
 * has a `sense_hat` module that ran in this Runner (docs/runtime-fidelity.md), so the
 * Runner registers its own small module with whichever engine runs the lesson.
 *
 * The state lives in `LedModel` (pure TypeScript, tested directly). A short Python module
 * (`sense_hat.py`, below) is the module the lesson imports; it calls one JavaScript
 * function through the `_sense_hat_host` module. Python source and a plain
 * `new Sk.builtin.func` module are the parts both engines share.
 *
 * Every sensor value is fixed (or follows the orientation the visitor sets with the page's
 * controls) and labelled "emulated values". Nothing here reads a real sensor. A function the
 * emulator does not support raises AttributeError and returns no value; the name is reported.
 * The surface follows Trinket's fork of the package (`sense_hat/hat.py`, `stick.py`, read from
 * `skulpt-stdlib.js` of skulpt-dist 0.11.1.34); `tests/core/sense-hat-api.test.ts` compares the names.
 *
 * The LED matrix is drawn with createElement, textContent and property assignment only.
 */

// ---------------------------------------------------------------------------
// Fixed values and the supported list
// ---------------------------------------------------------------------------

/** Emulated sensor readings. The same on every run. They are not measurements. */
export const EMULATED_VALUES = {
  temperature: 25.0,
  temperatureFromPressure: 24.0,
  temperatureFromHumidity: 25.0,
  humidity: 45.0,
  pressure: 1013.0,
  /** Gyroscope at rest, radians per second. */
  gyroRaw: [0, 0, 0],
  /** Strength of the emulated magnetic field in the horizontal plane, and its vertical part, in microtesla. */
  compassHorizontal: 25,
  compassVertical: 40,
  /** Colour sensor, raw red, green, blue and clear counts. */
  colour: [200, 120, 60, 380],
} as const;

/** The orientation the visitor sets with the page's controls, in degrees. Every value starts at 0, as in the fork. */
export interface ImuState {
  pitch: number;
  roll: number;
  yaw: number;
}

/** The exact list of supported method calls (Req 17.3, 54.2). Recorded in docs/runtime-fidelity.md. */
export const SUPPORTED_CALLS: readonly string[] = [
  "SenseHat",
  "clear",
  "set_pixel",
  "get_pixel",
  "set_pixels",
  "get_pixels",
  "show_message",
  "show_letter",
  "get_temperature",
  "get_temperature_from_pressure",
  "get_temperature_from_humidity",
  "get_humidity",
  "get_pressure",
  "set_rotation",
  "flip_h",
  "flip_v",
  "gamma_reset",
  "has_colour_sensor",
  "set_imu_config",
  "get_orientation",
  "get_orientation_degrees",
  "get_orientation_radians",
  "get_compass",
  "get_compass_raw",
  "get_gyroscope",
  "get_gyroscope_raw",
  "get_accelerometer",
  "get_accelerometer_raw",
  "get_events",
  "wait_for_event",
  "close",
];

export { SENSE_HAT_API, type ApiGroup, type ApiSupport } from "../../../core/src/sense-hat-api";

export const EMULATED_LABEL = "emulated values";

// ---------------------------------------------------------------------------
// LED model
// ---------------------------------------------------------------------------

export type Rgb = [number, number, number];

/** Error the Python module turns into a ValueError. */
export class SenseHatValueError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SenseHatValueError";
  }
}

function isByte(n: unknown): n is number {
  return typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 255;
}

function rgbOf(value: unknown, what: string): Rgb {
  if (Array.isArray(value) && value.length === 3 && value.every(isByte)) {
    return [value[0] as number, value[1] as number, value[2] as number];
  }
  throw new SenseHatValueError(`${what} must be three integers from 0 to 255`);
}

function coord(n: unknown, name: string): number {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 7) {
    throw new SenseHatValueError(`${name} must be an integer from 0 to 7`);
  }
  return n;
}

export interface LedModel {
  clear(colour?: unknown): void;
  setPixel(x: unknown, y: unknown, colour: unknown): void;
  getPixel(x: unknown, y: unknown): Rgb;
  setPixels(pixels: unknown): void;
  getPixels(): Rgb[];
  /** The rotation in degrees: 0, 90, 180 or 270. */
  rotation(): number;
  /** Turns the matrix as the fork does. With `redraw` the picture is kept (it is read and written back). */
  setRotation(degrees: unknown, redraw?: boolean): void;
  /** The 64 cells as they sit on the board, whatever the rotation. This is what the page draws. */
  physical(): Rgb[];
}

/** Index of cell (x, y) in the board's memory for each rotation: the fork's `_pix_map` tables as formulas. */
export function physicalIndex(rotation: number, x: number, y: number): number {
  switch (rotation) {
    case 90:
      return 8 * x + 7 - y;
    case 180:
      return 63 - (8 * y + x);
    case 270:
      return 8 * (7 - x) + y;
    default:
      return 8 * y + x;
  }
}

/** 8x8 matrix. Cell (x, y) is index y * 8 + x as the program sees it; `rotation` decides where it sits on the board. */
export function createLedModel(onChange?: (pixels: readonly Rgb[]) => void): LedModel {
  const cells: Rgb[] = Array.from({ length: 64 }, () => [0, 0, 0] as Rgb);
  let rotation = 0;
  const copy = (c: Rgb): Rgb => [c[0], c[1], c[2]];
  const changed = (): void => onChange?.(cells.map(copy));
  const at = (x: number, y: number): number => physicalIndex(rotation, x, y);
  const read = (): Rgb[] => {
    const out: Rgb[] = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out.push(copy(cells[at(x, y)] as Rgb));
    return out;
  };
  const write = (next: Rgb[]): void => {
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) cells[at(x, y)] = copy(next[y * 8 + x] as Rgb);
  };
  return {
    clear(colour) {
      const c = colour === undefined ? ([0, 0, 0] as Rgb) : rgbOf(colour, "colour");
      for (let i = 0; i < 64; i++) cells[i] = [c[0], c[1], c[2]];
      changed();
    },
    setPixel(x, y, colour) {
      const cx = coord(x, "x");
      const cy = coord(y, "y");
      const c = rgbOf(colour, "pixel colour");
      cells[at(cx, cy)] = [c[0], c[1], c[2]];
      changed();
    },
    getPixel(x, y) {
      const cx = coord(x, "x");
      const cy = coord(y, "y");
      return copy(cells[at(cx, cy)] as Rgb);
    },
    setPixels(pixels) {
      if (!Array.isArray(pixels) || pixels.length !== 64) {
        throw new SenseHatValueError("pixel list must have 64 items");
      }
      write(pixels.map((p) => rgbOf(p, "each pixel")));
      changed();
    },
    getPixels: read,
    rotation: () => rotation,
    setRotation(degrees, redraw = true) {
      if (degrees !== 0 && degrees !== 90 && degrees !== 180 && degrees !== 270) {
        throw new SenseHatValueError("Rotation must be 0, 90, 180 or 270 degrees");
      }
      const picture = redraw ? read() : undefined;
      rotation = degrees;
      if (picture !== undefined) write(picture);
      changed();
    },
    physical: () => cells.map(copy),
  };
}

// ---------------------------------------------------------------------------
// Host: the one JavaScript function the Python module calls
// ---------------------------------------------------------------------------

export interface SenseHatSinks {
  /** The LED matrix changed. The cells are in board order (see `LedModel.physical`). */
  onPixels?(pixels: readonly Rgb[]): void;
  /** A sensor reading was returned. `value` is a number or a short text for a group of numbers. */
  onReading?(name: string, value: number | string): void;
  /** show_message or show_letter was called. The text is shown as a label, not scrolled. */
  onMessage?(kind: "message" | "letter", text: string): void;
  /** A call the emulator does not support was reached. */
  onUnsupported?(name: string): void;
  /** A joystick callback of the program raised an error. */
  onCallbackError?(message: string): void;
  /** The orientation the program reads. Shared with the page's controls; defaults to all zero. */
  imu?: ImuState;
}

export type StickDirection = "up" | "down" | "left" | "right" | "middle";
export interface StickEvent {
  timestamp: number;
  direction: StickDirection;
  action: "pressed" | "released" | "held";
}

export interface SenseHatHost {
  model: LedModel;
  /** Called by the Python module through `_sense_hat_host.invoke(name, args)`. */
  call(name: string, args: unknown[]): unknown;
  /** Unsupported calls reached during the run, first-seen order, no duplicates. */
  reached(): string[];
  /** The visitor pushes the joystick: a `pressed` and a `released` event are queued and sent to the program's callbacks. */
  press(direction: StickDirection): void;
  /** Where the program's callbacks are run (set by `installSenseHat`). */
  setDispatcher(fn: ((event: StickEvent) => Promise<unknown> | void) | undefined): void;
  /** Ends the host's connection to the program: no more callbacks. Called when a run ends. */
  close(): void;
}

/** Colour arguments arrive as either one triple or three integers. */
function colourFromArgs(args: unknown[], from: number): unknown {
  if (args.length === from + 3) return args.slice(from, from + 3);
  if (args.length === from + 1) return args[from];
  throw new SenseHatValueError("colour must be one (r, g, b) triple or three integers");
}

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;
const rad = (deg: number): number => (deg * Math.PI) / 180;
/** Degrees in 0 to 360 for the orientation readings, as the fork gives them. */
const wrapDegrees = (deg: number): number => ((deg % 360) + 360) % 360;
/** Radians in -pi to pi, as RTIMULib reports its fusion pose. */
const wrapRadians = (deg: number): number => {
  const d = wrapDegrees(deg);
  return rad(d > 180 ? d - 360 : d);
};
const MAX_QUEUED_EVENTS = 200;
const STICK_DIRECTIONS: readonly string[] = ["up", "down", "left", "right", "middle"];

/** How a reading is shown in the list under the matrix. */
function triple(label: string, v: number[]): string {
  return `${label} ${v.map((n) => round6(n)).join(", ")}`;
}

export function createSenseHatHost(sinks: SenseHatSinks = {}): SenseHatHost {
  const model = createLedModel(() => sinks.onPixels?.(model.physical()));
  const imu: ImuState = sinks.imu ?? { pitch: 0, roll: 0, yaw: 0 };
  const reached: string[] = [];
  const queue: StickEvent[] = [];
  let dispatcher: ((event: StickEvent) => Promise<unknown> | void) | undefined;
  let gamma: number[] = new Array<number>(32).fill(0);
  const LOW_LIGHT_GAMMA = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 10, 10];
  const reading = (name: string, value: number): number => {
    sinks.onReading?.(name, value);
    return value;
  };
  const vector = (name: string, v: number[], shown: string): number[] => {
    sinks.onReading?.(name, shown);
    return v;
  };
  const accel = (): number[] => {
    const p = rad(imu.pitch);
    const r = rad(imu.roll);
    return [round6(0 - Math.sin(p)), round6(Math.sin(r) * Math.cos(p)), round6(Math.cos(r) * Math.cos(p))];
  };
  const compass = (): number[] => {
    const y = rad(imu.yaw);
    return [round6(EMULATED_VALUES.compassHorizontal * Math.cos(y)), round6(0 - EMULATED_VALUES.compassHorizontal * Math.sin(y)), EMULATED_VALUES.compassVertical];
  };
  const push = (direction: StickDirection, action: StickEvent["action"]): void => {
    const event: StickEvent = { timestamp: Date.now() / 1000, direction, action };
    queue.push(event);
    if (queue.length > MAX_QUEUED_EVENTS) queue.shift();
    if (dispatcher !== undefined) {
      try {
        void Promise.resolve(dispatcher(event)).catch((e: unknown) => sinks.onCallbackError?.(e instanceof Error ? e.message : String(e)));
      } catch (e) {
        sinks.onCallbackError?.(e instanceof Error ? e.message : String(e));
      }
    }
  };
  return {
    model,
    reached: () => [...reached],
    press(direction) {
      if (!STICK_DIRECTIONS.includes(direction)) return;
      push(direction, "pressed");
      push(direction, "released");
    },
    setDispatcher(fn) {
      dispatcher = fn;
    },
    close() {
      dispatcher = undefined;
    },
    call(name, args) {
      switch (name) {
        case "init":
          return null;
        case "clear":
          model.clear(args.length === 0 ? undefined : colourFromArgs(args, 0));
          return null;
        case "set_pixel":
          model.setPixel(args[0], args[1], colourFromArgs(args, 2));
          return null;
        case "get_pixel":
          return model.getPixel(args[0], args[1]);
        case "set_pixels":
          model.setPixels(args[0]);
          return null;
        case "get_pixels":
          return model.getPixels();
        case "get_rotation":
          return model.rotation();
        case "set_rotation":
          model.setRotation(args[0], args[1] === undefined ? true : Boolean(args[1]));
          return null;
        case "show_message":
          sinks.onMessage?.("message", String(args[0] ?? ""));
          return null;
        case "show_letter":
          sinks.onMessage?.("letter", String(args[0] ?? ""));
          return null;
        case "get_temperature":
          return reading("get_temperature", EMULATED_VALUES.temperature);
        case "get_temperature_from_pressure":
          return reading("get_temperature_from_pressure", EMULATED_VALUES.temperatureFromPressure);
        case "get_temperature_from_humidity":
          return reading("get_temperature_from_humidity", EMULATED_VALUES.temperatureFromHumidity);
        case "get_humidity":
          return reading("get_humidity", EMULATED_VALUES.humidity);
        case "get_pressure":
          return reading("get_pressure", EMULATED_VALUES.pressure);
        case "orientation_degrees": {
          const v = [wrapDegrees(imu.roll), wrapDegrees(imu.pitch), wrapDegrees(imu.yaw)];
          vector("get_orientation_degrees", v, `roll ${v[0]}, pitch ${v[1]}, yaw ${v[2]}`);
          return v;
        }
        case "orientation_radians": {
          const v = [wrapRadians(imu.roll), wrapRadians(imu.pitch), wrapRadians(imu.yaw)].map(round6);
          vector("get_orientation_radians", v, `roll ${v[0]}, pitch ${v[1]}, yaw ${v[2]}`);
          return v;
        }
        case "compass":
          return reading("get_compass", wrapDegrees(imu.yaw));
        case "compass_raw": {
          const v = compass();
          return vector("get_compass_raw", v, triple("x, y, z (microtesla):", v));
        }
        case "gyro_raw": {
          const v = [...EMULATED_VALUES.gyroRaw];
          return vector("get_gyroscope_raw", v, triple("x, y, z (radians per second):", v));
        }
        case "accel_raw": {
          const v = accel();
          return vector("get_accelerometer_raw", v, triple("x, y, z (G):", v));
        }
        case "colour": {
          const v = [...EMULATED_VALUES.colour];
          return vector("colour", v, triple("red, green, blue, clear (raw counts):", v));
        }
        case "imu_config":
          // Accepted. The emulated values do not depend on which sensors are enabled.
          return null;
        case "get_gamma":
          return [...gamma];
        case "set_gamma":
          if (!Array.isArray(args[0]) || args[0].length !== 32 || !args[0].every((n) => typeof n === "number")) throw new SenseHatValueError("Gamma array must be of length 32");
          gamma = [...(args[0] as number[])];
          return null;
        case "gamma_reset":
          gamma = new Array<number>(32).fill(0);
          return null;
        case "low_light_set":
          gamma = args[0] ? [...LOW_LIGHT_GAMMA] : new Array<number>(32).fill(0);
          return null;
        case "stick_events": {
          // args[0]: how many to take (absent: all). Each event is [timestamp, direction, action].
          const n = typeof args[0] === "number" ? args[0] : queue.length;
          return queue.splice(0, n).map((e) => [e.timestamp, e.direction, e.action]);
        }
        case "unsupported": {
          const n = String(args[0] ?? "");
          if (!reached.includes(n)) reached.push(n);
          sinks.onUnsupported?.(n);
          return null;
        }
        default:
          throw new SenseHatValueError(`unknown emulator call ${name}`);
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Static scan (best effort)
// ---------------------------------------------------------------------------

/** Method names the scan never reports (SenseHat attributes that are not calls of interest). */
const IGNORED = new Set<string>(SUPPORTED_CALLS);

/**
 * Best-effort scan for Sense HAT calls the emulator does not support. Finds names bound to
 * `SenseHat()` and reports `name.method(` calls whose method is not in SUPPORTED_CALLS,
 * plus `SenseHat().method(`. First-seen order, no duplicates. Never throws. A call made
 * through an alias this scan cannot see is reported only if it is reached during the run.
 */
export function scanSenseHatCalls(code: string): string[] {
  const found: string[] = [];
  if (typeof code !== "string") return found;
  try {
    const names = new Set<string>();
    for (const m of code.matchAll(/^\s*([A-Za-z_]\w*)\s*=\s*(?:[A-Za-z_]\w*\.)?SenseHat\s*\(/gm)) {
      if (m[1] !== undefined) names.add(m[1]);
    }
    const add = (method: string | undefined): void => {
      if (method !== undefined && !IGNORED.has(method) && !found.includes(method)) found.push(method);
    };
    for (const name of names) {
      const re = new RegExp(`(?<![\\w.])${name}\\s*\\.\\s*([A-Za-z_]\\w*)\\s*\\(`, "g");
      for (const m of code.matchAll(re)) add(m[1]);
    }
    for (const m of code.matchAll(/SenseHat\s*\(\s*\)\s*\.\s*([A-Za-z_]\w*)\s*\(/g)) add(m[1]);
  } catch {
    // return what was found
  }
  return found;
}

// ---------------------------------------------------------------------------
// The module registered with the engine
// ---------------------------------------------------------------------------

/** JavaScript module `_sense_hat_host`: `invoke(name, args)` forwards to `Sk.senseHatHost`; `set_dispatcher(fn)` hands over the function that runs the joystick callbacks. */
export const SENSE_HAT_BRIDGE_JS = `
var $builtinmodule = function (name) {
  var mod = {};
  mod.invoke = new Sk.builtin.func(function (pyName, pyArgs) {
    var host = Sk.senseHatHost;
    if (!host) { throw new Sk.builtin.RuntimeError("Sense HAT emulator is not loaded"); }
    var result;
    try {
      result = host(Sk.ffi.remapToJs(pyName), Sk.ffi.remapToJs(pyArgs));
    } catch (e) {
      if (e && e.name === "SenseHatValueError") { throw new Sk.builtin.ValueError(e.message); }
      throw e;
    }
    return Sk.ffi.remapToPy(result === undefined ? null : result);
  });
  mod.set_dispatcher = new Sk.builtin.func(function (pyFn) {
    if (Sk.senseHatSetDispatcher) { Sk.senseHatSetDispatcher(pyFn); }
    return Sk.builtin.none.none$;
  });
  return mod;
};
`;

/**
 * Python module `sense_hat`, written to the surface of the fork's package. Any attribute not defined
 * here raises AttributeError naming it. Values come from the host and are emulated.
 */
export const SENSE_HAT_PY = `
import time
import _sense_hat_host as _h

DIRECTION_UP = 'up'
DIRECTION_DOWN = 'down'
DIRECTION_LEFT = 'left'
DIRECTION_RIGHT = 'right'
DIRECTION_MIDDLE = 'middle'

ACTION_PRESSED = 'pressed'
ACTION_RELEASED = 'released'
ACTION_HELD = 'held'

class InputEvent(object):
    def __init__(self, timestamp, direction, action):
        self.timestamp = timestamp
        self.direction = direction
        self.action = action
    def __len__(self):
        return 3
    def __getitem__(self, i):
        return (self.timestamp, self.direction, self.action)[i]
    def __iter__(self):
        return iter((self.timestamp, self.direction, self.action))
    def __repr__(self):
        return "InputEvent(timestamp=" + repr(self.timestamp) + ", direction='" + self.direction + "', action='" + self.action + "')"

class SenseStick(object):
    def __init__(self):
        self._callbacks = {}
        self._dispatching = False

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_value, exc_tb):
        self.close()

    def get_events(self):
        return [InputEvent(e[0], e[1], e[2]) for e in _h.invoke("stick_events", [])]

    def wait_for_event(self, emptybuffer=False):
        if emptybuffer:
            _h.invoke("stick_events", [])
        while True:
            found = _h.invoke("stick_events", [1])
            if len(found) > 0:
                e = found[0]
                return InputEvent(e[0], e[1], e[2])
            time.sleep(0.05)

    def _dispatch(self, timestamp, direction, action):
        event = InputEvent(timestamp, direction, action)
        for key in (direction, '*'):
            fn = self._callbacks.get(key)
            if fn is not None:
                try:
                    fn(event)
                except TypeError as err:
                    # A callback may take no argument. Only a complaint about arguments means that.
                    if "argument" in str(err):
                        fn()
                    else:
                        raise

    def _set(self, key, fn):
        self._callbacks[key] = fn
        if not self._dispatching:
            self._dispatching = True
            _h.set_dispatcher(self._dispatch)

    @property
    def direction_up(self):
        return self._callbacks.get('up')
    @direction_up.setter
    def direction_up(self, fn):
        self._set('up', fn)

    @property
    def direction_down(self):
        return self._callbacks.get('down')
    @direction_down.setter
    def direction_down(self, fn):
        self._set('down', fn)

    @property
    def direction_left(self):
        return self._callbacks.get('left')
    @direction_left.setter
    def direction_left(self, fn):
        self._set('left', fn)

    @property
    def direction_right(self):
        return self._callbacks.get('right')
    @direction_right.setter
    def direction_right(self, fn):
        self._set('right', fn)

    @property
    def direction_middle(self):
        return self._callbacks.get('middle')
    @direction_middle.setter
    def direction_middle(self, fn):
        self._set('middle', fn)

    @property
    def direction_any(self):
        return self._callbacks.get('*')
    @direction_any.setter
    def direction_any(self, fn):
        self._set('*', fn)

GAIN_MAP = {1: 0, 4: 1, 16: 2, 60: 3}

class ColourSensor(object):
    def __init__(self, gain=1, integration_cycles=1):
        self.gain = gain
        self.integration_cycles = integration_cycles

    @property
    def enabled(self):
        return True

    @property
    def gain(self):
        return self._gain
    @gain.setter
    def gain(self, value):
        if value in GAIN_MAP:
            self._gain = value
        else:
            raise RuntimeError("Cannot set gain to " + str(value) + ". Values: (1, 4, 16, 60)")

    @property
    def integration_cycles(self):
        return self._cycles
    @integration_cycles.setter
    def integration_cycles(self, cycles):
        if 1 <= cycles <= 256:
            self._cycles = cycles
        else:
            raise RuntimeError("Cannot set integration cycles to " + str(cycles) + " (1-256)")

    @property
    def integration_time(self):
        return self._cycles * 0.0024

    @property
    def max_raw(self):
        if self._cycles >= 64:
            return 65536
        return 1024 * self._cycles

    @property
    def colour_raw(self):
        return tuple(_h.invoke("colour", []))

    @property
    def red_raw(self):
        return self.colour_raw[0]
    @property
    def green_raw(self):
        return self.colour_raw[1]
    @property
    def blue_raw(self):
        return self.colour_raw[2]
    @property
    def clear_raw(self):
        return self.colour_raw[3]

    @property
    def colour(self):
        return self.colour_raw
    @property
    def color(self):
        return self.colour_raw
    @property
    def color_raw(self):
        return self.colour_raw
    @property
    def red(self):
        return self.colour_raw[0]
    @property
    def green(self):
        return self.colour_raw[1]
    @property
    def blue(self):
        return self.colour_raw[2]
    @property
    def clear(self):
        return self.colour_raw[3]

_LOW_LIGHT = [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 10, 10]

class SenseHat(object):
    def __init__(self, *args, **kwargs):
        _h.invoke("init", [])
        self._stick = SenseStick()
        self._colour = ColourSensor()

    # LED matrix
    def clear(self, *colour):
        _h.invoke("clear", list(colour))

    def set_pixel(self, x, y, *colour):
        _h.invoke("set_pixel", [x, y] + list(colour))

    def get_pixel(self, x, y):
        return _h.invoke("get_pixel", [x, y])

    def set_pixels(self, pixels):
        _h.invoke("set_pixels", [[list(p) for p in pixels]])

    def get_pixels(self):
        return _h.invoke("get_pixels", [])

    @property
    def rotation(self):
        return _h.invoke("get_rotation", [])
    @rotation.setter
    def rotation(self, r):
        self.set_rotation(r, True)

    def set_rotation(self, r=0, redraw=True):
        _h.invoke("set_rotation", [r, redraw])

    def flip_h(self, redraw=True):
        pixels = self.get_pixels()
        flipped = []
        for i in range(8):
            row = pixels[i * 8:i * 8 + 8]
            row.reverse()
            flipped.extend(row)
        if redraw:
            self.set_pixels(flipped)
        return flipped

    def flip_v(self, redraw=True):
        pixels = self.get_pixels()
        flipped = []
        for i in range(7, -1, -1):
            flipped.extend(pixels[i * 8:i * 8 + 8])
        if redraw:
            self.set_pixels(flipped)
        return flipped

    def show_message(self, text, *args, **kwargs):
        _h.invoke("show_message", [str(text)])

    def show_letter(self, letter, *args, **kwargs):
        _h.invoke("show_letter", [str(letter)])

    @property
    def gamma(self):
        return _h.invoke("get_gamma", [])
    @gamma.setter
    def gamma(self, buffer):
        if len(buffer) != 32:
            raise ValueError('Gamma array must be of length 32')
        for b in buffer:
            if b > 31:
                raise ValueError('Gamma values must be bewteen 0 and 31')
        _h.invoke("set_gamma", [list(buffer)])

    def gamma_reset(self):
        _h.invoke("gamma_reset", [])

    @property
    def low_light(self):
        return self.gamma == _LOW_LIGHT
    @low_light.setter
    def low_light(self, value):
        _h.invoke("low_light_set", [bool(value)])

    # Environmental sensors
    def get_humidity(self):
        return _h.invoke("get_humidity", [])
    @property
    def humidity(self):
        return self.get_humidity()

    def get_temperature_from_humidity(self):
        return _h.invoke("get_temperature_from_humidity", [])

    def get_temperature_from_pressure(self):
        return _h.invoke("get_temperature_from_pressure", [])

    def get_temperature(self):
        return _h.invoke("get_temperature", [])
    @property
    def temp(self):
        return self.get_temperature_from_humidity()
    @property
    def temperature(self):
        return self.get_temperature_from_humidity()

    def get_pressure(self):
        return _h.invoke("get_pressure", [])
    @property
    def pressure(self):
        return self.get_pressure()

    # Inertial sensors: values follow the orientation set with the page's controls
    def set_imu_config(self, compass_enabled, gyro_enabled, accel_enabled):
        if (not isinstance(compass_enabled, bool)
        or not isinstance(gyro_enabled, bool)
        or not isinstance(accel_enabled, bool)):
            raise TypeError('All set_imu_config parameters must be of boolan type')
        _h.invoke("imu_config", [compass_enabled, gyro_enabled, accel_enabled])

    def get_orientation_radians(self):
        v = _h.invoke("orientation_radians", [])
        return {'roll': float(v[0]), 'pitch': float(v[1]), 'yaw': float(v[2])}
    @property
    def orientation_radians(self):
        return self.get_orientation_radians()

    def get_orientation_degrees(self):
        v = _h.invoke("orientation_degrees", [])
        return {'roll': float(v[0]), 'pitch': float(v[1]), 'yaw': float(v[2])}
    def get_orientation(self):
        return self.get_orientation_degrees()
    @property
    def orientation(self):
        return self.get_orientation_degrees()

    def get_compass(self):
        return float(_h.invoke("compass", []))
    @property
    def compass(self):
        return self.get_compass()

    def _xyz(self, name):
        v = _h.invoke(name, [])
        return {'x': float(v[0]), 'y': float(v[1]), 'z': float(v[2])}

    def get_compass_raw(self):
        return self._xyz("compass_raw")
    @property
    def compass_raw(self):
        return self.get_compass_raw()

    def get_gyroscope(self):
        return self.get_orientation_degrees()
    @property
    def gyro(self):
        return self.get_gyroscope()
    @property
    def gyroscope(self):
        return self.get_gyroscope()

    def get_gyroscope_raw(self):
        return self._xyz("gyro_raw")
    @property
    def gyro_raw(self):
        return self.get_gyroscope_raw()
    @property
    def gyroscope_raw(self):
        return self.get_gyroscope_raw()

    def get_accelerometer(self):
        return self.get_orientation_degrees()
    @property
    def accel(self):
        return self.get_accelerometer()
    @property
    def accelerometer(self):
        return self.get_accelerometer()

    def get_accelerometer_raw(self):
        return self._xyz("accel_raw")
    @property
    def accel_raw(self):
        return self.get_accelerometer_raw()
    @property
    def accelerometer_raw(self):
        return self.get_accelerometer_raw()

    # Joystick and colour sensor
    @property
    def stick(self):
        return self._stick

    @property
    def colour(self):
        return self._colour
    @property
    def color(self):
        return self._colour

    def has_colour_sensor(self):
        return True

    def __getattr__(self, name):
        _h.invoke("unsupported", [name])
        raise AttributeError("the Sense HAT emulator does not support " + name)

AstroPi = SenseHat
`;

interface SkLike {
  builtinFiles?: { files: Record<string, string> };
  senseHatHost?: unknown;
  senseHatSetDispatcher?: unknown;
  misceval?: { callsimAsync?: (suspensions: unknown, fn: unknown, ...args: unknown[]) => Promise<unknown> };
  ffi?: { remapToPy?: (v: unknown) => unknown };
}

/**
 * Register the module with the engine that will run the lesson, and point it at `host`.
 * Replaces the engine's own `sense_hat` package files, if any, so only this module is used.
 */
export function installSenseHat(sk: SkLike, host: SenseHatHost): boolean {
  const files = sk.builtinFiles?.files;
  if (files === undefined) return false;
  for (const key of Object.keys(files)) {
    if (key.startsWith("src/lib/sense_hat/")) delete files[key];
  }
  files["src/lib/_sense_hat_host.js"] = SENSE_HAT_BRIDGE_JS;
  files["src/lib/sense_hat.py"] = SENSE_HAT_PY;
  sk.senseHatHost = (name: string, args: unknown[]) => host.call(name, args);
  // The joystick callbacks the program sets run as their own call, while the main program waits or sleeps.
  sk.senseHatSetDispatcher = (pyFn: unknown) => {
    host.setDispatcher((event) => {
      const call = sk.misceval?.callsimAsync;
      const toPy = sk.ffi?.remapToPy;
      if (call === undefined || toPy === undefined) return undefined;
      return call.call(sk.misceval, null, pyFn, toPy(event.timestamp), toPy(event.direction), toPy(event.action));
    });
  };
  return true;
}

// ---------------------------------------------------------------------------
// DOM rendering
// ---------------------------------------------------------------------------

export interface SenseHatView {
  update(pixels: readonly Rgb[]): void;
  reading(name: string, value: number | string): void;
  message(kind: "message" | "letter", text: string): void;
  unsupported(names: readonly string[]): void;
  reset(): void;
}

/**
 * Build the LED matrix and its labels inside `parts`. 64 `div[data-led]` cells, colours set
 * through `style.backgroundColor`; all text through `textContent`. Never uses innerHTML.
 */
export function createSenseHatView(parts: {
  matrix: HTMLElement;
  readings: HTMLElement;
  message: HTMLElement;
  unsupported: HTMLElement;
}): SenseHatView {
  const cells: HTMLElement[] = [];
  parts.matrix.replaceChildren();
  for (let i = 0; i < 64; i++) {
    const cell = document.createElement("div");
    cell.setAttribute("data-led", String(i));
    cell.className = "led";
    cell.style.backgroundColor = "rgb(0, 0, 0)";
    parts.matrix.append(cell);
    cells.push(cell);
  }
  const latest = new Map<string, number | string>();
  const renderReadings = (): void => {
    parts.readings.replaceChildren();
    for (const [name, value] of latest) {
      const li = document.createElement("li");
      li.textContent = `${name}() returned ${value} (${EMULATED_LABEL}, not a measurement)`;
      parts.readings.append(li);
    }
  };
  return {
    update(pixels) {
      for (let i = 0; i < 64; i++) {
        const c = pixels[i] ?? [0, 0, 0];
        (cells[i] as HTMLElement).style.backgroundColor = `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
      }
    },
    reading(name, value) {
      latest.set(name, value);
      renderReadings();
    },
    message(kind, text) {
      parts.message.textContent =
        kind === "message"
          ? `show_message("${text}") was called. Shown here as text, not scrolled on the LEDs (${EMULATED_LABEL}).`
          : `show_letter("${text}") was called. Shown here as text, not drawn on the LEDs (${EMULATED_LABEL}).`;
    },
    unsupported(names) {
      parts.unsupported.textContent =
        names.length === 0 ? "" : `Not supported by the emulator, no value returned: ${names.map((n) => `${n}()`).join(", ")}.`;
    },
    reset() {
      for (const c of cells) c.style.backgroundColor = "rgb(0, 0, 0)";
      latest.clear();
      parts.readings.replaceChildren();
      parts.message.textContent = "";
      parts.unsupported.textContent = "";
    },
  };
}
