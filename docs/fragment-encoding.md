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

`assetNames` lists the names of assets (images etc.) that Trinket hosted. Only names are stored, never URLs or content, so the runner page can show the "not recovered" note. Caps: at most `MAX_ASSET_NAMES` = 20 names, each at most `MAX_ASSET_NAME_LENGTH` = 100 code points. Longer names are truncated. Names beyond the 40th are dropped and counted in `assetsOmitted`, so the runner still states the true number of assets. The decoder applies the same caps. Both fields are optional and omitted when empty, so a fragment without them decodes as before. Measured cost: 3 typical names (`logo.png`, `background.jpg`, `sprite.gif`) add 49 fragment characters; 20 names of 100 characters add 1,264 (measured when the cap was 20) (worst case, mostly incompressible). Both fit the 8000 limit with the small lesson measured above.

## Measured fragment lengths

Measured by running the encoder in Node 24 on lessons written inside the test. These are lengths of the encoded string, which is a measurement. Each lesson includes provenance fields.

| Lesson | JSON chars | Fragment chars |
| --- | ---: | ---: |
| Small single file (`main.py`) | 333 | 331 |
| Five small turtle files | 1,284 | 473 |
| 20 near-duplicate large files | 146,600 | 1,692 |
| 10 files of pseudo-random code, 60 lines each | 30,098 | 16,033 |

- Provenance (timestamp, original URL, last-updated) adds about 108 fragment characters to the small lesson.
- Repetitive code compresses very well (the 146,600 character lesson fits in 1,692). Code with little repetition compresses to about half its size, so the poorly compressible case exceeds the limit. Real lessons are expected to sit between these cases. This is a gap: no real lesson was measured, because no real lesson code may be in the repo.

## Chosen limit

```
FRAGMENT_LENGTH_LIMIT = 8000
```

Reasoning:

- 8000 characters holds about 14,000 characters of poorly compressible code, and far more of ordinary code. That covers the small and multi-file cases measured above.
- The fragment is never sent to a server, so web-server request-line limits don't apply to it. The limits that matter are the browser, and any tool the teacher pastes the link into.
- 8000 is well below every modern browser figure listed below, so a link at the limit keeps a large margin.
- 8000 is above the roughly 2,000 to 2,083 character figure that older Internet Explorer and legacy Edge are said to accept. That figure is the usual rule of thumb for "works everywhere", but a limit of 2,000 would reject many ordinary multi-file lessons. Those browsers aren't supported, so the limit is deliberately not set to it.
- Over the limit, the app reports both numbers and doesn't offer the link as working. Under it, the app still shows both numbers.

## A lesson over the limit

Over the limit the app offers no link. The panel gives both numbers, says why (the link holds the whole lesson,
and a link this long may be cut when pasted into mail, chat or a course page, which is unmeasured), and offers two
downloads built in the visitor's browser:

- a zip with each lesson file under a safe name (the last path segment, no control characters, no duplicates, never
  `README.txt`) and a `README.txt` with the Runner's provenance statement and the Wayback address;
- one HTML page made from `standalone/template.html`, which `npm run build` writes (`scripts/build-standalone.ts`):
  the Runner script, its stylesheet, the stock engine in inline scripts, the fork engine and Processing in
  non-executing data blocks that the page runs when a lesson needs them, and the lesson's own fragment in one more
  data block. The page's policy allows scripts and styles by hash only, with `connect-src 'none'`.

A lesson of type `html` is encoded the same way, and its link points to `html-runner.html` instead of `runner.html`. Its
one-page download needs no template: the page holds the lesson's first page, assembled, in a sandboxed `srcdoc`
frame under a policy that allows no request (`docs/html-lessons.md`). Links between pages and links out aren't
followed in that file. A browser check opens an `html` lesson over the limit and the saved page from disk.

The host message that loads a lesson into the Runner on this site accepts up to 1 MiB (it was 64 KiB, which was
too small for a lesson of 184,851 encoded characters from the random sample in `docs/runtime-fidelity.md`). The inflated size stays capped at
4 MiB. The browser check opens a lesson over the limit, saves both downloads, reads the zip, opens the page from
disk with the network blocked and runs it.

## Browser address-bar ceilings

**None of these was measured.** The author of this task had no way to paste a long URL into real Chrome, Firefox, Safari or Edge address bars, so no ceiling here is a measurement. All figures are published or remembered and unverified. Re-measure in each real browser before relying on them, and update this section when that is done.

| Browser | Figure | Status |
| --- | --- | --- |
| Internet Explorer | 2,083 characters | Published (Microsoft figure, cited in [Stack Overflow](https://stackoverflow.com/questions/6573022/what-is-the-maximum-length-of-url-in-browser)). Unverified. |
| Legacy Edge | 2,083 characters | Published ([summary article](https://programming.gonevis.com/understanding-maximum-url-length-in-different-browsers-a-comprehensive-guide/)). Unverified. |
| Firefox | Location bar stopped displaying the URL after 65,536 characters (Firefox 1.5 on Windows) | Published, old ([Stack Overflow](https://stackoverflow.com/questions/1496080/limitation-of-url)). Unverified for current versions. |
| Chrome | No fixed public limit found. Sources suggest keeping URLs under about 2,000 characters for compatibility ([GeeksforGeeks](https://www.geeksforgeeks.org/computer-networks/maximum-length-of-a-url-in-different-browsers/)). A figure of about 2 MB is quoted from memory and wasn't confirmed here. | Unverified |
| Safari | A figure of about 80,000 characters is quoted from memory and wasn't confirmed here. | Unverified |
| General rule | Keep URLs under about 2,000 characters to work with virtually any browser, server and search engine ([Stack Overflow](https://stackoverflow.com/questions/417142/what-is-the-maximum-length-of-a-url-in-different-browsers?lq=1&noredirect=1)). | Published, conservative rule of thumb. Unverified. |

Other unmeasured limits: how much of a long link survives a learning management system, a chat tool, an email client or a Markdown renderer. These can truncate or wrap links well below browser ceilings. The limit above doesn't account for them.

## Asset references and the image-mode flag

`FragmentPayload` has two optional fields for the opt-in archived image mode (see `docs/runtime-fidelity.md`). The scheme version stays `1`: the fields are additive, and a fragment without them decodes as before (absent means no references and mode off).

- `assetReferences`: `{ name, url }` entries, `url` as written in the capture. At most `MAX_ASSET_REFERENCES` = 40 entries. An entry with a name longer than 100 code points or an address longer than `MAX_ASSET_REFERENCE_URL_LENGTH` = 300 code points is dropped, not cut, because a cut URL names a different file. (Build f087503 dropped every address over 100 code points, and every real address is 133, so no real lesson ever got an image request. Fixed in the build that wrote this paragraph.)
- Compact form: an address `https://trinket.io/proxy/https://trinket-user-assets.trinket.io/<hex>-<hex>.<ext>` (hex runs of 8 to 64 lowercase characters, extension of 1 to 5 lowercase letters or digits) is written on the wire as `{ name, k: "<hex>-<hex>", e: "<ext>" }` and expanded on decoding. Any other address is written as `{ name, url }`. The decoder re-checks an expanded address against the shape and rejects the fragment otherwise.
- `archivedImageMode`: written only when true (about 24 to 30 characters of encoded length).

Added length, measured with an invented 20-line turtle lesson and invented 80-character asset URLs (one run, `FRAGMENT_LENGTH_LIMIT` is 8000):

| Assets | Names only | With references | With references and mode flag |
| --- | --- | --- | --- |
| 3 | 291 | 396 (+105) | 420 |
| 20 | 347 | 749 (+402) | 779 |

Real-length measurement (task 36.2, `tests/core/fragment.property.test.ts`): 21 references of 133 characters each (two 32-character hex runs, generated, so incompressible like real identifiers), 21 names, and 3,000 characters of lesson code, with the mode on, encode to 2,347 characters (965 without the references). With two 40-character runs (149-character addresses) the figure is 2,617. The same references written in full (a suffix keeps them out of the compact form) measure 2,400 and 2,679, so the compact form saves about 2 %: hex doesn't compress, the saving is the shared prefix only. Both fit in 8,000. The report that prompted this fix gave the shape as 40 + 40 hex characters and the length as 133; those disagree (40 + 40 gives 149, 32 + 32 gives 133), so the compact form accepts 8 to 64. These figures describe generated identifiers, not real ones.

Earlier figures above describe the invented example only. The limit is checked on the full payload, so a lesson whose references push the fragment over `FRAGMENT_LENGTH_LIMIT` is offered without references and with the mode off.

## Test

`tests/core/fragment.measure.test.ts` re-encodes these lessons, checks they round-trip, prints the lengths, and asserts that `FRAGMENT_LENGTH_LIMIT` isn't larger than the value written on the `FRAGMENT_LENGTH_LIMIT = <n>` line above.
