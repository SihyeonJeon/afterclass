/**
 * Identity check for a pasted capture page (Req 35). Pure; no DOM, no network.
 *
 * Measured on 7 of 7 real captures: the lesson object has `shortCode`, equal to the
 * 10-character embed ID, and `id`, a 24-character hexadecimal string. That a 24-character embed
 * ID equals `id` is presumed and has not been verified, so a result built on it is worded as a
 * comparison of the two values, not as proof.
 */

import { isTrinketId } from "./ids";

export interface PageIdentity {
  shortCode?: string | undefined;
  objectId?: string | undefined;
}

export type IdentityVerdict =
  /** The key that applies equals the selected ID. */
  | { kind: "match"; by: "shortCode" | "id" }
  /** The key that applies is present and differs. `pageId` is the value the page carries. */
  | { kind: "mismatch"; by: "shortCode" | "id"; pageId: string }
  /** The key that applies is absent, so the page cannot be matched to the selected ID. */
  | { kind: "unmatched" };

const norm = (s: string): string => s.trim().toLowerCase();

/**
 * A 10 or 12 character selected ID is compared with `shortCode`; a 24 character one with `id`.
 * Never throws; the result depends only on the arguments.
 */
export function checkIdentity(selectedId: string, page: PageIdentity): IdentityVerdict {
  try {
    const selected = norm(String(selectedId));
    const by = selected.length === 24 ? "id" : "shortCode";
    const value = by === "id" ? page.objectId : page.shortCode;
    if (typeof value !== "string" || norm(value) === "") return { kind: "unmatched" };
    return norm(value) === selected ? { kind: "match", by } : { kind: "mismatch", by, pageId: value };
  } catch {
    return { kind: "unmatched" };
  }
}

/** The embed ID a page names for itself: its `shortCode` if that has the shape of an ID, else its `id`. */
export function pageOwnId(page: PageIdentity): string | undefined {
  for (const v of [page.shortCode, page.objectId]) {
    if (typeof v === "string" && isTrinketId(norm(v))) return norm(v);
  }
  return undefined;
}

/** What the page says it is, for the message: "shortCode abc..." or "id abc...". */
export function describePageIdentity(page: PageIdentity): string {
  const parts: string[] = [];
  if (typeof page.shortCode === "string" && page.shortCode !== "") parts.push(`shortCode ${page.shortCode}`);
  if (typeof page.objectId === "string" && page.objectId !== "") parts.push(`id ${page.objectId}`);
  return parts.join(", ");
}
