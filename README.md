# Afterclass

<!-- live-url -->Live site: not published yet (set `LIVE_URL` in `core/src/product.ts`).<!-- /live-url -->

Trinket (trinket.io) shut down on 31 August 2026. Lesson pages, course sites and open textbooks still
contain `<iframe>` embeds like `https://trinket.io/embed/python/007ce36640`, and those are dead. This
project is a static web page for **teachers and authors of lesson pages**: paste a dead embed address, a bare
Trinket ID, or a whole page of HTML or Markdown. For each embed the page says whether the Internet Archive's
Wayback Machine kept a capture, and for a capture it reads the lesson, runs it in your browser and gives you a
replacement to paste where the iframe was. The lesson is stored in the link itself: no server, no account.

Most dead embeds cannot be recovered. The page says so for each one.

## What was measured

- **Recovery odds (one sample).** Of 60 embed IDs sampled from public GitHub files, the archive answered for 41,
  and 9 of those 41 had a usable capture (HTTP 200 with the lesson object). The 41 aren't a random sample.
  Unknown: how many of the 4,536 public GitHub files containing `trinket.io/embed/python` (search of 3 December
  2026) point to distinct embeds, and how many of those are captured.
- **The shipped index** (`app/public/index/`, built from the Wayback CDX API, captures before 2026-08-31):

| Type | Embed IDs with a capture |
| --- | --- |
| python | 7,601 |
| python3 | 4,457 |
| html | 1,103 |
| glowscript | 1,122 |
| blocks | 113 |
| pygame | 329 |
| music | 220 |
| java | 456 |
| R | 98 |
| **Total** | **15,499** |

  Each listed ID has a capture. Whether that capture still holds a lesson is known only when it is read. Details:
  `docs/index-build.md`.
- **Engines, on fixtures only.** Original lessons written for this project, run in headless Chromium on each
  engine (`npm run verify:runtime`, raw rows in `docs/engine-table.json`):

| Fixture | Skulpt 1.2.0 | Trinket's fork 0.11.1.34 |
| --- | --- | --- |
| turtle-color-form | failed (ValueError) | finished normally |
| addshape-image | failed (TypeError) | finished normally |
| turtle-handlers | finished normally | finished normally |
| processing-sketch | failed (ExternalError) | finished normally |
| emoji-print | finished normally | failed (OutputMismatch) |
| sensehat-basic | failed (ImportError) | failed (ExternalError) |
| turtle-color-variables | failed (ValueError) | finished normally |
| turtle-color-tuple-variable | failed (ValueError) | finished normally |
| processing-loadimage | failed (ExternalError) | failed (IOError) |
| fstring-print | finished normally | failed (SyntaxError) |

  `processing-loadimage` fails in this table because the table is measured with archived images off; the Runner
  with them on is checked separately (`npm run verify:runtime`, Runner rows). These rows describe the fixtures. They say nothing about how many real lessons run. One recovered lesson ran on
  Skulpt 1.2.0 with output identical to CPython; that is one lesson. Fidelity of `python3` lessons in a browser is
  unknown and is reported per lesson (`docs/fidelity.md`).

- **Seven real lessons, four builds.** Seven real recovered `python` lessons (not in this repository) were run through
  the built Runner in headless Chromium after each of four builds. The count that finished moved 2, 4, 5, 6:

  | Build | Finished of 7 | What changed |
  | --- | --- | --- |
  | first runner (stock Skulpt 1.2.0) | 2 | two turtle lessons |
  | engine choice and Sense HAT emulator | 4 | both Sense HAT lessons |
  | `python` defaults to Trinket's fork | 5 | the turtle lesson that uses colour integers from 0 to 255 |
  | archived images with measured limits (ab5882a) | 6 | the Processing sketch: 3 of 3 images loaded from the latest capture, sketch running, background drawn |

  The seventh stops on its own circular import (a sibling module imports `main` and a name is used before it is
  defined). With archived image mode on, its 21 images got no image capture from the archive on any attempt. This is
  one convenience sample of seven lessons of type `python`. It isn't a rate for all lessons
  (`docs/runtime-fidelity.md`).

## How to use it

1. Paste your embeds and choose "Look for these embeds". Each embed gets one status: recoverable, not captured, or
   lookup unavailable.
2. For a recoverable embed choose "Recover this lesson" and bring the capture's text. The page shows the exact keys
   for your browser (view source, select all, copy) and offers an equal route: save the page and drop the file on the
   box, or choose it with the file chooser. It reads page source, a saved `.html`, a Safari `.webarchive`, and
   rendered text that still holds the lesson object. A Chrome or Edge `.mhtml` save leaves the lesson out, and the
   page says so. If you bring the wrong thing (the capture link itself, Trinket's shutdown notice, the archive's
   "not archived" page) it says which one it is and what to do. On a desktop an optional bookmark sends the
   capture page here in one click. The manual path is how the published site works; it needs nothing else.
   (Browsers cannot fetch archive captures directly, because the archive sends no CORS headers. That is why a
   step by hand exists; `docs/adapter-contract.md` lists what was tried.)
3. The lesson appears with its fidelity class and source (capture date, Wayback link, "archived copy by its original
   author"). Run it, then copy the replacement link or iframe snippet.

"Watch a demonstration" runs a lesson written for this project through the same steps with no network. It isn't a
recovered lesson and is labelled as such.

## What leaves your browser

- Nothing is sent to a server of this project; there is none. No accounts, no analytics, no tracking.
- For an embed not in the shipped index, one request to `https://archive.org/wayback/available` with the embed
  address and no cookies. This is the only third-party request the main page makes.
- If you switch on archived images in the runner, requests for those images to `https://web.archive.org`.

## Run, test, rebuild, deploy

```
npm install
npm run dev            # Vite dev server
npm run build          # typecheck + build to dist/
npm test               # unit and property tests
npm run typecheck
npm run verify:runtime # engine table and Runner checks (headless Chromium)
npm run verify:app     # the built app in a browser
npm run test:e2e       # the single Playwright check (needs: npx playwright install chromium)
npm run screens        # regenerate docs/screens/
npm run build:docs     # regenerate this README from docs/README.template.md
npm run build:index    # rebuild the capture index from the CDX API (slow; reads scripts/.cache first)
```

Rebuilding the index sends a `User-Agent` naming the project; set `CONTACT_URL` or `scripts/config.local.json`
(gitignored) so it holds a contact address. `proxy/` holds an optional fetch proxy that would fetch captures for the visitor. **It isn't
deployed and the published site doesn't use it.** `proxy/README.md` describes how to run it locally and how
someone could deploy it; a build only talks to a proxy when `VITE_PROXY_URL` is set, and the Pages workflow does
not set it. GitHub Pages deploys `dist/` from `main` (`.github/workflows/pages.yml`).
The product name and live address are set in `core/src/product.ts`.

## Built with Kiro

How the repository was made with Kiro (steering, spec, hooks, two custom agents, one MCP server), with the
numbers and what did not work: `docs/kiro-usage.md`. The real outputs of the agents and of the MCP session are in
`docs/kiro/`. The text for the Devpost form is `docs/submission.md`.

## Licence and third-party notices

MIT (`LICENSE`). Third-party code and fonts, with licences, are in `THIRD_PARTY_NOTICES.md`: Skulpt 1.2.0,
Trinket's Skulpt fork 0.11.1.34, processing.sk, Processing.js (Trinket fork), the typefaces Fraunces and Atkinson
Hyperlegible (SIL Open Font License 1.1) and fflate.

## Rights and thanks

Recovered lessons belong to their authors. The Internet Archive's terms of use govern use of its captures. The
person recovering a lesson is responsible for having the right to reuse it. No lesson text is stored in this
repository: the index holds locations only, and fixtures are written for this project.

Thank you to the Internet Archive and its Wayback Machine, which kept these pages.
