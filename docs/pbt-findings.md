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
| 9 to 12 | Extractor: never throws, round trip, truncation, missing marker and malformed JSON | `extract.property.test.ts` |
| 13 to 15 | Fragment codec: round trip, URL-safe output, never throws | `fragment.property.test.ts` |
| 17 to 19 | Batch: count consistency, report round trip, one failing capture does not block the rest | `batch.property.test.ts` |

Property 16 (proxy allow-list) is not implemented yet. It belongs to task 16.

## Notes that are not fast-check findings

1. **Inflate-size cap in `core/src/fragment.ts`.** A manual review found that `decodeFragment` could be asked to inflate a small, hostile fragment into a very large buffer (a decompression bomb). A cap on inflated size was added. `tests/core/fragment.regression.test.ts` covers it. fast-check did not find this.
2. **Test-authoring mistakes.** Some early test runs failed because of mistakes in the tests themselves (generators or assertions), not because of defects in the code. They were corrected in the tests. No code change came from them.
