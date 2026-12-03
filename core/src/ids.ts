/**
 * Trinket ID shapes, in one place for the parser, the index builder and the shard decoder.
 *
 * Short IDs are 10 or 12 lowercase hex characters. `sharePage=true` addresses carry a 24
 * character lowercase hex ID (a database object ID); the index build saw 6,021 distinct ones.
 * Any other length is not an ID.
 */

/** Regex source (no anchors, no flags) for one ID: 10, 12 or 24 lowercase hex characters. */
export const TRINKET_ID_SOURCE = "[0-9a-f]{10}(?:[0-9a-f]{2}|[0-9a-f]{14})?";

const EXACT = new RegExp(`^${TRINKET_ID_SOURCE}$`);

/** True when the whole string is a Trinket ID of 10, 12 or 24 lowercase hex characters. */
export function isTrinketId(text: string): boolean {
  return typeof text === "string" && EXACT.test(text);
}
