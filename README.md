# Afterclass

<!-- live-url -->Live site: https://sihyeonjeon.github.io/afterclass/<!-- /live-url -->

Source and issues: https://github.com/SihyeonJeon/afterclass (MIT).

Trinket (trinket.io) shut down on 31 August 2026. Lesson pages, course sites and open textbooks still
contain `<iframe>` embeds like `https://trinket.io/embed/python/007ce36640`, and those are dead. **Afterclass is a
static web page for teachers and authors of lesson pages.** One press on the first screen ("Bring back a real
worksheet") shows 14 dead embeds of a public worksheet coming back, with the first lesson running, and says how each came
back in two stages: a capture was found, and the lesson ran again. For your own embeds, paste a dead embed address, a bare
Trinket ID, or a whole page of HTML or Markdown. For each embed the page says whether the Internet Archive's Wayback
Machine kept a capture. For a capture it reads the lesson, runs it in your browser (Python and web page lessons) and
gives you a replacement to paste where the iframe was. The lesson is stored in the link itself: no account, and no server holds it.

For each embed the page reports what it found for that embed: recoverable, not captured, or lookup unavailable.

## Try it (one press)

1. Open the live site above and press **Bring back a real worksheet**. The page takes the 14 embed addresses of a public
   Raspberry Pi Foundation Sense HAT worksheet (CC BY-SA 4.0), fetches each capture through its fetch proxy one at a
   time, and shows the dead frames coming back: no signal, then back. Without scrolling you see a count and a bar for the
   frames coming back, a line of four steps for the lesson in view (`Found: capture of 24 May 2017 on the Internet
   Archive -> Read: 1 file -> Running: Trinket's Skulpt fork 0.11.1.34 + Sense HAT emulator -> Replacement: 391
   characters`), and the first lesson running with its LED matrix lit and the joystick below it. **Full card** opens
   the whole card (the capture found, then the engine and why, the emulator and the replacement size). At the end the
   page shows the replacement block and the worksheet with its dead iframes replaced. Press a frame to open another
   lesson. **Tilt the board** opens the orientation lesson, runs it and moves Yaw to 90 and then 200, so a lit pixel
   moves round the edge (emulated values). **Run on both engines** runs lesson `89715091e4` on stock Skulpt 1.2.0 and
   on Trinket's fork side by side. One line under each engine's status gives the outcome: `Error: TypeError: a float is
   required (main.py, line 7)` on stock and `Printed: 24` on the fork, the engine the page chose. Both panes fit in a
   1440x810 window and stack at 390 px. The worksheet's text isn't in this repository. Only the 14 addresses and the
   attribution are (`core/src/worksheet-sample.ts`).
2. If the proxy or the archive doesn't answer for the first lesson, the page says so, runs the bundled demonstration
   (a lesson written for this project, labelled as such) and offers **Try the real worksheet again**. **Watch the
   bundled demonstration** runs it on request, with no network.
3. For your own embeds choose **Paste your own embeds**, paste `https://trinket.io/embed/python/003d561957` and choose
   **Look for these embeds**. Each embed gets its own status. Choose **Recover this lesson**: the page shows the lesson
   with its capture date and Wayback link, and you choose **Run**. To see all three statuses at once, choose
   **Fill in real example addresses**.
4. Copy the replacement link or iframe snippet and open it in a new tab: the lesson runs from the link alone.

(If the live address above says the site isn't published yet, run `npm install && npm run dev` and open the address it
prints.) Whether the archive still answers for an ID is outside this page's control. If a fetch fails, the lesson panel
says why and shows the manual step (open the capture, copy its source, paste it).

## What was measured

Two kinds of figure appear here and they are kept apart. **Reproduced here** means a script in this repository gives
the figure from the repository's own files or from the live services, and the script is named. **Outside
observation** means someone ran the build on real lessons that aren't stored in this repository, so no script here
can repeat it. Each outside observation names its scope. None of them is a rate for all lessons.

### Reproduced here

- **The shipped index** (`app/public/index/`, built from the Wayback CDX API, captures before 2026-08-31;
  `npm run build:index`, totals in `app/public/index/manifest.json`):

| Type | Embed IDs with a capture | What the page does with it |
| --- | --- | --- |
| python | 7,601 | runs on the Python runner (Skulpt) |
| python3 | 4,457 | runs on the Python runner (Skulpt); fidelity unknown |
| html | 1,103 | runs on the HTML runner (sandboxed frame) |
| glowscript | 1,122 | read and offered as files, not run here |
| blocks | 113 | read and offered as files, not run here |
| pygame | 329 | read and offered as files, not run here |
| music | 220 | read and offered as files, not run here |
| java | 456 | read and offered as files, not run here |
| R | 98 | read and offered as files, not run here |
| **Types the page runs** | **13,161** | python, python3, html |
| **Types it reads and offers as files only** | **2,338** | glowscript, blocks, pygame, music, java, R |
| **Total** | **15,499** | |

  Each listed ID has a capture. Whether that capture still holds a lesson is known only when it is read. Details:
  `docs/index-build.md`. Lessons of type `html` run on a second page, in a sandboxed frame that makes no network
  request unless you allow each one (`docs/html-lessons.md`). Lessons of the six types that are only read are shown
  as files with their source, labelled "can't run here".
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
| print-statement | finished normally | finished normally |
| raw-input | finished normally | finished normally |
| integer-division | finished normally | finished normally |
| hashbang-python2 | finished normally | finished normally |
| hashbang-python3 | finished normally | finished normally |
| version-comment-python2 | finished normally | finished normally |

  `processing-loadimage` fails in this table because the table is measured with archived images off; the Runner
  with them on is checked separately (`npm run verify:runtime`, Runner rows). These rows describe the fixtures. They
  say nothing about how many real lessons run. Fidelity of `python3` lessons in a browser is unknown and is reported
  per lesson (`docs/fidelity.md`).
- **The first screen, one run (`npm run verify:first-run`, 4 December 2026, headless Chromium, the deployed Worker and
  the live archive).** Words visible in the first viewport before any action: 74 at 1440x810 and 54 at 390x844, against
  227 and 106 on the earlier first screen (the same counter on a build of the earlier page, `--legacy --dist`). Actions to a recovered
  lesson running: 1, against 3. Seconds from load to that lesson running: 1.5 at 1440x810 and 1.0 at 390x844, with the
  Worker holding the capture in its cache (an uncached capture adds the archive's 4 to 8 seconds). In the same run all 14
  frames came back, lesson `89715091e4` stopped with a `TypeError` on stock Skulpt and finished printing `24` on the
  fork, Yaw 90 and 200 in the emulator each lit a new pixel of the orientation lesson, and with the proxy refused the
  page showed the bundled demonstration and named it. One run on one machine against live services. The same script
  also measures where the result sits after the press: at 1440x810 the LED matrix (223 by 223 px) is fully inside the
  viewport with the joystick below it, at 390x844 the matrix is inside the viewport and comes ahead of the code, the
  strip of the two stages is in view at both sizes, and lit pixels appeared within 2 seconds of the press. For the two-engine view it reads the outcome line under each engine's status (`Error: TypeError: a float is required (main.py, line 7)` on stock, `Printed: 24` on the fork), checks that both whole panes are inside a 1440x810 window and stacked with those lines on top at 390x844, and checks that the console shows no permissions-policy message.
- **The deployed proxy, one run (`npm run verify:deployed`, 3 December 2026).** The script builds the app with the
  proxy address of `core/src/product.ts`, draws 14 `python` entries from the shipped index with a fixed seed, pastes
  them, presses "Recover all" in headless Chromium and counts. Result: 14 read, 0 failed, 96 seconds. The only
  requests outside the page's own origin were 14 to the Worker, all answered 200 and all of them cache misses on the
  Worker, so each reached the archive. A request for an address outside the archive and one for an archived-image
  address each answered 403. The Worker answered with `Access-Control-Allow-Origin: *`. The script prints counts and
  statuses and keeps no lesson text. It doesn't run the lessons in the Runner. A second run a few minutes later was
  answered from the Worker's one-day cache (14 hits, 27 seconds), so the time depends on the cache and on the
  archive's speed.

- **The published site, one load (`npm run verify:published`, 3 December 2026).** The script opens the address in
  `LIVE_URL` in headless Chromium and checks that the page answers 200, that the note beside the paste box names the
  proxy of `core/src/product.ts` (so the published build has it configured), that the first load makes no request
  outside the site's origin, and that the console shows no error. It pastes nothing and recovers nothing.

### Outside observations

- **One sample of embed IDs.** Of 60 embed IDs sampled from public GitHub files, the archive answered for 41,
  and 9 of those 41 had a usable capture (HTTP 200 with the lesson object). The 41 aren't a random sample.
  Unknown: how many of the 4,536 public GitHub files containing `trinket.io/embed/python` (search of 3 December
  2026) point to distinct embeds, and how many of those are captured.
- **The published page, one outside run.** One load at 1440x810 in headless Chromium: one press brought 14 of 14 frames
  back in 27 seconds with the first lesson running, "Tilt the board" moved the lit pixel at Yaw 90 and 200, and "Run on
  both engines" showed "error" under Skulpt 1.2.0 and "finished" under Trinket's fork. The run showed one console
  message, a permissions-policy violation for focus without a press. The stock engine's runner caused it: after an
  error it focused the flagged line. It now moves focus only after a press in its frame. That run was on the build
  before this change. One run, one machine; no script here repeats it.
- **The published site, one run, headless Chromium, taken by the maintainer.** A document with 14 embeds from a public
  worksheet was pasted into the page at the published address. It showed 14 rows, and "Recover all" ended with "14 read,
  0 failed" 31 seconds after the page loaded (the Worker had these captures cached). One of the lessons was opened and
  ran. The only answers from outside the site's origin were 15 from the Worker, all 200, and the console showed no
  error. Scope: one run, one browser, one worksheet, and one lesson opened; the other 13 weren't run. The worksheet's
  text isn't stored here, so no script here repeats it.
- **One public worksheet, 14 embeds, one run in Chromium.** A Markdown document of 14 embeds from a public worksheet
  (CC BY-SA 4.0) was pasted into the build with the deployed proxy address. "Recover all" read 14 of 14 with 0 failed
  in about 75 seconds. The only responses from outside the page's origin were 14 answers from the Worker, all 200.
  In the Runner 10 of the 14 finished. The other 4 are display or sensor loops that keep running by design, and none
  stopped with an error. On the build before the Sense HAT work the same worksheet gave 9 finished, 2 loops and 3
  stopped on `get_orientation`. At 1280x800 the code, Run and Stop and the LED matrix were in one screen. A request
  to the Worker for an address outside the archive answered 403. This was taken by the maintainer on the build before
  the published address existed, and the Runner part wasn't repeated on this one. The worksheet's text isn't
  stored here. "Finished" means the program ended without an error; it doesn't mean the output matches what Trinket
  showed.
- **Seven real lessons, four builds.** Seven real recovered `python` lessons were run through the built Runner in
  headless Chromium after each of four builds. The count that finished moved 2, 4, 5, 6:

  | Build | Finished of 7 | What changed |
  | --- | --- | --- |
  | first runner (stock Skulpt 1.2.0) | 2 | two turtle lessons |
  | engine choice and Sense HAT emulator | 4 | both Sense HAT lessons |
  | `python` defaults to Trinket's fork | 5 | the turtle lesson that uses colour integers from 0 to 255 |
  | archived images with measured limits | 6 | the Processing sketch: 3 of 3 images loaded from the latest capture, sketch running, background drawn |

  The seventh stops on its own circular import (a sibling module imports `main` and a name is used before it is
  defined). With archived image mode on, its 21 images got no image capture from the archive on any attempt. This is
  one convenience sample of seven lessons of type `python` (`docs/runtime-fidelity.md`).
- **55 captures drawn at random from the index, measured twice.** A seeded random sample (40 of type `python`, 15 of
  `python3`), fetched one at a time from the archive and run through the built Runner for 15 seconds with archived
  images off, on one machine. All 55 held a lesson. Before the fixes named below, of the 40 `python` lessons 19
  finished, 8 were still running at 15 seconds (Processing and turtle sketches and loops), 4 got the class "can't run
  here" (imports such as `os` or `sys`, `numpy`, `sqlite3`), 6 stopped with `SyntaxError: bad input` and 3 with
  `NameError`. Of the 15 `python3` lessons, 5 finished, 4 got "can't run here" (`pandas`, `decimal`, `openpyxl`,
  `seaborn`), 4 stopped with a syntax error, 1 with a `NameError` and 1 with `NotImplementedError` for `base64`. Three
  of the 55 are too long for the 8,000-character link. The causes, traced outside the repository: five of the six
  `python` syntax errors are Python 2 print statements and one `NameError` is `raw_input` (the Runner gave both
  engines the Python 3 flag, and Trinket's page didn't); one lesson stopped because `code` wasn't entity-decoded; one
  lesson printed 1,047,606 characters in 15 seconds. After the fixes (language flags as in Trinket's page,
  entity-decoded `code`, a cap on the output pane), the same 55 gave, for `python`: 25 finished, 9 still running, 4
  "can't run here", no syntax error and 2 `NameError`s. The two `NameError`s are undefined names in the lessons.
  `python3` didn't change: 5 finished, 4 "can't run here", 4 syntax errors, 1 `NameError`, 1 `NotImplementedError`.
  Of the four `python3` syntax errors, three lessons begin with a bare web address on line 1 and one has an unfinished
  assignment, so they are invalid Python as archived. "Finished" means the program ended without an error within 15
  seconds. It doesn't mean its output matches what Trinket showed, and the figure isn't a rate for the index or for
  embeds with no capture.
- **One lesson against CPython.** One recovered lesson ran offline on Skulpt 1.2.0 and its printed output matched
  CPython exactly. That is one lesson, not a guarantee.
- **Ten `html` captures.** An outside look at 10 random `html` captures found a lesson in all 10 (images in 4, an
  external host in 1). It is a look at 10, not a rate, and no figure exists for how many `html` captures show their
  lesson here.

## How to use it

1. Choose "Paste your own embeds", paste your embeds and choose "Look for these embeds". Each embed gets one status: recoverable, not captured, or
   lookup unavailable.
2. For a recoverable embed choose "Recover this lesson". The published site asks its fetch proxy for the capture and
   reads the lesson from it. When the proxy fails for that lesson, the page says so and shows the manual step: open the
   capture on web.archive.org, copy its source (the page shows the keys for your browser) and paste it, or save the
   page and drop the file on the box. It reads page source, a saved `.html`, a Safari `.webarchive`, and rendered text
   that still holds the lesson object. A Chrome or Edge `.mhtml` save leaves the lesson out, and the page says so. If
   you bring the wrong thing (the capture link itself, Trinket's shutdown notice, the archive's "not archived"
   page) it says which one it is and what to do. On a desktop an optional bookmark sends the capture page here in one
   click. The manual step needs nothing else. (Browsers can't fetch archive captures directly, because the archive
   sends no CORS headers. That is why the proxy and the manual step exist; `docs/adapter-contract.md` lists what was
   tried.)
3. A pasted worksheet with several embeds shows a count and "Recover all", which works through the lessons one at a
   time (2 seconds apart, cancellable) and ends with one block: each original embed address with its replacement
   and, for HTML or Markdown input, the pasted document with the dead iframes replaced.
4. The lesson appears with its fidelity class and source (capture date, Wayback link, "archived copy by its original
   author"). Run it, then copy the replacement link or iframe snippet. A lesson whose encoded form is over the
   8,000-character link limit gets no link. The page says why and offers two downloads instead: the lesson's files as
   a zip, and one self-contained HTML page (the runner, both engines and the lesson) that runs from disk or from any
   static host (`docs/fragment-encoding.md`). The output pane keeps the last 100,000 characters of what a program
   prints and says how many were dropped, and Stop works while a program floods it.

"Watch the bundled demonstration" runs a lesson written for this project through the same steps with no network. It
isn't a recovered lesson and is labelled as such.

## What leaves your browser

- No account, no analytics, no tracking, and no server of this project that stores anything.
- For an embed not in the shipped index, one request to `https://archive.org/wayback/available` with the embed
  address and no cookies.
- To read a lesson's capture, a request to the fetch proxy (below) with the capture's address on web.archive.org. The
  proxy fetches it from the archive and answers with the page text. Like any server, the proxy receives your IP
  address. What its code keeps is in `proxy/README.md`: nothing is stored or logged by the code, the address is held
  in memory as the key of a rate limit, and Cloudflare's own logs are outside that code.
- If you switch on archived images in a runner, requests for those images to `https://web.archive.org`.
- On an `html` lesson, requests to an external host only after you allow that host, one by one. With nothing allowed the page
  makes no request (`docs/html-lessons.md`, where the limits of that claim are stated).

## The fetch proxy

<!-- proxy:readme -->
`proxy/` holds the fetch proxy, a Cloudflare Worker. **It is deployed at `https://afterclass-proxy.ops-a0b.workers.dev` and the published site uses it:** the page asks it for the capture of a lesson, and "Recover all" works through a whole worksheet that way. When it fails for a lesson, that lesson falls back to the manual step, which stays available for every lesson. `proxy/README.md` says what the Worker fetches, its limit, what it caches and keeps, and how to deploy your own.
<!-- /proxy:readme -->

What the Worker fetches, what it refuses, its limit of 30 requests a minute per client, its one-day cache and what it
keeps about visitors are written from its source in `proxy/README.md`. In short: it fetches only
`https://web.archive.org/web/<14 digits>id_/https://trinket.io/embed/...` and answers 403 to anything else, including
archived-image addresses. A build takes the proxy address from `VITE_PROXY_URL` (the Pages workflow passes the
repository variable of that name) or from `PROXY_URL` in `core/src/product.ts`, which is what the published build
uses when the variable is empty. The workflow stops when the two disagree, so the documents and the page follow the
same address.

## Run, test, rebuild, deploy

```
npm install
npm run dev            # Vite dev server
npm run build          # typecheck + build to dist/
npm test               # unit and property tests
npm run typecheck
npm run verify:runtime # engine table and Runner checks (headless Chromium)
npm run verify:app     # the built app in a browser
npm run verify:types   # html lessons (requests, opt-ins) and the six files-only types in a browser
npm run verify:worksheet # Recover all through a local proxy with fixture captures
npm run verify:deployed  # Recover all against the deployed proxy and the live archive (14 indexed embeds)
npm run verify:first-run # the first screen: words, actions, seconds, matrix and strip in view, two engines, tilt, fallback (live proxy)
npm run verify:published # opens the published address: loads, names the proxy, no outside request, no console error
npm run test:e2e       # the single Playwright check (needs: npx playwright install chromium)
npm run screens        # regenerate docs/screens/
npm run build:docs     # regenerate this README from docs/README.template.md
npm run build:index    # rebuild the capture index from the CDX API (slow; reads scripts/.cache first)
```

Rebuilding the index sends a `User-Agent` naming the project; set `CONTACT_URL` or `scripts/config.local.json`
(gitignored) so it holds a contact address.

GitHub Pages deploys `dist/` from `main` (`.github/workflows/pages.yml`). The product name and live address are set in
`core/src/product.ts`.

## Built with Kiro

How the repository was made with Kiro (steering, spec, hooks, two custom agents, one MCP server), with the
numbers and what failed: `docs/kiro-usage.md`. The real outputs of the agents and of the MCP session are in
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
