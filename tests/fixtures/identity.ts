/**
 * Fixtures for the identity check (Req 35.6). Lessons written for this project; IDs are made up.
 *
 *  - `own`: a page whose shortCode is its own ID, `b2de000002`.
 *  - `host`: the embed `a1de000001` (it has its own page). Pasting the `own` page for this embed is a mismatch.
 *  - `none`: the embed `c3de000003`; its page carries neither `shortCode` nor `id` (could not be matched).
 *  - `long`: the embed with a 24-character ID; its page carries `id` and no `shortCode` (the presumed match).
 *
 * `tests/fixtures/generate.ts` writes the pages to tests/fixtures/captures/ and adds the four
 * embeds to the sample index.
 */

import type { Lesson, TypeSegment } from "../../core/src/types";

export interface IdentityFixture {
  name: string;
  id: string;
  type: TypeSegment;
  timestamp: string;
  originalUrl: string;
  captureFile: string;
  lesson: Lesson;
  /** Written into the page; `null` leaves the key out. `undefined` = derived from the ID. */
  identity?: { shortCode?: string | null; id?: string | null };
}

function lessonOf(title: string, line: string): Lesson {
  return {
    files: [{ name: "main.py", content: `print("${line}")\n` }],
    name: title,
    language: "python",
    lastUpdated: "2019-03-04T10:11:12.000Z",
    assetNames: [],
    assetReferences: [],
  };
}

function fx(name: string, id: string, title: string, line: string, identity?: IdentityFixture["identity"]): IdentityFixture {
  return {
    name,
    id,
    type: "python",
    timestamp: "20190310101112",
    originalUrl: `https://trinket.io/embed/python/${id}?toggleCode=true`,
    captureFile: `${name}.html`,
    lesson: lessonOf(title, line),
    ...(identity !== undefined ? { identity } : {}),
  };
}

export const IDENTITY_FIXTURES: readonly IdentityFixture[] = [
  fx("identity-own", "b2de000002", "Own page", "this page belongs to b2de000002"),
  fx("identity-host", "a1de000001", "Host page", "this page belongs to a1de000001"),
  fx("identity-none", "c3de000003", "No identity keys", "this page has no shortCode and no id", { shortCode: null, id: null }),
  fx("identity-long", "d4de0000000000000000d4de", "Long ID", "this page carries a 24-character id", { shortCode: null }),
];

export const IDENTITY_OWN = IDENTITY_FIXTURES[0]!;
export const IDENTITY_HOST = IDENTITY_FIXTURES[1]!;
export const IDENTITY_NONE = IDENTITY_FIXTURES[2]!;
export const IDENTITY_LONG = IDENTITY_FIXTURES[3]!;
