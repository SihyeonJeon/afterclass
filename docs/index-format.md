# Capture index format

The index in `app/public/index/` lists where captures are. It holds locations only: no lesson text.

- `manifest.json`: `shardPrefixes`, `entryCount`, `buildDate`, `captureCutoff`, `totalsByType`,
  `complete`, `missing`.
- One shard per two-hex-character prefix of the ID (`00.json` to `ff.json`), a JSON array with one tuple
  per line:

```
["003d561957","python","20250211183314","https://trinket.io/embed/python/003d561957",200]
 ID           type     capture timestamp  exact original address                          HTTP status
```

The manifest's `totalsByType` is what the first screen and the README read for the per-type numbers. Which types run and
which are only read is `core/src/type-support.ts` (`docs/index-build.md`, "Totals").

IDs are 10, 12 or 24 lowercase hex characters (`core/src/ids.ts`). The app loads the manifest and only
the shards a lookup needs. A failed manifest or shard makes only the affected references
`lookup unavailable`.

Built by `npm run build:index` from the Wayback CDX API, one query per type segment
(`python`, `python3`, `html`, `glowscript`, `blocks`, `pygame`, `music`, `java`, `R`) with
`filter=statuscode:200`, `filter=mimetype:text/html`, `to=20260830235959`, `collapse=urlkey`,
`sort=reverse`. Rules, totals and skipped rows: `docs/index-build.md`.

The demonstration has its own one-entry index in `app/public/demo/index/` (a made-up ID). It is separate
from the real index.
