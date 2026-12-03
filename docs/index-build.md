# Building the capture index

`npm run build:index` crawls the Wayback CDX API and writes the capture index to
`app/public/index/`. The index holds locations only. It holds no lesson text and no fixture data.

## What an entry holds

One shard file per 2-hex prefix of the Trinket ID (`00.json` to `ff.json`), each a JSON array
with one tuple per line:

```
["003d561957","python","20250211183314","https://trinket.io/embed/python/003d561957",200]
 ID           type     capture timestamp original URL (exact, with query string)       HTTP status
```

`manifest.json` holds `shardPrefixes`, `entryCount`, `buildDate`, `captureCutoff`, `totalsByType`,
`complete` (true or false) and `missing` (the types or pages the crawl did not get, empty when
complete). The app shows a notice naming `missing` when `complete` is false.

## How the crawl runs

- One query per type segment (`python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`,
  `music`, `java`, `R`), first `showNumPages=true` for the page count, then pages `0` to `n-1`.
- Query shape: `url=trinket.io/embed/<type>/&matchType=prefix&filter=statuscode:200&filter=mimetype:text/html&to=20260830235959&collapse=urlkey&sort=reverse&fl=original,timestamp,statuscode,mimetype&page=N`.
- One request at a time, through `scripts/ia-client.ts`. The `User-Agent` is
  `afterclass/0.1.0 (open-source recovery of archived Trinket embeds)`, plus
  `; +<contact URL>` when `CONTACT_URL` or `scripts/config.local.json` supplies one. No personal detail.
- HTTP 502, 503, 504 and network failures retry with exponential backoff (5 s doubling to 120 s,
  at most 8 retries), then the page is recorded as missing. 502 was added to the retry list after
  one 502 on `html` page 1 in the first run.
- Every successful response is written to `scripts/.cache/` keyed by the request URL. A re-run
  reads those files and sends no request for them, so an interrupted or partial build resumes.
- The script stops starting requests after `--budget-minutes` (default 25) and writes what it has.

## Which capture is kept per ID (and why)

Eligible rows: HTTP status 200, media type `text/html`, an address of the form
`https://trinket.io/embed/<recognized type>/<10, 12 or 24 hex characters>[?query]`, and a timestamp
**before `20260831000000`** (the Capture_Cutoff). Per ID the eligible row with the greatest
timestamp wins; ties go to the smaller address text.

Reasoning:

- From September 2026 the live site answers HTTP 200 with a shutdown notice of about 22.8 kB that has
  no lesson object. A capture of that page is a 200 `text/html` row like any other, so status and
  media type cannot tell it apart. The cutoff can. It is one day earlier than the first notice, so
  a capture taken on the shutdown day is also left out.
- The cutoff is applied in the query (`to=20260830235959`), not afterwards. `collapse=urlkey` keeps
  one row per URL key, and without `to` that row could be a notice capture that hides an earlier,
  good one.
- Without `sort=reverse`, `collapse=urlkey` keeps the **oldest** capture per URL key. On one ID with
  four captures (2019, 2021, 2023, 2025) the plain query returned 2019 and the reversed query
  returned 2025. On `glowscript` the plain and the reversed crawl returned the same number of rows
  (1,915) over the same two pages, with the same 1,914 distinct URL keys. They differ in the
  timestamps (newer when reversed) and, for a few keys, in the order of the query parameters of the
  address that was captured last.
- An ID whose only captures are at or after the cutoff isn't written. The app then says it is
  not in the index, and the live check applies the same cutoff to what the archive answers.
- A capture in the index can still have no lesson object (a page that was captured broken). The
  extractor reports that per embed when the visitor supplies the page.

## Totals (build of 2026-12-03, rebuilt after 24-character IDs were supported)

The index is complete: every page of every type was fetched. The first run took 772 s and got all
pages but `html` page 1 (HTTP 502). The second run, 24 s, fetched only that page and wrote the index.
The index was then rebuilt from the cached CDX pages when the parser, the shard decoder and the row
rule began to accept 24-character IDs (Requirement 29): 0 requests were sent (`requestsSent` 0 in
`scripts/.cache/last-build.json`), and the cache wasn't changed.

| Type | CDX pages | CDX rows | Entries before | Entries now | Gained |
| --- | --- | --- | --- | --- | --- |
| python | 7 | 14,694 | 4,467 | 7,601 | 3,134 |
| python3 | 3 | 5,171 | 3,009 | 4,457 | 1,448 |
| html | 2 | 1,446 | 737 | 1,103 | 366 |
| glowscript | 2 | 1,915 | 417 | 1,122 | 705 |
| blocks | 1 | 137 | 62 | 113 | 51 |
| pygame | 1 | 410 | 222 | 329 | 107 |
| music | 1 | 273 | 106 | 220 | 114 |
| java | 1 | 489 | 368 | 456 | 88 |
| R | 1 | 101 | 90 | 98 | 8 |
| **Total** | 19 | 24,636 | 9,478 | **15,499** | **6,021** |

What the page does with those entries, from `app/public/index/manifest.json` and `core/src/type-support.ts`:

| Type | Entries | What the page does |
| --- | --- | --- |
| python | 7,601 | runs on the Python runner |
| python3 | 4,457 | runs on the Python runner, fidelity unknown |
| html | 1,103 | runs on the HTML runner (sandboxed frame) |
| glowscript | 1,122 | read and offered as files, not run here |
| blocks | 113 | read and offered as files, not run here |
| pygame | 329 | read and offered as files, not run here |
| music | 220 | read and offered as files, not run here |
| java | 456 | read and offered as files, not run here |
| R | 98 | read and offered as files, not run here |
| **Types the page runs** | **13,161** | python, python3, html |
| **Types it reads and offers as files only** | **2,338** | glowscript, blocks, pygame, music, java, R |

An entry is a capture, not a lesson that runs. For `html` no figure exists for how many show their lesson here.

The index is 15,499 entries in 256 shards, 2,080 kB of text (933 kB before; the 24-character
IDs start with a time-based prefix, so they fall into few shards: the largest, `60.json`, is 142 kB).
A lookup loads only the shards its references need.

Rows are per URL key, so one ID can have several rows (one per query string). The `python` query
also returned some `python3` addresses; entries take their type from the address, not from the query.

Rows not written (24,636 rows seen, 15,499 entries from the rest, many rows being further query
strings of the same ID):

| Reason | Rows |
| --- | --- |
| not an `https://trinket.io/embed/` address (for example `http://`) | 187 |
| no ID in the path (`/embed/python?start=result`) | 44 |
| capture address not valid (a backslash in the query string) | 2 |
| type not recognized (`glowscript-blocks`) | 2 |
| ID is not 10, 12 or 24 hex characters | 0 |

Before the change, 10,968 rows with a 24-character ID were skipped. They were 6,021 distinct IDs, and
all 6,021 are now entries (the gain equals that count per type), mostly from `sharePage=true` addresses.
A lookup of one of these IDs works the same way as for a short ID. Whether such a page still holds a
lesson object isn't known until a capture is read.

The entry count says how many IDs have a capture in the archive. It doesn't say how many of them
still hold a lesson object, and it doesn't say how many are among the 4,536 files found on GitHub.
Those figures are unknown.
