# Property-based testing findings

Status after the core library checkpoint (task 9).

## Result

fast-check found no counterexamples in any property implemented so far. No `tests/core/*.regression.test.ts` file exists that came from a fast-check failure.

Properties implemented (files in `tests/core/`):

| Property | Subject | File |
| --- | --- | --- |
| 1 to 5 | Reference parser: round trip, finds every reference and invents none, URL variations, duplicate counting, never throws | `parse-refs.property.test.ts` |
| 6, 7 | Index lookup: single correct status, shard failure isolation | `index-lookup.property.test.ts` |
| 8 | Wayback URL build/validate | `wayback-url.property.test.ts` |
| 9 to 12, 20 | Extractor: never throws, round trip (both code variants, observed layout), truncation, missing marker and malformed JSON, plain-text code never entity-decoded | `extract.property.test.ts`, `extract.regression.test.ts` |
| 13 to 15 | Fragment codec: round trip, URL-safe output, never throws | `fragment.property.test.ts` |
| 17 to 19 | Batch: count consistency, report round trip, one failing capture does not block the rest | `batch.property.test.ts` |

Property 16 (proxy allow-list) is not implemented yet. It belongs to task 16.

## Notes that are not fast-check findings

1. **Inflate-size cap in `core/src/fragment.ts`.** A manual review found that `decodeFragment` could be asked to inflate a small, hostile fragment into a very large buffer (a decompression bomb). A cap on inflated size was added. `tests/core/fragment.regression.test.ts` covers it. fast-check did not find this.
2. **Test-authoring mistakes.** Some early test runs failed because of mistakes in the tests themselves (generators or assertions), not because of defects in the code. They were corrected in the tests. No code change came from them.

## Found by checking against real captures, not by fast-check: the extractor read the wrong page shape

The first extractor extracted 0 of 7 real Wayback captures (2017-2025): five returned `malformed-json` and two `invalid-shape: files`. The extractor, `wrapLessonInCapturePage`, the generators and the fixtures all passed their property tests at the time. fast-check could not find this, because every generator was built from the same wrong assumptions as the code.

What the generators and the helper assumed wrongly:

1. **Escaping.** They assumed the whole JSON object was HTML-entity-escaped (`&quot;` for every quote). Real captures write plain JSON straight into the script. The extractor decoded entities across the whole object before parsing, which turns `&quot;` inside a lesson string into a bare quote and breaks the JSON (`malformed-json`). It would also have corrupted lesson text containing `&lt;` and similar.
2. **Keys.** They assumed a `files` array of `{name, content}`, with `title`/`language`/`updated` aliases. Real objects have `code`, `lang`, `name`, `lastUpdated`, `assets` and many other keys, and no `files`. The guessed keys had been flagged as guesses.
3. **Code variants.** They knew only the multi-file shape. Real captures mostly hold the single source file as plain text in `code`, and one 2024 capture holds an entity-escaped JSON array of files.
4. **Layout.** The helper wrote `var trinketObject = {...};</script>` and the truncation property located the object end by searching for `};</script>`. Real pages continue with `draftObject   = undefined;` and other assignments, with varying whitespace around `=`.
5. **Circularity.** The round-trip property used the helper's own escaping as its model, so it verified that the extractor undid what the helper did, not that it read the real format.

What changed: the extractor, the helper, the generators (both variants, `=` whitespace variations, `<\/` and `\u003c` JSON escapes, entity-like and `trinketObject`-like text in lesson content, assets, the real key set with invented values), Property 10, a new Property 20, the truncation property (now locating the object end from the new layout), `tests/core/extract.regression.test.ts` and the requirements and design.

Limits of the new coverage: the generators now follow the seven-plus-one captures that were described to us. They would not catch a feature that none of those captures had. No real lesson content is in the repository.
