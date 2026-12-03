import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { createLedModel, createSenseHatHost, scanSenseHatCalls } from "../../app/src/runner/sense-hat";

const byte = fc.integer({ min: 0, max: 255 });
const coord = fc.integer({ min: 0, max: 7 });

describe("Property 24: Sense HAT pixel round trip", () => {
  it("get_pixel returns the triple given to set_pixel, for every cell and colour", () => {
    fc.assert(
      fc.property(coord, coord, byte, byte, byte, (x, y, r, g, b) => {
        const model = createLedModel();
        model.setPixel(x, y, [r, g, b]);
        expect(model.getPixel(x, y)).toEqual([r, g, b]);
      }),
    );
  });

  it("holds through the host call path used by the Python module", () => {
    fc.assert(
      fc.property(coord, coord, byte, byte, byte, (x, y, r, g, b) => {
        const host = createSenseHatHost();
        host.call("set_pixel", [x, y, r, g, b]);
        expect(host.call("get_pixel", [x, y])).toEqual([r, g, b]);
      }),
    );
  });

  it("set_pixel changes only its own cell", () => {
    fc.assert(
      fc.property(coord, coord, byte, byte, byte, (x, y, r, g, b) => {
        const model = createLedModel();
        model.setPixel(x, y, [r, g, b]);
        const all = model.getPixels();
        for (let i = 0; i < 64; i++) {
          if (i === y * 8 + x) continue;
          expect(all[i]).toEqual([0, 0, 0]);
        }
      }),
    );
  });

  it("set_pixels then get_pixels returns the same 64 triples", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(byte, byte, byte), { minLength: 64, maxLength: 64 }), (px) => {
        const model = createLedModel();
        model.setPixels(px);
        expect(model.getPixels()).toEqual(px);
      }),
    );
  });

  it("rejects out-of-range input instead of storing it", () => {
    fc.assert(
      fc.property(fc.integer({ min: 256, max: 100000 }), (bad) => {
        const model = createLedModel();
        expect(() => model.setPixel(0, 0, [bad, 0, 0])).toThrow();
        expect(model.getPixel(0, 0)).toEqual([0, 0, 0]);
      }),
    );
  });

  it("scanSenseHatCalls never throws on arbitrary text", () => {
    fc.assert(fc.property(fc.string({ unit: "binary" }), (s) => Array.isArray(scanSenseHatCalls(s))));
  });
});

import { physicalIndex } from "../../app/src/runner/sense-hat";

describe("Sense HAT rotation (Req 54.2)", () => {
  const rotation = fc.constantFrom(0, 90, 180, 270);
  it("every rotation maps the 64 cells onto the 64 board positions exactly once", () => {
    fc.assert(
      fc.property(rotation, (r) => {
        const seen = new Set<number>();
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) seen.add(physicalIndex(r, x, y));
        expect(seen.size).toBe(64);
        expect(Math.min(...seen)).toBe(0);
        expect(Math.max(...seen)).toBe(63);
      }),
    );
  });
  it("set_rotation with redraw keeps the picture the program sees", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(byte, byte, byte), { minLength: 64, maxLength: 64 }), rotation, rotation, (px, r1, r2) => {
        const model = createLedModel();
        model.setRotation(r1);
        model.setPixels(px);
        model.setRotation(r2);
        expect(model.getPixels()).toEqual(px);
        expect(model.rotation()).toBe(r2);
      }),
    );
  });
  it("set_rotation without redraw turns what is on the board, so the picture turns with it", () => {
    fc.assert(
      fc.property(coord, coord, byte, (x, y, v) => {
        const model = createLedModel();
        model.setPixel(x, y, [v, 0, 0]);
        const board = model.physical();
        model.setRotation(90, false);
        expect(model.physical()).toEqual(board); // the board does not move
        expect(model.getPixel(0, 0)).toEqual(board[physicalIndex(90, 0, 0)]);
      }),
    );
  });
  it("a rotation other than 0, 90, 180 or 270 is a ValueError and changes nothing", () => {
    fc.assert(
      fc.property(fc.integer().filter((n) => ![0, 90, 180, 270].includes(n)), (n) => {
        const model = createLedModel();
        expect(() => model.setRotation(n)).toThrow(/0, 90, 180 or 270/);
        expect(model.rotation()).toBe(0);
      }),
    );
  });
});

describe("Sense HAT orientation values (Req 54.3)", () => {
  const deg = fc.integer({ min: 0, max: 359 });
  it("the accelerometer vector has length 1 G and the compass heading equals yaw", () => {
    fc.assert(
      fc.property(deg, deg, deg, (pitch, roll, yaw) => {
        const host = createSenseHatHost({ imu: { pitch, roll, yaw } });
        const [x, y, z] = host.call("accel_raw", []) as number[];
        expect(Math.hypot(x as number, y as number, z as number)).toBeCloseTo(1, 4);
        expect(host.call("compass", [])).toBe(yaw);
        const [rr, pp, yy] = host.call("orientation_degrees", []) as number[];
        expect([rr, pp, yy]).toEqual([roll, pitch, yaw]);
      }),
    );
  });
  it("the orientation controls change what is read, and the other values stay fixed", () => {
    const imu = { pitch: 0, roll: 0, yaw: 0 };
    const host = createSenseHatHost({ imu });
    expect(host.call("accel_raw", [])).toEqual([0, 0, 1]);
    imu.pitch = 90;
    expect((host.call("accel_raw", []) as number[])[0]).toBe(-1);
    expect(host.call("gyro_raw", [])).toEqual([0, 0, 0]);
    expect(host.call("get_pressure", [])).toBe(1013);
  });
});
