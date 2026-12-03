# How Kiro was used to build Afterclass

This is written for the hackathon judges. It says what was done with Kiro, what the repository shows about it,
and what didn't work. Each number names the file it comes from. Where a fact comes only from the record of the
sessions I was given, and not from a file in this repository, the text says so.

## The short version

- The whole repository was written by Kiro's agent through the Kiro CLI: steering, spec, code, tests, hooks and
  docs. The session record says fifteen sessions including this one (two of them resumed after an outside
  interruption), each started from a written brief, with nothing hand edited. Kiro didn't commit. Commits were made after each session's results were re-run (`npm test`, typecheck,
  build). Git has 11 commits for that day (`git log`, 12:22 to 16:33 JST). Sessions and commits don't match one to one.
- Steering first (`product.md`, `tech.md`, `structure.md`), then the spec in spec mode (requirements, then design with
  correctness properties, then tasks). Later groups of requirements were added to the same spec before each
  implementation.
- After each session the build was checked outside the repository against real Wayback captures that aren't in the
  tree. The next brief gave Kiro the observed result without lesson text. This is where most of the real defects came
  from, and none of them were found by the test suites.
- Hooks, two custom agents and one MCP server exist. The agents and the MCP server were added and run in the last
  session (the one that wrote this file); their real output is in `docs/kiro/`.

## What the repository shows, in numbers

| What | Number | Where |
| --- | --- | --- |
| Spec requirements | 39 | `.kiro/specs/embed-resurrection/requirements.md` (15 in the first commit `69315a4`) |
| Correctness properties in the design | 25 | `design.md` ("Property 1" to "Property 25") |
| Tasks (checkboxes, all ticked) | 190 | `tasks.md` (top-level tasks 1 to 49) |
| Commits that changed the spec | 10 of 11 | `git log -- .kiro/specs` |
| Tests | 604 in 54 files | `npm test`, last run in this session |
| Browser assertions on the built app | 317 | `npm run verify:app` |
| Browser regression checks per engine and for images | 51 | `npm run verify:runtime`, `docs/runtime-fidelity.md` |
| Fidelity fixtures | 10 (20 engine runs) | `docs/runtime-fidelity.md`, `docs/engine-table.json` |
| Hook log lines | 82 | `.kiro/hooks/hook-runs.log` |

## How the conversation with Kiro was structured

1. **Steering.** Three files in `.kiro/steering/`. `product.md` holds the problem, the hard rules ("Never imply a lesson
   is recovered when it isn't", "No other people's lesson code in the repo") and the measured figures with their scope
   (60 sampled, 41 answered, 9 usable). `tech.md` holds the stack, the capture adapter design, extraction safety and the
   Internet Archive politeness rules. `structure.md` holds the folder layout and the dependency direction.
2. **Spec.** `requirements.md` (user stories and numbered acceptance criteria), `design.md` (components, correctness
   properties), `tasks.md` (tasks that point at requirement numbers). The first commit holds all three
   (`69315a4`: 1,199 lines in the spec folder). Runtime fidelity was added to the spec in its own commit (`b50b9ec`,
   requirements 16 to 21) before any of its code (`d2f5b25`, `010adcf`).
3. **Briefs.** Each session started from a written brief. After the first sessions the brief included an observed
   result from the outside check, for example "the first extractor read 0 of 7 real captures".
4. **Verification between sessions.** The tests Kiro wrote were re-run, then the build was tried on real captures
   outside the tree.

### Episodes, with their numbers

- **The extractor read the wrong page shape.** The first extractor passed its tests and read 0 of 7 real captures
  (`docs/pbt-findings.md`: five returned `malformed-json`, two `invalid-shape`). The page shape had been guessed, and
  every generator was built from the same guess. The session record gives 48 passing tests at that point; no file in
  the repository holds that count. The fix is in `d94f54f` (spec: 78 lines changed).
- **Engine choice by measurement.** The same seven real `python` lessons were run through the built Runner after
  each of four builds (`docs/runtime-fidelity.md`, "The same seven lessons, four times"). The count that finished
  moved 2, 4, 5, 6:

  | Build | Finished of 7 | What changed |
  | --- | --- | --- |
  | first runner (stock Skulpt 1.2.0) | 2 | two turtle lessons |
  | engine choice and Sense HAT emulator | 4 | both Sense HAT lessons |
  | `python` defaults to Trinket's fork | 5 | the turtle lesson that uses colour integers from 0 to 255 |
  | archived images with measured limits (build ab5882a) | 6 | the Processing sketch: 3 of 3 images loaded from the latest capture, the sketch ran and drew its background |

  The seventh stops on its own circular import (a sibling module imports `main` and a name is used before it is
  defined). With archived image mode on, its 21 images got no image capture from the archive on any attempt. It is one
  convenience sample of seven lessons of type `python`, not a rate. The checks of the middle builds aren't recorded in
  files, because lesson text must not be kept here; the counts come from the briefs and the session record.
- **A random sample from the index (build a41aa12).** After the seven-lesson history, 55 captures were drawn at random
  from the shipped index (40 `python`, 15 `python3`), fetched one at a time and run for 15 seconds with archived images
  off, outside the repository. All 55 held a lesson. `python`: 19 finished, 8 were still running, 4 were classed
  "cannot run here", 6 stopped with a syntax error and 3 with a `NameError`. `python3`: 5 finished, 4 "cannot run
  here", 4 syntax errors, 1 `NameError`, 1 `NotImplementedError`. Causes found: Python 2 print statements and
  `raw_input` (the Runner chose the language flags differently from Trinket's `wrapper.js`), `code` not entity-decoded
  (a wrong statement in the brief, see `docs/pbt-findings.md`), an unbounded output pane (1,047,606 characters in 15
  seconds), and three lessons too long for a link. The fixes were written in one session from a brief that gave the
  causes, so the session record, not a file, holds the order of the work.
- **The same 55 captures on build fa036f3.** Run again outside the repository with the same method. `python`: 25
  finished (19 before), 9 still running (8), 4 "cannot run here" (4), 0 syntax errors (6), 2 `NameError`s (3).
  `python3` didn't change on any row (5 finished, 4 "cannot run here", 4 syntax errors, 1 `NameError`, 1
  `NotImplementedError`). Seven lessons changed: six now finish and one now starts and was still running at 15
  seconds. The two remaining `python` `NameError`s are undefined names in the lessons. Of the four `python3` syntax
  errors, three lessons begin with a bare web address on line 1 and one has an unfinished assignment. The original
  seven lessons are unchanged. One random sample, measured twice, on one machine. "Finished" means the program ended
  without an error within 15 seconds, not that its output matches Trinket's (`docs/runtime-fidelity.md`).
- **HTML lessons (spec first, no spec-task sub-agent).** Requirements 48 to 51, the design and tasks 61 to 67 were
  written before the code, and the code was written in the session itself. Two things in the spec changed after the
  browser check ran. A frame made from `srcdoc`, `data:` or `blob:` inherits the policy of the page that holds it, so
  the lesson frame had to be a real page (measured before the spec was written, and kept as requirement 49.4). The
  draft of requirement 49.6 said that a script setting its own frame's address could not be stopped. The first run of
  `npm run verify:types` found that the request wasn't made, because the page that holds the frame sets
  `frame-src 'self'`. A control (the same frame held by a page with no `frame-src`) made the request. The
  requirement, the design and `docs/html-lessons.md` were changed to say so. This is measured in one browser.
- **The 100-character asset limit.** The codec dropped every asset address longer than 100 characters, and every real
  address is 133 characters, so no image was ever requested (`docs/fragment-encoding.md`, build f087503 note).
- **24-character IDs.** The index build showed 6,021 distinct 24-character IDs that the parser could not read. After
  the fix the index went from 9,478 to 15,499 entries (`docs/index-build.md`, "Totals").
- **Archived images (an earlier session).** An outside check of build c5f3112 found that the archive's nearest capture of an
  asset can be an HTTP 500 page, so the first rule ("nearest to the lesson") was wrong. The runner now tries the latest
  capture, then the lesson's date, then the shutdown date, and it loads every asset in the list
  (`docs/runtime-fidelity.md`, "Which archived copy of an image is used").

- **Archived image limits (this session).** An outside check of build 0add28f, with a real Processing lesson of three
  assets, saw the request for each image end in `net::ERR_ABORTED` after the archive had redirected to a good capture.
  The first build gave up on any attempt after 8 s. A probe page written for this (`tests/e2e/archive-timing.ts`)
  loaded 27 public images through the archive at 1, 3 and 6 at a time: 2.5 to 16.9 s each, with no clear rise from 1 to
  6. Abandoning at 8 s reproduced the abort. The page can't see whether data is arriving (Resource Timing reports 0 and
  `fetch` is refused), so the limits became fixed: 30 s per attempt, 45 s per asset. After the first 3 assets fail on
  every attempt, the Runner now asks before trying the rest. The numbers are in `docs/runtime-fidelity.md`,
  "Measured archive times". The probe's own first run used invented file names, so most of its requests went to
  captures that don't exist; the second run used images found with the availability API.
- **A wording pass with a test (this session).** The rules for the text a judge reads (contractions, no negated contrasts,
  caps on qualifiers) are enforced by `tests/app/wording.test.ts` over the documents and the interface strings. Making
  it pass changed the interface strings and the documents that broke a rule, and the test expectations that quoted
  them. No fact or number changed.

### Where Kiro corrected the brief

- It refused the claim that a circular import "also fails in standard Python". It tried three shapes in CPython 3.12
  and recorded that it doesn't fail in every shape (`docs/runtime-fidelity.md`, "Circular import through main";
  requirement 23.4).
- The brief for the language rules said Trinket's default for type `python` was Python 2. Kiro read Trinket's
  `wrapper.js` (trinket-oss revision `1426558f263eafb2a796a00c084d28c0a59f7fd4`, lines 344 to 425) and found the
  default is the Python 3 settings with the print function off. `core/src/language-rules.ts` copies the file's values
  (`docs/runtime-fidelity.md`, "Language rules for type `python`"; requirement 44.1). This is the third place where
  the brief was wrong and the source settled it. The other two are the circular import above and the entity-escaping
  of `code` in "What didn't work".
- It tightened the lesson-object scan beyond what was asked: only an occurrence of `trinketObject` followed by `=`
  counts (`core/src/extract.ts`).
- It reported its own guess about the capture keys before it was caught (`docs/pbt-findings.md`: the guessed keys "had
  been flagged as guesses").

## A proxy address, the Sense HAT, the board and the worksheet (the latest session)

The brief came with an outside check of commit fa036f3 (a real worksheet of 14 distinct embeds, all in the index, all
brought through a local proxy; 9 finished, 2 are endless display loops, 3 stopped on a missing `get_orientation`;
3.7 to 8.4 s per embed). Those figures come from that check, not from a script in this repository, and the live
archive part wasn't repeated here. The work followed the spec: requirements 52 to 57, design sections, properties
30 to 32 and tasks 68 to 73 were written before the code of each part, and each task was ticked when its tests passed.

What the spec and its tests caught:

- `tests/app/proxy-docs.test.ts` scans the documents for a statement about the proxy outside the marked blocks. It found
  one that was already there, in the limits list of `docs/submission.md`, which would have gone stale the day an address is set. The sentence now exists only inside a block that
  `npm run build:docs` writes from `core/src/proxy-config.ts`.
- `tests/core/sense-hat-api.test.ts` reads every public name of the fork's `SenseHat` and `SenseStick` out of
  `skulpt-stdlib.js` and fails when the emulator's table lacks one. The same read showed that `motion` can't work in the
  fork either, because `MotionSensor` is never defined there.
- `tests/core/rewrite.property.test.ts` holds Properties 30 and 31 (a rewrite touches only the replaced ranges, and is
  idempotent). Two deliberate breaks of `rewriteDocument` made 5 and 3 of its tests fail, so the properties do bite.
- The proxy tests (`tests/proxy/reach.test.ts`) turned "only the pages and images this app asks for" into 17 cases and
  found one gap: with `ALLOW_ORIGIN` set, another site's browser could still make the proxy fetch. A request whose
  `Origin` differs now gets 403 before anything is fetched. `local.ts` also dropped every request header, so the
  check wouldn't have worked on the local server; a test over real HTTP covers that.

What the tests missed, and the browser found (`npm run verify:board`, `npm run verify:worksheet`):

- The Sense HAT fixtures passed under `runProgram` with its default settings. In the Runner the joystick lesson printed
  tuples, because the language rules for type `python` make `print(a, b)` a tuple (the third correction below). The
  fixtures now print one string each, and the test passes the same rules the Runner passes.
- A pasted sentence that ends right after an address with a query ("...?toggleCode=true.") lost its full stop in the
  rewritten document, because the reference pattern takes it as part of the query. The property test's filler text had no
  full stops. `findEmbedAddresses` now trims trailing `.,;:!`, and an example test covers it.
- The orientation fields wrapped badly in the first screenshot (the third field fell under the others). Only looking
  at `docs/screens/sense-hat-1280x800.png` showed it.
- First pause of 1.5 s between requests was chosen by feel. At 1.5 s a worksheet of cached answers could make 40 requests
  a minute against the proxy's limit of 30, so the pause is 2 s and a test compares it with `PROXY_RATE_LIMIT`.

Where Kiro corrected the brief, or the brief and the source disagreed:

- The brief said the proxy should fetch only "the embed pages and archived images this app asks for". The app never asks
  the proxy for an image: the Runner loads archived images with `<img>` after the visitor opts in. The proxy fetches
  embed captures only and refuses an image address (tests/proxy/reach.test.ts, requirement 53.1).
- The brief said the matrix sits below the code and the output at 1280x800 on fa036f3. The repository's head is 8399537, one
  commit later. A one-off measurement of 8399537 in a temporary worktree (a script that wasn't kept) put the matrix
  below the output and mostly below the 800 px line, so the observation holds. After the change
  `npm run verify:board` puts the matrix, the Processing canvas and the turtle canvas inside the first screen and beside
  the code (41 checks).
- The brief asked for the colour sensor "if present in the fork". It is (`ColourSensor` in `hat.py`), and the fork's
  emulator gets every sensor value from sliders on Trinket's own page, all starting at zero. This emulator's values are
  fixed or follow three orientation fields, and the page labels them as emulated.
- "Empty or unset must build exactly as today": checked as far as it can be. Two builds, one with `VITE_PROXY_URL` unset
  and one with it empty, give the same hash over every file of `dist/`, and the page's `connect-src` has no proxy
  origin. A comparison with the build of an older commit isn't possible byte for byte, because the code changed.
- The one-fact rule for the documents has a gap that the brief didn't mention: a maintainer could set the repository
  variable and forget the constant the documents follow. `scripts/check-proxy-url.ts` fails the workflow when the two
  differ.

Checks of this session (each run after the last edit that could affect it): `npm test` 929 tests in 74 files;
`npm run typecheck`; `npm run build`; `npm run verify:runtime` (32 fixture runs, all of them ran to an end);
`npm run verify:app` 445 assertions; `npm run verify:types` 142 checks; `npm run test:e2e`;
`npm run verify:board` 41 checks; `npm run verify:worksheet` 17 checks; `npm run screens`.

Still unverified: the Worker was never deployed or run on Cloudflare (`proxy/README.md` says so); nothing was run
against the live archive, so the 3.7 to 8.4 s per embed and the 14-embed worksheet are the outside check's numbers; a
real worksheet wasn't rewritten end to end; and a failure at the archive is reported as "The proxy could not be
reached", which is the app's existing wording for any proxy answer other than 200, 403, 404 or 405.

## The most impressive generation

The part I would point to is the link between measurement and code. The engine table (`docs/engine-table.json`) is
written by `npm run verify:runtime` from real browser runs. `tests/core/engine-choice.test.ts` and
`tests/core/fidelity-agreement.test.ts` read that table, so the classifier's predictions (`runs here`, `runs with
notes`, `cannot run here`) and the Runner's engine choice fail the unit tests when the browser measurement disagrees.
Both tests did fail in this session when I changed the Runner and re-measured (the first build wrote an extra line
to the program output, and the `processing-loadimage` row changed). That is a judgement, not a measured claim.

## Hooks

Five checks in `.kiro/hooks/repo-hooks.json` and `.git/hooks/pre-commit`, described in `docs/kiro-hooks.md`. Counts from
`.kiro/hooks/hook-runs.log` (163 lines when this was written; the log grows with every write and shell command):

| Hook | Trigger | Lines | Outcomes |
| --- | --- | --- | --- |
| `guard-trinket-capture` | before a write tool, and after a shell command that wrote a capture | 78 | 76 allowed, 1 blocked (the setup probe), 1 `flagged-after-shell` (this session's probe) |
| `test-core-on-save` | after a save in `core/src` or `tests/core` | 13 | 11 pass, 2 FAIL |
| `typecheck-on-stop` | when the agent stops | 9 | 9 `typecheck: PASS` |
| `after-shell` | after a shell command (new) | 62 | 15 test passes, 3 FAIL, 1 baseline, the rest saw no watched change |
| `guard-staged` | git pre-commit (new) | 1 | 1 refused (the probe file) |

What they did for the process:

- The guard backs the steering rule that no real lesson may enter the repository. Its one block was a deliberate probe
  in the setup session (`should-be-blocked.html`, line 5 of the log), so the log shows the guard works, not that it
  caught an accident.
- The two FAIL lines are a test written and run in the same save: `fixture-marker.test.ts` (1 of 10 tests failed,
  03:48Z) and `engine-choice.test.ts` (5 of 10 failed, 06:08Z). The hook prints the failure to the agent right after
  the save. The log doesn't show what the agent did next.
- The Stop hook gave 7 lines in 15 sessions, so it didn't run at the end of every session.
  `docs/kiro-hooks.md` records that it didn't fire on a turn that used no tool.
- **In the session that wrote this file the hooks had almost nothing to act on.** The log gained one line: the guard
  allowed the one `fs_write` (this file, 08:26Z). That session made its other edits through shell commands and Python
  scripts, which the guard doesn't inspect and which aren't "saves" for `test-core-on-save`, so those two hooks had no
  trigger. The core and test files of that session were checked by running `npm test` by hand.
- **The next session added hooks for that gap** (`docs/kiro-hooks.md`, "Later observations"). `after-shell` runs after
  each shell command, compares the working tree with its last look, flags an unmarked real-looking capture in any
  changed file, and runs the related tests. `guard-staged` is a git pre-commit check that `npm run prepare` installs.
  What the log shows from that session: a baseline line; passes that named the files and tests (for example
  `core/src/handoff.ts` then `tests/core`, 244 passed); three FAIL lines for shell edits that broke tests
  (`app/src/adapters/manual.ts`, then `app/src/main.ts` and the next edit while it still failed), each reported right
  after the command and fixed in the following steps;
  one `flagged-after-shell` line for a probe capture written by a shell command; one `guard-staged` refusal of the same
  file. The first pass line had `tests=no summary` because Vitest wrote colour codes into the pipe, which was fixed
  in the same session. The session also ran `git commit` only inside a temporary repository, and the Stop hook wasn't
  exercised beyond counting its lines.

## Spec-driven work compared with a direct brief

The repository has both. Spec sessions: the first two task groups (`8d3a56d` tasks 1 to 9, `268a4fb` tasks 10 to 14),
the runtime-fidelity work (`b50b9ec`, `d2f5b25`, `010adcf`), requirements 32 to 36 in the session before this one, and requirements 37 to 39 in this one. Direct-brief
sessions: the capture-shape fix (`d94f54f`) and the hooks (`8e59cc0`). I cannot tell the other sessions apart from git.

What I can say from the files:

- **Traceability.** Every task in `tasks.md` names the requirement numbers it implements. A reader can go from
  "36.3 identity" to the acceptance criteria and to the browser check that tests them. A direct-brief commit has the
  brief's wording in its message and nothing else to follow.
- **A spec doesn't fix a wrong assumption.** The extractor was fully specified and still read 0 of 7 real captures,
  because the spec contained the guessed page shape. What fixed it was the outside check, not the spec. After the fix
  the spec had to be corrected too (`d94f54f` changed 67 lines of `design.md` and 29 of `requirements.md`).
- **Direct briefs were faster for one defect.** `d94f54f` is 11 files. The cost was that the spec was then out of date
  until the same commit rewrote it.
- **Spec-first made the later groups safer.** Requirements 16 to 21 existed before the code, and the measurement
  tables were written against them. I wrote requirements 32 to 36, and later 37 to 39, before the code. The browser checks I added
  mirror their numbered criteria, and a requirement that I changed after a failing check (the summary line goes to the
  images section, not to the program's output) was changed in the spec first.

I didn't time the sessions, so this doesn't claim that one approach was quicker overall.

## Steering

The file that made the most difference, in my reading, is the "Fidelity (don't overclaim)" and "Hard rules" part of
`product.md`. It became code in three places:

1. a banned-words test over the interface text (`tests/app/fidelity-ui.test.ts`, `tests/core/fidelity.test.ts`);
2. the per-lesson fidelity class and the rule that `python3` fidelity is reported as unknown;
3. the hook that blocks an unmarked capture, plus the fixture-marker test.

`structure.md` kept `core/` free of DOM and network code, so the parser, the codec and the identity check
have property tests. `tech.md` fixed the extraction rules (never execute or render archived content) and the
Internet Archive politeness rules, which the build script follows (`docs/index-build.md`).

In this session the steering files were updated for the layout (`structure.md`) and for wording (`product.md`, `tech.md`).

## Custom agents and MCP, as far as they got

Added only because each does a job that was otherwise done by hand and each leaves a report. All were run in the
session that wrote this file. Outputs are unedited except for removed terminal colour codes.

| Piece | File | What it does | Real output |
| --- | --- | --- | --- |
| Fidelity auditor | `.kiro/agents/fidelity-auditor.json` | Takes a fixture name, a capture page or a `.py` file. Runs `npm run audit:lesson`, which predicts the class and runs the lesson under both engines in headless Chromium, then compares with `docs/runtime-fidelity.md` and writes a fixed-format verdict. Read-only. | `docs/kiro/fidelity-audit-turtle-color-form.md`, `docs/kiro/fidelity-audit-python3-lesson.md` |
| Release checker | `.kiro/agents/release-checker.json` | Copies the working tree to a temporary folder, runs `npm ci`, typecheck, tests, build, then `npm run check:judge-path` (opens the demonstration at 1280x800 and 390x844). Deletes the copy. | `docs/kiro/release-check.md` (66 s, 7 steps, passed) |
| Playwright MCP server | `.kiro/settings/mcp.json` | `@playwright/mcp@0.0.86`, headless system Chrome, only `http://127.0.0.1:4173` allowed. Used from a Kiro CLI session to open the built page, press "Watch a demonstration" and read the frame. | `docs/kiro/mcp-session.md`, `docs/kiro/mcp-demo-frame-390x844.png` |

What they showed:

- Auditor run 1 (`turtle-color-form`, 28 s): verdict "agrees". Stock engine fails with `ValueError: bad color sequence`,
  the fork finishes, matching the recorded rows. Run 2 (the python3 capture): "agrees" by the rule (class `runs with
  notes`, finished on stock), and it states that python3 fidelity is unknown and that the fork's `SyntaxError` looks like
  the recorded f-string row but that it didn't confirm the match.
- The agents are thin. The checks come from scripts I wrote (`tests/e2e/audit-lesson.ts`, `tests/e2e/judge-path.ts`);
  the agent adds the comparison with the docs and the report format. In run 2 the agent said `dist/` was missing and
  rebuilt it, although it existed (its file search ignores git-ignored files).
- The release checker passed all seven steps on the working tree, including 529 tests in 53 files. It didn't check
  real captures, other browsers or the deployed site, and says so.
- The MCP session read `data-state` of the frame as `lit`, the "No signal" text as hidden, and the frame top 0.23 px
  above the viewport top. That is a real reading of the built page. The MCP `--allowed-origins` option isn't a security
  boundary (its own help says so); the server only ran against localhost here.

Not done: no second MCP server. Nothing else in this repository needed one.

## What didn't work

- The spec task-execution sub-agent refused to start three times in one session (`child is not ready`) (session
  record). Later sessions, including this one, implemented the tasks in the session itself.
- Two sessions were killed from outside while running and were resumed with `--resume` (session record).
- The Stop hook didn't fire on a turn that used no tool (`docs/kiro-hooks.md`).
- In the session before the last, most edits went through the shell, so the save and guard hooks had no trigger. The last session added `after-shell` and a pre-commit check for that (see "Hooks").
- The tests Kiro wrote could not find defects whose cause was a wrong assumption about real data (the page shape, the
  100-character limit, the 24-character IDs). Each was found by running the build against real captures.
- The brief said that single-file `code` is plain text that must not be entity-decoded. That was wrong: `code` is
  entity-escaped in both variants (62 real captures: 58 arrays, 4 single files, two of them with `&#39;` where Python
  needs quotes). I built the requirement, the code, the generators and a property on the brief's statement, so all of
  them agreed with it. A wider sample found it, and `docs/pbt-findings.md` has the account. It is the second wrong
  assumption about real data, and this time the assumption came from the brief.

## Limits of what is claimed

<!-- proxy:usage -->
The fetch proxy is in the repository and was run locally; it isn't deployed, and the submitted build has no proxy address.
<!-- /proxy:usage -->

Nothing here says how many real lessons run. The only measurements on real lessons are the seven in
`docs/runtime-fidelity.md`, and the archived-image rule rests on one lesson with three assets. Everything else is
measured on lessons written for this project.
