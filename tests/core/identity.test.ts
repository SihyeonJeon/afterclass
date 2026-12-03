import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { extractLesson } from "../../core/src/extract";
import { checkIdentity, describePageIdentity, pageOwnId } from "../../core/src/identity";
import { IDENTITY_FIXTURES, IDENTITY_HOST, IDENTITY_LONG, IDENTITY_NONE, IDENTITY_OWN } from "../fixtures/identity";

const read = (file: string) => {
  const r = extractLesson(readFileSync(join(__dirname, "..", "fixtures", "captures", file), "utf8"));
  if (!r.ok) throw new Error(r.error.message);
  return r.lesson;
};

describe("checkIdentity (Req 35.2)", () => {
  const page = { shortCode: "007ce36640", objectId: "5a1b2c3d4e5f60718293a4b5" };
  it("a 10 or 12 character ID is compared with shortCode", () => {
    expect(checkIdentity("007ce36640", page)).toEqual({ kind: "match", by: "shortCode" });
    expect(checkIdentity("007CE36640", page)).toEqual({ kind: "match", by: "shortCode" });
    expect(checkIdentity("111111111111", { shortCode: "111111111111" })).toEqual({ kind: "match", by: "shortCode" });
    expect(checkIdentity("aaaaaaaaaa", page)).toEqual({ kind: "mismatch", by: "shortCode", pageId: "007ce36640" });
  });
  it("a 24 character ID is compared with id", () => {
    expect(checkIdentity("5a1b2c3d4e5f60718293a4b5", page)).toEqual({ kind: "match", by: "id" });
    expect(checkIdentity("ffffffffffffffffffffffff", page)).toEqual({ kind: "mismatch", by: "id", pageId: "5a1b2c3d4e5f60718293a4b5" });
  });
  it("when the key that applies is absent the page could not be matched, even if the other key is there", () => {
    expect(checkIdentity("007ce36640", { objectId: "5a1b2c3d4e5f60718293a4b5" })).toEqual({ kind: "unmatched" });
    expect(checkIdentity("5a1b2c3d4e5f60718293a4b5", { shortCode: "5a1b2c3d4e" })).toEqual({ kind: "unmatched" });
    expect(checkIdentity("007ce36640", {})).toEqual({ kind: "unmatched" });
    expect(checkIdentity("007ce36640", { shortCode: "" })).toEqual({ kind: "unmatched" });
  });
  it("property: a function of its arguments only, never throws, and a value always matches itself", () => {
    fc.assert(
      fc.property(fc.string(), fc.option(fc.string(), { nil: undefined }), fc.option(fc.string(), { nil: undefined }), (id, sc, oid) => {
        const a = checkIdentity(id, { shortCode: sc, objectId: oid });
        const b = checkIdentity(id, { shortCode: sc, objectId: oid });
        expect(a).toEqual(b);
        expect(["match", "mismatch", "unmatched"]).toContain(a.kind);
      }),
    );
    fc.assert(
      fc.property(fc.stringMatching(/^[0-9a-f]{10}$/), (id) => {
        expect(checkIdentity(id, { shortCode: id }).kind).toBe("match");
        expect(checkIdentity(id, { shortCode: id.toUpperCase() }).kind).toBe("match");
      }),
    );
  });
});

describe("pageOwnId and describePageIdentity", () => {
  it("prefers shortCode, then a 24 character id, and says nothing for junk", () => {
    expect(pageOwnId({ shortCode: "b2de000002", objectId: "5a1b2c3d4e5f60718293a4b5" })).toBe("b2de000002");
    expect(pageOwnId({ objectId: "5a1b2c3d4e5f60718293a4b5" })).toBe("5a1b2c3d4e5f60718293a4b5");
    expect(pageOwnId({ shortCode: "nothex", objectId: "short" })).toBeUndefined();
    expect(describePageIdentity({ shortCode: "b2de000002" })).toBe("shortCode b2de000002");
  });
});

describe("identity fixtures (Req 35.6)", () => {
  it("each page extracts and carries the keys it was written with", () => {
    const own = read(IDENTITY_OWN.captureFile);
    expect(own.shortCode).toBe(IDENTITY_OWN.id);
    expect(own.objectId).toHaveLength(24);
    const none = read(IDENTITY_NONE.captureFile);
    expect([none.shortCode, none.objectId]).toEqual([undefined, undefined]);
    const long = read(IDENTITY_LONG.captureFile);
    expect([long.shortCode, long.objectId]).toEqual([undefined, IDENTITY_LONG.id]);
  });
  it("the pages give the verdicts the panel relies on", () => {
    const own = read(IDENTITY_OWN.captureFile);
    expect(checkIdentity(IDENTITY_OWN.id, own).kind).toBe("match");
    expect(checkIdentity(IDENTITY_HOST.id, own)).toEqual({ kind: "mismatch", by: "shortCode", pageId: IDENTITY_OWN.id });
    expect(checkIdentity(IDENTITY_NONE.id, read(IDENTITY_NONE.captureFile)).kind).toBe("unmatched");
    expect(checkIdentity(IDENTITY_LONG.id, read(IDENTITY_LONG.captureFile)).kind).toBe("match");
    expect(IDENTITY_FIXTURES).toHaveLength(4);
  });
});
