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
 * Every sensor value is fixed and labelled "emulated values". Nothing here reads a real
 * sensor. A function the emulator does not support raises AttributeError and returns no
 * value; the name is reported.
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
  humidity: 45.0,
  pressure: 1013.0,
} as const;

/** The exact list of supported calls (Req 17.3). Recorded in docs/runtime-fidelity.md. */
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
  "get_humidity",
  "get_pressure",
];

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
}

/** 8x8 matrix, row-major: cell (x, y) is index y * 8 + x. */
export function createLedModel(onChange?: (pixels: readonly Rgb[]) => void): LedModel {
  const cells: Rgb[] = Array.from({ length: 64 }, () => [0, 0, 0] as Rgb);
  const changed = (): void => onChange?.(cells.map((c) => [c[0], c[1], c[2]] as Rgb));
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
      cells[cy * 8 + cx] = [c[0], c[1], c[2]];
      changed();
    },
    getPixel(x, y) {
      const c = cells[coord(y, "y") * 8 + coord(x, "x")] as Rgb;
      return [c[0], c[1], c[2]];
    },
    setPixels(pixels) {
      if (!Array.isArray(pixels) || pixels.length !== 64) {
        throw new SenseHatValueError("pixel list must have 64 items");
      }
      const next = pixels.map((p) => rgbOf(p, "each pixel"));
      for (let i = 0; i < 64; i++) cells[i] = next[i] as Rgb;
      changed();
    },
    getPixels() {
      return cells.map((c) => [c[0], c[1], c[2]] as Rgb);
    },
  };
}

// ---------------------------------------------------------------------------
// Host: the one JavaScript function the Python module calls
// ---------------------------------------------------------------------------

export interface SenseHatSinks {
  /** The LED matrix changed. */
  onPixels?(pixels: readonly Rgb[]): void;
  /** A sensor reading was returned. */
  onReading?(name: string, value: number): void;
  /** show_message or show_letter was called. The text is shown as a label, not scrolled. */
  onMessage?(kind: "message" | "letter", text: string): void;
  /** A call the emulator does not support was reached. */
  onUnsupported?(name: string): void;
}

export interface SenseHatHost {
  model: LedModel;
  /** Called by the Python module through `_sense_hat_host.invoke(name, args)`. */
  call(name: string, args: unknown[]): unknown;
  /** Unsupported calls reached during the run, first-seen order, no duplicates. */
  reached(): string[];
}

/** Colour arguments arrive as either one triple or three integers. */
function colourFromArgs(args: unknown[], from: number): unknown {
  if (args.length === from + 3) return args.slice(from, from + 3);
  if (args.length === from + 1) return args[from];
  throw new SenseHatValueError("colour must be one (r, g, b) triple or three integers");
}

export function createSenseHatHost(sinks: SenseHatSinks = {}): SenseHatHost {
  const model = createLedModel(sinks.onPixels);
  const reached: string[] = [];
  const reading = (name: string, value: number): number => {
    sinks.onReading?.(name, value);
    return value;
  };
  return {
    model,
    reached: () => [...reached],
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
        case "get_humidity":
          return reading("get_humidity", EMULATED_VALUES.humidity);
        case "get_pressure":
          return reading("get_pressure", EMULATED_VALUES.pressure);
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

/** JavaScript module `_sense_hat_host`: `invoke(name, args)` forwards to `Sk.senseHatHost`. */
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
  return mod;
};
`;

/** Python module `sense_hat`. Any attribute not defined here raises AttributeError. */
export const SENSE_HAT_PY = `
import _sense_hat_host as _h

class SenseHat(object):
    def __init__(self, *args, **kwargs):
        _h.invoke("init", [])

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

    def show_message(self, text, *args, **kwargs):
        _h.invoke("show_message", [str(text)])

    def show_letter(self, letter, *args, **kwargs):
        _h.invoke("show_letter", [str(letter)])

    def get_temperature(self):
        return _h.invoke("get_temperature", [])

    def get_temperature_from_pressure(self):
        return _h.invoke("get_temperature_from_pressure", [])

    def get_humidity(self):
        return _h.invoke("get_humidity", [])

    def get_pressure(self):
        return _h.invoke("get_pressure", [])

    def __getattr__(self, name):
        _h.invoke("unsupported", [name])
        raise AttributeError("the Sense HAT emulator does not support " + name)
`;

interface SkLike {
  builtinFiles?: { files: Record<string, string> };
  senseHatHost?: unknown;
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
  return true;
}

// ---------------------------------------------------------------------------
// DOM rendering
// ---------------------------------------------------------------------------

export interface SenseHatView {
  update(pixels: readonly Rgb[]): void;
  reading(name: string, value: number): void;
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
  const latest = new Map<string, number>();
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
