# Fragment encoding

The replacement runner takes a lesson from the URL fragment, so no server stores it.
Implementation: `core/src/fragment.ts`. Measurement: `tests/core/fragment.measure.test.ts`.

## Scheme (version 1)

1. Build a JSON object with these keys: `files` (each `{name, content}`), `name`, `language`, `captureTimestamp`, `originalUrl`, and `lastUpdated` when present, `assetNames` when the lesson has Trinket-hosted assets, and `assetsOmitted` when names were dropped by the cap (see below).
2. Replace lone UTF-16 surrogates with U+FFFD. This is the one lossy step. Well-formed strings round-trip exactly.
3. `JSON.stringify`, then UTF-8 encode.
4. Raw deflate (no zlib header), level 9, via `fflate`.
5. base64url without padding (alphabet `A-Za-z0-9-_`).
6. Prefix one version character, `1`.

The provenance fields (`captureTimestamp`, `originalUrl`, `lastUpdated`) are inside the compressed payload, so the length check counts them. A decoder rejects an unknown version character with `bad-version`. Inflated output is capped at `MAX_INFLATED_BYTES` (4 MiB) to defend against decompression bombs.

The length limit applies to the fragment string (version character plus base64url text), not to the whole URL. The visitor-facing replacement URL is the runner URL, `#`, and the fragment.

## Asset names

`assetNames` lists the names of assets (images etc.) that Trinket hosted. Only names are carried, never URLs or content, so the runner page can show the "not recovered" note. Caps: at most `MAX_ASSET_NAMES` = 20 names, each at most `MAX_ASSET_NAME_LENGTH` = 100 code points. Longer names are truncated. Names beyond the 20th are dropped and counted in `assetsOmitted`, so the runner still states the true number of assets. The decoder applies the same caps. Both fields are optional and omitted when empty, so a fragment without them decodes as before. Measured cost: 3 typical names (`logo.png`, `background.jpg`, `sprite.gif`) add 49 fragment characters; 20 names of 100 characters add 1,264 (worst case, mostly incompressible). Both fit the 8000 limit with the small lesson measured above.

## Measured fragment lengths

Measured by running the encoder in Node 24 on lessons written inside the test. These are lengths of the encoded string, which is a measurement. Each lesson includes provenance fields.

| Lesson | JSON chars | Fragment chars |
| --- | ---: | ---: |
| Small single file (`main.py`) | 333 | 331 |
| Five small turtle files | 1,284 | 473 |
| 20 near-duplicate large files | 146,600 | 1,692 |
| 10 files of pseudo-random code, 60 lines each | 30,098 | 16,033 |

- Provenance (timestamp, original URL, last-updated) adds about 108 fragment characters to the small lesson.
- Repetitive code compresses very well (the 146,600 character lesson fits in 1,692). Code with little repetition compresses to roughly half its size, so the poorly compressible case exceeds the limit. Real lessons usually sit between these cases. This is a gap: no real lesson was measured, because no real lesson code may be in the repo.

## Chosen limit

```
FRAGMENT_LENGTH_LIMIT = 8000
```

Reasoning:

- 8000 characters holds roughly 14,000 characters of poorly compressible code, and far more of ordinary code. That covers the small and multi-file cases measured above.
- The fragment is never sent to a server, so web-server request-line limits do not apply to it. The limits that matter are the browser, and any tool the teacher pastes the link into.
- 8000 is well below every modern browser figure listed below, so a link at the limit keeps a large margin.
- 8000 is above the roughly 2,000 to 2,083 character figure that older Internet Explorer and legacy Edge are said to accept. That figure is the usual rule of thumb for "works everywhere", but a limit of 2,000 would reject many ordinary multi-file lessons. Those browsers are not supported, so the limit is deliberately not set to it.
- Over the limit, the app reports both numbers and does not offer the link as working. Under it, the app still shows both numbers.

## Browser address-bar ceilings

**None of these was measured.** The author of this task had no way to paste a long URL into real Chrome, Firefox, Safari or Edge address bars, so no ceiling here is a measurement. All figures are published or remembered and unverified. Re-measure in each real browser before relying on them, and update this section when that is done.

| Browser | Figure | Status |
| --- | --- | --- |
| Internet Explorer | 2,083 characters | Published (Microsoft figure, cited in [Stack Overflow](https://stackoverflow.com/questions/6573022/what-is-the-maximum-length-of-url-in-browser)). Unverified. |
| Legacy Edge | 2,083 characters | Published ([summary article](https://programming.gonevis.com/understanding-maximum-url-length-in-different-browsers-a-comprehensive-guide/)). Unverified. |
| Firefox | Location bar stopped displaying the URL after 65,536 characters (Firefox 1.5 on Windows) | Published, old ([Stack Overflow](https://stackoverflow.com/questions/1496080/limitation-of-url)). Unverified for current versions. |
| Chrome | No fixed public limit found. Sources suggest keeping URLs under about 2,000 characters for compatibility ([GeeksforGeeks](https://www.geeksforgeeks.org/computer-networks/maximum-length-of-a-url-in-different-browsers/)). A figure of about 2 MB is often quoted from memory and was not confirmed here. | Unverified |
| Safari | A figure of about 80,000 characters is often quoted from memory and was not confirmed here. | Unverified |
| General rule | Keep URLs under about 2,000 characters to work with virtually any browser, server and search engine ([Stack Overflow](https://stackoverflow.com/questions/417142/what-is-the-maximum-length-of-a-url-in-different-browsers?lq=1&noredirect=1)). | Published, conservative rule of thumb. Unverified. |

Other unmeasured limits: how much of a long link survives a learning management system, a chat tool, an email client or a Markdown renderer. These can truncate or wrap links well below browser ceilings. The limit above does not account for them.

## Asset references and the image-mode flag

`FragmentPayload` has two optional fields for the opt-in archived image mode (see `docs/runtime-fidelity.md`). The scheme version stays `1`: the fields are additive, and a fragment without them decodes as before (absent means no references and mode off).

- `assetReferences`: `{ name, url }` entries, `url` as written in the capture. At most 20 entries. An entry with a name or url longer than 100 code points is dropped, not cut, because a cut URL names a different file.
- `archivedImageMode`: written only when true (about 24 to 30 characters of encoded length).

Added length, measured with an invented 20-line turtle lesson and invented 80-character asset URLs (one run, `FRAGMENT_LENGTH_LIMIT` is 8000):

| Assets | Names only | With references | With references and mode flag |
| --- | --- | --- | --- |
| 3 | 291 | 396 (+105) | 420 |
| 20 | 347 | 749 (+402) | 779 |

Real asset URLs may be longer and less repetitive than these. These figures describe the invented example only. The limit is checked on the full payload, so a lesson whose references push the fragment over `FRAGMENT_LENGTH_LIMIT` is offered without references and with the mode off.

## Test

`tests/core/fragment.measure.test.ts` re-encodes these lessons, checks they round-trip, prints the lengths, and asserts that `FRAGMENT_LENGTH_LIMIT` is not larger than the value written on the `FRAGMENT_LENGTH_LIMIT = <n>` line above.
