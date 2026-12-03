import { describe, it, expect } from "vitest";
import { deflateSync } from "fflate";
import { decodeFragment, encodeFragment, MAX_INFLATED_BYTES } from "../../core/src/fragment";

describe("fragment regression examples", () => {
  it("decompression bomb: tiny fragment inflating past the cap is rejected as inflate-failed", () => {
    const bomb = deflateSync(new Uint8Array(MAX_INFLATED_BYTES * 8).fill(32), { level: 9 });
    const fragment = "1" + Buffer.from(bomb).toString("base64url");
    expect(fragment.length).toBeLessThan(100_000);
    expect(decodeFragment(fragment)).toEqual({ ok: false, error: { kind: "inflate-failed" } });
  });

  it("a normal payload still decodes under the cap", () => {
    const payload = {
      files: [{ name: "main.py", content: "print('hi')\n".repeat(1000) }],
      name: "n", language: "python", captureTimestamp: "20240101000000", originalUrl: "u",
    };
    expect(decodeFragment(encodeFragment(payload))).toEqual({ ok: true, payload });
  });
});
