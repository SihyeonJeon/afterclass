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
