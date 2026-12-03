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
| 17 to 19 | Batch: count consistency, report round trip, one failing capture doesn't block the rest | `batch.property.test.ts` |

Property 16 (proxy allow-list) isn't implemented yet. It belongs to task 16.

## Notes that aren't fast-check findings

1. **Inflate-size cap in `core/src/fragment.ts`.** A manual review found that `decodeFragment` could be asked to inflate a small, hostile fragment into a very large buffer (a decompression bomb). A cap on inflated size was added. `tests/core/fragment.regression.test.ts` covers it. fast-check did not find this.
2. **Test-authoring mistakes.** Some early test runs failed because of mistakes in the tests themselves (generators or assertions), not because of defects in the code. They were corrected in the tests. No code change came from them.

## Found by checking against real captures, not by fast-check: the extractor read the wrong page shape

The first extractor extracted 0 of 7 real Wayback captures (2017-2025): five returned `malformed-json` and two `invalid-shape: files`. The extractor, `wrapLessonInCapturePage`, the generators and the fixtures all passed their property tests at the time. fast-check could not find this, because every generator was built from the same wrong assumptions as the code.

What the generators and the helper assumed wrongly:

1. **Escaping.** They assumed the whole JSON object was HTML-entity-escaped (`&quot;` for every quote). Real captures write plain JSON straight into the script. The extractor decoded entities across the whole object before parsing, which turns `&quot;` inside a lesson string into a bare quote and breaks the JSON (`malformed-json`). It would also have corrupted lesson text containing `&lt;` and similar.
2. **Keys.** They assumed a `files` array of `{name, content}`, with `title`/`language`/`updated` aliases. Real objects have `code`, `lang`, `name`, `lastUpdated`, `assets` and many other keys, and no `files`. The guessed keys had been flagged as guesses.
3. **Code variants.** They knew only the multi-file shape. The brief then said that real captures mostly hold the single source file as plain text in `code`. That statement was wrong, see the next section.
4. **Layout.** The helper wrote `var trinketObject = {...};</script>` and the truncation property located the object end by searching for `};</script>`. Real pages continue with `draftObject   = undefined;` and other assignments, with varying whitespace around `=`.
5. **Circularity.** The round-trip property used the helper's own escaping as its model, so it verified that the extractor undid what the helper did, not that it read the real format.

What changed: the extractor, the helper, the generators (both variants, `=` whitespace variations, `<\/` and `\u003c` JSON escapes, entity-like and `trinketObject`-like text in lesson content, assets, the real key set with invented values), Property 10, a new Property 20, the truncation property (now locating the object end from the new layout), `tests/core/extract.regression.test.ts` and the requirements and design.

Limits of the new coverage: the generators now follow the seven-plus-one captures that were described to us. They would not catch a feature that none of those captures had. No real lesson content is in the repository.

## Found by a wider sample: the brief itself was wrong about `code`

The brief said that in the plain-text variant the `code` value is the source as it is and must not be entity-decoded. The requirement, the design, the extractor, the generators and Property 20 ("plain-text code is never entity-decoded") all followed it, and all passed. Evidence from 62 real captures, now on hand, says otherwise:

- `code` is an entity-escaped JSON array of files in 58 captures and a single-file source in 4.
- Of those 4, two hold entity text exactly where Python needs quotes (`shape(&#39;turtle&#39;)`), which stopped one lesson with a syntax error. None holds a raw quote or angle bracket.
- The seven captures described earlier as plain text were in fact the array variant.

So `code` is entity-escaped in both variants: decode first, then decide between an array and plain text. This is the second case in this repository of a wrong assumption about real data. The first was the page shape. This time the wrong assumption was in the brief and was copied into the spec, the code and the generators, so every test agreed with it. A sample of 55 captures drawn from the index at random found it, where seven hand-picked captures had not.

What changed: the requirement (4.9 and 4.10, and the Code_Variant entry), the design, `extractLesson` (decode one level, then decide), `wrapLessonInCapturePage` (writes variant A entity-escaped, with options for escaping twice or not at all), Property 20 (now: escaped once comes back exactly, escaped twice loses one level, written raw loses only entity text), the regression tests, and the fixtures, which were regenerated.

Decoder behaviour for odd input is fixed in the code and the tests. Exactly one level is decoded, so a source escaped twice keeps one level of entities visible. A lesson that really contains `&quot;` looks the same once escaped, so a second pass would damage it. A partly escaped source decodes to the characters it was meant to have. An `&` that starts no known entity stays as written. Whether any real capture is escaped twice is unknown here, because no capture text is kept in this repository.
