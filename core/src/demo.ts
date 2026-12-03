/**
 * Constants of the demonstration (Req 30). The lesson itself is a fixture
 * (`tests/fixtures/demo.ts`); the app loads its capture page and one-entry index from
 * `demo/` next to the page. The ID is made up and is not in the real index.
 */

export const DEMO_ID = "dead000001";
/** The dead embed address the demonstration starts from. The parser reads it like any other. */
export const DEMO_EMBED_ADDRESS = `https://trinket.io/embed/python/${DEMO_ID}`;
export const DEMO_ORIGINAL_URL = `${DEMO_EMBED_ADDRESS}?toggleCode=true`;
/** A made-up capture time. No such capture exists; the demonstration never links to the archive. */
export const DEMO_TIMESTAMP = "20260101000000";

/** Said wherever the demonstration's result is shown (Req 30.2). */
export const DEMO_NOTICE =
  "This is a demonstration. The lesson was written for this project. It is not a recovered lesson, and no archived copy of it exists.";
