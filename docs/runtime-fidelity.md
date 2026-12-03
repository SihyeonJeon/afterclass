# Runtime fidelity

What the in-browser Python runtime does and doesn't run, measured. Every number here
describes the original fixtures written for this project under `tests/fixtures/runtime/`
(and the lesson-defect fixture), except the outside checks described next (four runs of the same seven lessons, then one run of a random sample of 55 captures).
**Fixture results describe the fixtures only.** They don't show that any real lesson runs
or prints what it printed on Trinket.

## The same seven lessons, four times (not a rate)

| Build | Finished of 7 | What changed |
| --- | --- | --- |
| first runner (stock Skulpt 1.2.0) | 2 | two turtle lessons |
| engine choice and Sense HAT emulator | 4 | both Sense HAT lessons |
| `python` defaults to Trinket's fork | 5 | the turtle lesson that gives colours as integers from 0 to 255 |
| archived images with measured limits (build ab5882a) | 6 | the Processing sketch, with archived image mode on: 3 of 3 images loaded from the latest capture, the sketch ran and drew its background |

The seventh lesson stops on its own circular import: a sibling module imports `main`, and a name is
used before `main` has defined it. With archived image mode on, its 21 images got no image capture
from the archive on any attempt. Every run was headless Chromium on the built Runner, outside this
repository, on the same seven lessons of type `python`. This is one convenience sample of seven
lessons. It isn't a rate for all lessons, and no lesson text from it is in this repository. The
sections below describe the first two runs; the last two are in the table and in the section after them.

### First run

Before this work, one check outside the repository ran seven real recovered `python`
lessons on stock Skulpt 1.2.0 in headless Chromium. Two finished with a turtle canvas.
One drew, then failed with `ValueError: bad color sequence`, and ran to the end on
Trinket's own Skulpt fork. One failed with `TypeError: addshape() takes 1 positional
argument but 2 were given`. One failed with `Processing module: Canvas element not
specified`. Two failed with `ImportError: No module named sense_hat`. That is one check on
seven lessons. It isn't a rate for all lessons and no lesson text from it is in this
repository.

### Second run: the next build (one check, not a rate)

The same seven real lessons were run again through the built Runner (headless Chromium), outside
this repository. Four finished: two turtle lessons and both Sense HAT lessons, on the Runner's own
Sense HAT emulator (two had finished before). Three stopped. The causes below were traced outside
the repository and are written here without lesson text. This is one check on seven lessons.

1. **A turtle lesson with a sibling module stopped with `ValueError: bad color sequence`.** It gave
   `screen.bgcolor(r, g, b)` and `t.color(r, g, b)` three integers from 0 to 255 through variables
   and never called `colormode()`; some calls were in the sibling module, and one passed a tuple
   variable (`c = (r, g, b); t.color(c)`). The Runner's line scan looks for integer literals in the
   call, so it did not see these forms and kept the stock engine. Fix: the default engine for type
   `python` is now the fork, with stock only where a row shows it is needed (next sections). The
   forms are now fixtures (`turtle-color-variables`, `turtle-color-tuple-variable`).
2. **A Processing sketch stopped with `IOError: [Errno 2] No such file or directory` on
   `loadImage("<asset name>.png")`**, also with archived images switched on, and with no request
   to `web.archive.org`. Cause: the Runner set `Sk.imageProxy` (the hook both the `processing`
   module's `loadImage` and the `image` module call to turn a name into an address) to return only
   a string, but with the mode on the Runner holds loaded `Image` objects, so every name became
   `data:,`. Fix: the hook returns the archived address (the `src` of the preloaded image). With
   the mode off the hook still returns an address that fails without a request, and the failed
   run now ends with "This lesson needs N images that Trinket hosted ..." naming the control.
   Fixture: `processing-loadimage`.
3. **A four-file turtle game stopped with `AttributeError: ... has no attribute 'on_click_func'`.**
   A sibling module does `import main` while `main.py` imports that module. Nothing was changed to
   make it run. The note shown for such a lesson is described under "Circular import through main".

### Third and fourth runs: the fork as default, then archived images

Third run, with `python` defaulting to the fork: 5 of 7 finished. The turtle lesson that passes
colours as integers from 0 to 255 finished. Fourth run, build ab5882a, with archived image mode on:
6 of 7 finished. For the Processing sketch, 3 of 3 images loaded from the latest capture (attempt 1
of the rule under "Which archived copy of an image is used"), the sketch ran and its background was
drawn. The circular-import lesson (see above) stopped again, and its 21 images found no image
capture on any attempt. Only the count and the cause of each change are kept here, because lesson
text must not be kept in this repository.

## A second measurement: 55 captures drawn at random from the index (build a41aa12)

This is a separate measurement from the seven lessons above, and the seven-lesson history stays as it is.
It was run outside this repository, on build a41aa12, before the fixes of the change that follows it. No lesson
text from it is in this repository.

**Sample.** A seeded random sample of 55 captures drawn from the index that ships with the site: 40 of type
`python` and 15 of type `python3`. Each capture was fetched one at a time from the archive and run through
the built Runner in headless Chromium for 15 seconds with archived images off. This is a random sample of the index, which lists
captures that exist. It says nothing about the 4,536 files found on GitHub or about embeds with no capture.

**Held a lesson.** All 55 captures held a lesson object and were extracted (55 of 55).

**Run outcomes at 15 seconds**

| Type | Lessons | Finished | Still running | Class "can't run here" | `SyntaxError: bad input` | `NameError` | Other |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| `python` | 40 | 19 | 8 | 4 | 6 | 3 | none |
| `python3` | 15 | 5 | 0 | 4 | 4 | 1 | 1 `NotImplementedError: base64 is not yet implemented in Skulpt` |

- The 8 `python` lessons still running at 15 seconds were Processing and turtle sketches and loops. One had printed
  1,047,606 characters by then.
- "Cannot run here" was predicted from imports. For `python`: `os` or `sys`, `numpy`, `sqlite3`. For `python3`: `pandas`,
  `decimal`, `openpyxl`, `seaborn`.
- 3 of the 55 lessons are too long for the 8,000-character link: 9,981, 24,199 and 184,851 characters encoded.

**Causes traced outside the repository**

- Five of the six `python` syntax errors are Python 2 print statements (`print x % (y % z)`), and one `NameError` is
  `raw_input`. The Runner gave both engines the Python 3 flag. Trinket's own page chose the flags from the first lines of
  the program. See "Language rules for type `python`".
- One lesson stopped with a syntax error because its source held `&#39;` where Python needs a quote
  (`shape(&#39;turtle&#39;)`). The extractor returned `code` as it was written. `code` is entity-escaped in both of its
  variants, so it is now decoded first (`docs/pbt-findings.md`). Which of the counts above this lesson belongs to isn't recorded here.
- The lesson that printed over a million characters showed what an unbounded output pane does. The pane now keeps the last
  100,000 characters and says how many were dropped.
- Three lessons were too long for a link and one of them was too long to open in the page at all, because the host
  message limit was 64 KiB. The page now offers the files as a zip and one self-contained HTML page, and the message
  limit is 1 MiB.
- 26 of the 55 raw capture responses arrived as gzip streams when requested without asking for decompression. The proxy
  now decodes them and has a test for a gzip-encoded upstream body.

## The same 55 captures on build fa036f3 (third measurement)

The 55 captures of the section above were run again, outside this repository, on build fa036f3 (the build with
the fixes listed above), with the same method: each capture through the built Runner for 15 seconds, archived
images off. No lesson text from it is in this repository.

**What this is.** One random sample of 55 captures from the index (40 `python`, 15 `python3`), measured twice, on one
machine. "Finished" means the program ended without an error within 15 seconds. It doesn't mean that the program's
output matches what Trinket showed: no output was compared. It isn't a rate for the index, for the 4,536 GitHub
files or for embeds with no capture.

| Type | Outcome | Build a41aa12 | Build fa036f3 |
| --- | --- | ---: | ---: |
| `python` (40) | finished | 19 | 25 |
| `python` (40) | still running at 15 seconds | 8 | 9 |
| `python` (40) | class "can't run here" | 4 | 4 |
| `python` (40) | stopped: `SyntaxError` | 6 | 0 |
| `python` (40) | stopped: `NameError` | 3 | 2 |
| `python3` (15) | finished | 5 | 5 |
| `python3` (15) | class "can't run here" | 4 | 4 |
| `python3` (15) | stopped: `SyntaxError` | 4 | 4 |
| `python3` (15) | stopped: `NameError` | 1 | 1 |
| `python3` (15) | stopped: `NotImplementedError` (`base64`) | 1 | 1 |

**Seven lessons changed.** The table says six more `python` lessons finish (19 to 25), one more is still running at 15
seconds (8 to 9), six fewer stop with a `SyntaxError` (6 to 0) and one fewer with a `NameError` (3 to 2). The notes of
the measurement name them as the five print-statement lessons, the `raw_input` lesson and the entity-escaped lesson
(one of the six `python` syntax errors), which now finish, and the 50,050-character lesson, which now starts and was
still running at 15 seconds. That is eight names for seven lessons, so one lesson is named twice. Which one isn't
recorded here, and the table is what the counts rest on.

**What remains.** The two `python` `NameError`s are undefined names in the lessons themselves. Of the four `python3`
syntax errors, three lessons begin with a bare web address on line 1 and one has an unfinished assignment, so they
are invalid Python as archived. The `python3` outcomes didn't change on any row. The original seven lessons were
re-run on fa036f3 with archived images off, and their results are unchanged.

## How the engines were measured

`npm run verify:runtime` serves a minimal page (`tests/e2e/harness/`) from a local static
server, opens it in headless Chromium once per fixture and engine, runs the fixture's
`main.py`, and records one result: *finished normally*, *finished with a failure* (with
error type and message), or *did not finish* (15 s limit). Every fixture has the exact text it
must print. A run that ends without an error but prints something else is recorded as a failure
with the error type `OutputMismatch`, so "finished normally" means "finished and printed what the
fixture expects". Both engines get the same
configuration the Runner uses: the language flags of the rules below (the table is measured as the
Runner runs a lesson of type `python`), `Sk.read` over the lesson files,
`Sk.inBrowser = false`, `yieldLimit` 100 ms. The raw rows are in `docs/engine-table.json`.

- **Stock engine**: Skulpt 1.2.0, `app/public/vendor/skulpt/`.
- **Fork engine**: `trinketapp/skulpt-dist` 0.11.1.34 (revision
  `6318612cb356ba254301af9230004f109818e45b`), plus `trinketapp/processing.sk` (revision
  `c4d757e39d6128339a421b4b5d26c4d0323923ae`) and `trinketapp/processing-js` (revision
  `e21ddde47d93b4e7f49846d88112ba80cc545e99`), which processing.sk needs.

## Language rules for type `python`

Until this section's change the Runner gave both engines the Python 3 language flag for every lesson.
Trinket's own page did not. Its `public/js/skulpt/wrapper.js` (github.com/trinketapp/trinket-oss,
revision `1426558f263eafb2a796a00c084d28c0a59f7fd4`, lines 344 to 425) picks the flags from the first
lines of the program, and `core/src/language-rules.ts` copies that rule and the three settings
objects value for value:

1. A first line `# python 2` (or `#python=2`, `# Python: 2`) selects the Python 2 settings. The same
   comment with any other digit selects the default settings.
2. Otherwise a first line `#!...python<digit>` selects the Python 3 settings for 3 and the Python 2
   settings for any other digit.
3. Otherwise the default settings.

The brief for this change said the Python 2 settings were the default for the type. The file says
otherwise: the default settings are Python 3 behaviour with one flag off, `print_function: false`.
In that mode the print statement is accepted, `print(a, b)` shows a tuple (measured: `('a', 'b')`),
`/` between integers gives a fraction (`7 / 2` is `3.5`), `raw_input` exists and a literal such as `0777`
is a syntax error. Only a `#!` or `# python 2` line gives integer division (`7 / 2` is `3`) and
Python 2's `<type 'int'>` reprs. The rule is applied to the main file as it is in the editor when
Run is pressed, and the Runner page names the rules in use. Type `python3` ran on a server on Trinket,
so it keeps the engine's own Python 3 flags.

**Mapping onto the engines.** The two engines ship different preset keys (stock 1.2.0 has `python3`
and `silent_octal_literal`; the fork has `set_repr`, `dunder_next` and `silent_octal`; neither reads
`l_suffix`). The Runner starts from the engine's own `Sk.python3` (or `Sk.python2` for the Python 2
rules), takes Trinket's value for every key the engine already has, writes Trinket's
`silent_octal_literal` into the fork's `silent_octal`, and leaves out `l_suffix`.

**Where stock Skulpt 1.2.0 cannot follow.** Stock has a switch, `python3`, that Trinket's objects
have no counterpart for. Measured in Node and in the harness on this build: with the switch off, the
stock engine rejects an f-string with a `SyntaxError` that names Python 2 as the reason; with it on,
`raw_input` is gone (`NameError`). The engine choice sends lessons with an f-string
to the stock engine, so the Runner turns the switch on for those lessons under the default rules
(they parse, and `raw_input` is missing, which a lesson written with f-strings doesn't call). Under the Python 2 rules
(a `#!` or `# python 2` first line) the switch stays off, so an f-string in such a lesson stops with
the engine's own SyntaxError, which is also what Python 2 does. Everything else measured (print
statement, `raw_input`, integer division, `10L`, `0777`, `xrange`, `except X, e`, `has_key`, trailing-comma
print) ran the same on both engines under the Python 2 rules, with one difference: `unicode()` exists
in stock and raises `NameError` in the fork. The fork has no f-string support under any flags.

**Fixtures that assumed Python 3.** One existing fixture, `processing-sketch`, was written against
the Python 3 print rule: it printed `print('drew', frames, 'frames')`, which under the default rules
prints the tuple `('drew', 3, 'frames')` (fork row: `OutputMismatch`). Trinket's page would have shown the
tuple too. The fixture now prints one formatted string, which reads the same under both rules, so it
still measures the Processing module and not the print rule. The `hashbang-python3` fixture keeps a
two-argument print on purpose, because its first line switches the function on. The other nine fixtures
printed a single string and did not change. `fstring-print` changed only through the switch above:
without the switch the stock engine failed it under the default rules (measured once while the
mapping was being written; the table shows the finished run).

Before and after, every fixture under both engines, with the engine's own Python 3 flags (before) and
under the rules the Runner applies (after):

<!-- rules-comparison:start -->
| Fixture | Engine | Rules applied | Python 3 flags (before) | Language rules (after) |
| --- | --- | --- | --- | --- |
| turtle-color-form | stock | default | finished with a failure: ValueError: bad color sequence | finished with a failure: ValueError: bad color sequence |
| turtle-color-form | fork | default | finished normally | finished normally |
| addshape-image | stock | default | finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given | finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given |
| addshape-image | fork | default | finished normally | finished normally |
| turtle-handlers | stock | default | finished normally | finished normally |
| turtle-handlers | fork | default | finished normally | finished normally |
| processing-sketch | stock | default | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') |
| processing-sketch | fork | default | finished normally | finished normally |
| emoji-print | stock | default | finished normally | finished normally |
| emoji-print | fork | default | finished with a failure: OutputMismatch: printed "party ð time, cafÃ© \\ â\n" instead of the expected text | finished with a failure: OutputMismatch: printed "party ð time, cafÃ© \\ â\n" instead of the expected text |
| sensehat-basic | stock | default | finished with a failure: ImportError: No module named sense_hat | finished with a failure: ImportError: No module named sense_hat |
| sensehat-basic | fork | default | finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name') | finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name') |
| turtle-color-variables | stock | default | finished with a failure: ValueError: bad color sequence | finished with a failure: ValueError: bad color sequence |
| turtle-color-variables | fork | default | finished normally | finished normally |
| turtle-color-tuple-variable | stock | default | finished with a failure: ValueError: bad color sequence | finished with a failure: ValueError: bad color sequence |
| turtle-color-tuple-variable | fork | default | finished normally | finished normally |
| processing-loadimage | stock | default | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') |
| processing-loadimage | fork | default | finished with a failure: IOError: [Errno 2] No such file or directory: 'badge.png' | finished with a failure: IOError: [Errno 2] No such file or directory: 'badge.png' |
| fstring-print | stock | default | finished normally | finished normally |
| fstring-print | fork | default | finished with a failure: SyntaxError: bad input | finished with a failure: SyntaxError: bad input |
| print-statement | stock | default | finished with a failure: SyntaxError: bad input | finished normally |
| print-statement | fork | default | finished with a failure: SyntaxError: bad input | finished normally |
| raw-input | stock | default | finished with a failure: SyntaxError: bad input | finished normally |
| raw-input | fork | default | finished with a failure: SyntaxError: bad input | finished normally |
| integer-division | stock | default | finished with a failure: SyntaxError: bad input | finished normally |
| integer-division | fork | default | finished with a failure: SyntaxError: bad input | finished normally |
| hashbang-python2 | stock | python2 | finished with a failure: SyntaxError: bad input | finished normally |
| hashbang-python2 | fork | python2 | finished with a failure: SyntaxError: bad input | finished normally |
| hashbang-python3 | stock | python3 | finished normally | finished normally |
| hashbang-python3 | fork | python3 | finished normally | finished normally |
| version-comment-python2 | stock | python2 | finished with a failure: SyntaxError: bad input | finished normally |
| version-comment-python2 | fork | python2 | finished with a failure: SyntaxError: bad input | finished normally |

Rows: 32. Rows whose result changed: 10.
<!-- rules-comparison:end -->

## Engine_Table

<!-- engine-table:start -->
| Fixture | Engine | Engine version | Observed result | Run date |
| --- | --- | --- | --- | --- |
| turtle-color-form | stock | Skulpt 1.2.0 | finished with a failure: ValueError: bad color sequence | 2026-12-03 |
| turtle-color-form | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| addshape-image | stock | Skulpt 1.2.0 | finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given | 2026-12-03 |
| addshape-image | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| turtle-handlers | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| turtle-handlers | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| processing-sketch | stock | Skulpt 1.2.0 | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | 2026-12-03 |
| processing-sketch | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| emoji-print | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| emoji-print | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: OutputMismatch: printed "party ð time, cafÃ© \\ â\n" instead of the expected text | 2026-12-03 |
| sensehat-basic | stock | Skulpt 1.2.0 | finished with a failure: ImportError: No module named sense_hat | 2026-12-03 |
| sensehat-basic | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name') | 2026-12-03 |
| turtle-color-variables | stock | Skulpt 1.2.0 | finished with a failure: ValueError: bad color sequence | 2026-12-03 |
| turtle-color-variables | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| turtle-color-tuple-variable | stock | Skulpt 1.2.0 | finished with a failure: ValueError: bad color sequence | 2026-12-03 |
| turtle-color-tuple-variable | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| processing-loadimage | stock | Skulpt 1.2.0 | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | 2026-12-03 |
| processing-loadimage | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: IOError: [Errno 2] No such file or directory: 'badge.png' | 2026-12-03 |
| fstring-print | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| fstring-print | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: SyntaxError: bad input | 2026-12-03 |
| print-statement | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| print-statement | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| raw-input | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| raw-input | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| integer-division | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| integer-division | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| hashbang-python2 | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| hashbang-python2 | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| hashbang-python3 | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| hashbang-python3 | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| version-comment-python2 | stock | Skulpt 1.2.0 | finished normally | 2026-12-03 |
| version-comment-python2 | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |

Fixtures run: 32. Finished normally: 21. Finished with a failure: 11. Did not finish: 0. Not run: 0.

Side measurements that explain rows above (same harness, one setting changed):

- emoji-print / stock, Python 2 language flag (Sk.python2): finished normally
- emoji-print / fork, Python 2 language flag (Sk.python2): finished normally
- sensehat-basic / fork, yieldLimit disabled (null): finished normally
- processing-sketch / stock, no canvas container (Sk.canvas unset): finished with a failure: ExternalError: Error: Processing module: Canvas element not specified
<!-- engine-table:end -->

## Runner rows and predicted fidelity class

Each fixture run once through the built Runner, which picks its own engine and registers the
Sense HAT emulator and the Processing canvas. The predicted class comes from
`classifyLessonFidelity`. `tests/core/fidelity-agreement.test.ts` fails when a prediction and
an observed result disagree.

<!-- runner-table:start -->
| Fixture | Engine the Runner used | Predicted class | Observed result | Run date |
| --- | --- | --- | --- | --- |
| turtle-color-form | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| addshape-image | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| turtle-handlers | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| processing-sketch | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| emoji-print | Skulpt 1.2.0 | runs here | finished normally | 2026-12-03 |
| sensehat-basic | trinketapp/skulpt-dist 0.11.1.34 | runs with notes | finished normally | 2026-12-03 |
| turtle-color-variables | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| turtle-color-tuple-variable | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| processing-loadimage | trinketapp/skulpt-dist 0.11.1.34 | runs with notes | finished normally | 2026-12-03 |
| fstring-print | Skulpt 1.2.0 | runs here | finished normally | 2026-12-03 |
| print-statement | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| raw-input | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| integer-division | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| hashbang-python2 | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| hashbang-python3 | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |
| version-comment-python2 | trinketapp/skulpt-dist 0.11.1.34 | runs here | finished normally | 2026-12-03 |

Fixtures run: 16. Finished normally: 16. Finished with a failure: 0. Did not finish: 0. Not run: 0.
<!-- runner-table:end -->

## Engine default comparison

Every fixture run through the built Runner twice, with the engine forced to stock and to fork
(`runner.html?engine=`; only `npm run verify:runtime` uses the parameter). The two default columns
are the forced row of the engine each rule would pick: the old rule (stock unless the line scan
names a construct only the fork ran) and the current rule (fork for `python`, stock for
`python3`, an entry only where a row shows the other engine is required).

<!-- default-comparison:start -->
| Fixture | Forced stock | Forced fork | Old default (stock + scan) picks, result | New default picks, result |
| --- | --- | --- | --- | --- |
| turtle-color-form | finished with a failure: ValueError: bad color sequence | finished normally | fork: finished normally | fork: finished normally |
| addshape-image | finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given | finished normally | fork: finished normally | fork: finished normally |
| turtle-handlers | finished normally | finished normally | stock: finished normally | fork: finished normally |
| processing-sketch | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | finished normally | fork: finished normally | fork: finished normally |
| emoji-print | finished normally | finished with a failure: OutputMismatch: printed "party ð time, cafÃ© \\ â\n" instead of the expected text | stock: finished normally | stock: finished normally |
| sensehat-basic | finished normally | finished normally | stock: finished normally | fork: finished normally |
| turtle-color-variables | finished with a failure: ValueError: bad color sequence | finished normally | stock: finished with a failure: ValueError: bad color sequence | fork: finished normally |
| turtle-color-tuple-variable | finished with a failure: ValueError: bad color sequence | finished normally | stock: finished with a failure: ValueError: bad color sequence | fork: finished normally |
| processing-loadimage | finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger') | finished normally | fork: finished normally | fork: finished normally |
| fstring-print | finished normally | finished with a failure: SyntaxError: bad input | stock: finished normally | stock: finished normally |
| print-statement | finished normally | finished normally | stock: finished normally | fork: finished normally |
| raw-input | finished normally | finished normally | stock: finished normally | fork: finished normally |
| integer-division | finished normally | finished normally | stock: finished normally | fork: finished normally |
| hashbang-python2 | finished normally | finished normally | stock: finished normally | fork: finished normally |
| hashbang-python3 | finished normally | finished normally | stock: finished normally | fork: finished normally |
| version-comment-python2 | finished normally | finished normally | stock: finished normally | fork: finished normally |

Finished normally out of 16: forced stock 10, forced fork 14, old default 14, new default 16.
<!-- default-comparison:end -->

## Lesson-defect fixtures

A lesson whose own structure decides the result. Not part of the engine table.

<!-- lesson-defects:start -->
| Fixture | Runner result | Class predicted | Circular-import note shown | Run offered |
| --- | --- | --- | --- | --- |
| circular-import | finished with a failure: AttributeError: '<invalid type>' object has no attribute 'register' | runs with notes | yes | yes |
<!-- lesson-defects:end -->

## Decision: default engine per lesson type

Counts from the table above (16 fixtures, each run through the Runner): **forced stock 10, forced
fork 14, the old rule (stock unless the scan names a fork-only construct) 14, the current rule 16.**

- **Type `python`: the fork is the default.** It finished every fixture whose result depended on
  an engine-only construct (integer and tuple colours, `addshape`, the `processing` module and its
  `loadImage`), including the three forms the line scan cannot see. These lessons were written for
  Trinket's engine, and the fork is that engine.
- **Stock is used where a row shows the fork cannot produce the expected result**: an f-string (the
  fork stops with `SyntaxError: bad input`, `fstring-print`), and a string literal with non-ASCII
  characters and a backslash escape (the fork prints mis-decoded bytes, `café` as `cafÃ©`,
  `emoji-print`; the same literal without an escape printed correctly). The scan flags every
  non-ASCII string literal, which is wider than what was measured. It sends such a lesson to the
  stock engine, where it printed correctly.
- **Type `python3`: the stock engine stays the default.** No `python3` fixture was measured. Those
  lessons ran on a server on Trinket, so neither engine is known to match them.
- A lesson that needs both (for example integer colours and an f-string) gets the type default.
  Neither engine ran that combination and it wasn't measured.
- Why the fork isn't simply used everywhere: "forced fork" is 14 of 16, below the current rule,
  because of the f-string and non-ASCII rows. Why stock isn't the default: "forced stock" is 10 of 16.
- The old measurement counted a run as normal when it ended without an error. It missed the
  non-ASCII row, which an earlier app check caught (`cafÃ©` in the output). The expected-output
  check above closes that hole for the fixtures; it cannot find a difference in a construct no
  fixture exercises.

## Engine choice per fixture

<!-- engine-choice:start -->
- **turtle-color-form** (turtle-color-int-form): Runner uses the **fork** engine. turtle-color-form: stock failed (ValueError: bad color sequence), fork finished normally. Engine_Table rows: turtle-color-form/stock: finished with a failure: ValueError: bad color sequence; turtle-color-form/fork: finished normally.
- **addshape-image** (addshape-image): Runner uses the **fork** engine. addshape-image: stock failed (TypeError, addshape() argument count), fork finished normally. Engine_Table rows: addshape-image/stock: finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given; addshape-image/fork: finished normally.
- **processing-sketch** (processing-module): Runner uses the **fork** engine. processing-sketch: stock failed (ExternalError), fork finished normally. Engine_Table rows: processing-sketch/stock: finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger'); processing-sketch/fork: finished normally.
- **turtle-handlers** (turtle-handlers): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). turtle-handlers: both engines finished normally, so the default for the lesson type decides. Engine_Table rows: turtle-handlers/stock: finished normally; turtle-handlers/fork: finished normally.
- **emoji-print** (emoji-literal): Runner uses the **stock** engine. emoji-print: both engines finished, but only the stock engine printed the expected text. In a string literal that has both non-ASCII characters and a backslash escape the fork printed mis-decoded bytes (café as cafÃ©); without the escape it printed them correctly. The scan flags every non-ASCII literal, which is wider than that measurement. Under a Python 2 flag the fork failed outright (SyntaxError). Engine_Table rows: emoji-print/stock: finished normally; emoji-print/fork: finished with a failure: OutputMismatch: printed "party ð time, cafÃ© \\ â\n" instead of the expected text.
- **fstring-print** (fstring-literal): Runner uses the **stock** engine. fstring-print: stock printed the expected text; the fork stopped with SyntaxError: bad input. Engine_Table rows: fstring-print/stock: finished normally; fstring-print/fork: finished with a failure: SyntaxError: bad input.
- **turtle-color-variables** (turtle-color-variable-form): Runner uses the **fork** engine. turtle-color-variables (integers through variables, in a sibling module): stock failed (ValueError: bad color sequence), fork finished. The line scan can't see this form, so for type python the fork is the default. Engine_Table rows: turtle-color-variables/stock: finished with a failure: ValueError: bad color sequence; turtle-color-variables/fork: finished normally.
- **turtle-color-tuple-variable** (turtle-color-tuple-variable): Runner uses the **fork** engine. turtle-color-tuple-variable (a tuple variable passed to color): stock failed (ValueError: bad color sequence), fork finished. The line scan can't see this form either. Engine_Table rows: turtle-color-tuple-variable/stock: finished with a failure: ValueError: bad color sequence; turtle-color-tuple-variable/fork: finished normally.
- **processing-loadimage** (loadimage-asset): Runner uses the **fork** engine. processing-loadimage: stock can't run the processing module (ExternalError); the fork ran it and loaded the archived image once archived image mode was on. Engine_Table rows: processing-loadimage/stock: finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger'); processing-loadimage/fork: finished with a failure: IOError: [Errno 2] No such file or directory: 'badge.png'.
- **sensehat-basic** (sense-hat-module): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). sensehat-basic: neither engine's own sense_hat ran in the Runner's configuration (stock ImportError, fork ExternalError); the Runner's emulator is registered with either engine and the Runner row finished normally under both. Engine_Table rows: sensehat-basic/stock: finished with a failure: ImportError: No module named sense_hat; sensehat-basic/fork: finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name').
- **print-statement** (print-statement): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). print-statement: both engines finished it under the language rules the Runner applies (a print statement with a format operator and one with two items), so the default for the lesson type decides. Engine_Table rows: print-statement/stock: finished normally; print-statement/fork: finished normally.
- **raw-input** (raw-input): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). raw-input: both engines finished it under the language rules the Runner applies (raw_input() into a variable), so the default for the lesson type decides. Engine_Table rows: raw-input/stock: finished normally; raw-input/fork: finished normally.
- **integer-division** (integer-division): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). integer-division: both engines finished it under the language rules the Runner applies (/ and // between integers under the default rules), so the default for the lesson type decides. Engine_Table rows: integer-division/stock: finished normally; integer-division/fork: finished normally.
- **hashbang-python2** (hashbang-python2): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). hashbang-python2: both engines finished it under the language rules the Runner applies (a #!/usr/bin/python2 first line), so the default for the lesson type decides. Engine_Table rows: hashbang-python2/stock: finished normally; hashbang-python2/fork: finished normally.
- **hashbang-python3** (hashbang-python3): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). hashbang-python3: both engines finished it under the language rules the Runner applies (a #!/usr/bin/env python3 first line), so the default for the lesson type decides. Engine_Table rows: hashbang-python3/stock: finished normally; hashbang-python3/fork: finished normally.
- **version-comment-python2** (version-comment-python2): either engine finished it, so the Runner uses the default for the lesson type (fork for `python`, stock for `python3`). version-comment-python2: both engines finished it under the language rules the Runner applies (a `# python 2` first line), so the default for the lesson type decides. Engine_Table rows: version-comment-python2/stock: finished normally; version-comment-python2/fork: finished normally.
<!-- engine-choice:end -->

## Regression checks per shipped engine

Original lessons run through the built Runner (sandboxed iframe, different origin) once
under each engine. The fork run adds one line that only the fork runs, which makes the
Runner pick it. Written by `npm run verify:runtime`.

<!-- regression:start -->
| Check | Engine | Result |
| --- | --- | --- |
| imports between lesson files | stock | passed |
| runner uses the stock engine (Skulpt 1.2.0) | stock | passed |
| sandbox attribute is allow-scripts only | stock | passed |
| runner has an opaque origin and cannot read its parent | stock | passed |
| no third-party requests by default | stock | passed |
| open() of a lesson file | stock | passed |
| input() prompting | stock | passed |
| Stop within 2000 ms (measured 202 ms) | stock | passed |
| imports between lesson files | fork | passed |
| runner uses the fork engine (Trinket's Skulpt fork 0.11.1.34 (skulpt-dist)) | fork | passed |
| sandbox attribute is allow-scripts only | fork | passed |
| runner has an opaque origin and cannot read its parent | fork | passed |
| no third-party requests by default | fork | passed |
| open() of a lesson file | fork | passed |
| input() prompting | fork | passed |
| Stop within 2000 ms (measured 202 ms) | fork | passed |
| processing: canvas created inside the sandboxed Runner | fork | passed |
| processing: Stop ends the draw loop within 2000 ms (measured 2 ms) | fork | passed |
| archived images: mode starts off and no request goes to web.archive.org or an asset address | fork | passed |
| archived images: after opt-in the image is requested as web.archive.org/web/2im_/<asset address> (the latest capture, first attempt) | fork | passed |
| archived images: a failed image is named in the output and the program continues | fork | passed |
| archived images: a link that records the mode opens with it on, and the control to turn it off is shown | fork | passed |
| default engine: type python uses the fork, type python3 the stock engine | fork | passed |
| loadImage with archived images off: no request, and the message says the lesson needs 1 image that Trinket hosted and names the control | fork | passed |
| loadImage with archived images on: the archived address is requested and the sketch finishes | fork | passed |
| loadImage with archived images on and the archive failing: the image is named | fork | passed |
| real-length asset addresses, mode on: every used asset is requested from web.archive.org as 2im_/<address> (latest capture first), none directly | fork | passed |
| real-length asset addresses, mode on: the sketch finishes and the canvas holds drawn pixels | fork | passed |
| circular import through main: note shown, Run offered, the run ends in the lesson's own AttributeError | fork | passed |
| archived images: attempt 1 (latest) answered 500 text/html, attempt 2 (the lesson's timestamp) answered image/png; each asset asks the latest capture first, then the lesson's, never the third | fork | passed |
| archived images: the result per asset says which attempt loaded, and the images section has one summary line (the program output stays clean) | fork | passed |
| archived images: names built at run time ('prefix_' + str(i) + '.png') are requested and drawn; the sketch finishes with drawn pixels | fork | passed |
| runner page: no Content Security Policy violation for a Processing sketch with archived images | fork | passed |
| 21 assets: at most 6 loaded at a time and more than one (peak 6) | fork | passed |
| 21 assets: progress is shown as 'N of 21 images loaded' and ends at 21 of 21 | fork | passed |
| 21 assets: the program starts only after every image has settled, and finishes | fork | passed |
| 21 assets: it took a few seconds, not one request after the other (21 x 250 ms in series would be 5.25 s) | fork | passed |
| runner page: no Content Security Policy violation for a turtle lesson with archived images | fork | passed |
| an image that never answers is given up after its time (waited 45087 ms, between 44 and 52 s), the other 20 load, the program runs | fork | passed |
| an image that never answers is named as not loaded in the asset list, the summary line and the output | fork | passed |
| 21 assets that all fail: after 3 assets the question names the rest and no request is made for a new asset while it is open | fork | passed |
| 21 assets that all fail, skip: no request for the skipped assets, the program starts, and they are reported as skipped | fork | passed |
| 21 assets that all fail, try the rest: every asset is requested and the program starts | fork | passed |
| archived images off with 21 assets: no request to web.archive.org or an asset address | fork | passed |
| runner page: no Content Security Policy violation for a plain lesson | fork | passed |
| runner page: no Content Security Policy violation for a turtle lesson | fork | passed |
| runner page: no Content Security Policy violation for a Processing lesson | fork | passed |
| editor at 1100 px: the line numbers move with the code (gutter scroll equals code scroll at 3 positions) | fork | passed |
| editor at 1100 px: the last line number is inside the visible gutter after scrolling to the end, and two-digit numbers are not clipped | fork | passed |
| editor at 390 px: the line numbers move with the code (gutter scroll equals code scroll at 3 positions) | fork | passed |
| editor at 390 px: the last line number is inside the visible gutter after scrolling to the end, and two-digit numbers are not clipped | fork | passed |
<!-- regression:end -->

## Sense HAT emulator

Neither engine's own `sense_hat` ran in the Runner (see the `sensehat-basic` rows). The
Runner therefore registers its own small module, `app/src/runner/sense-hat.ts`, with
whichever engine runs the lesson. It isn't Trinket's emulator.

The emulator follows the surface of Trinket's own package (`sense_hat/hat.py` and `stick.py` in
skulpt-dist 0.11.1.34, read from `skulpt-stdlib.js` in this repository). That package keeps its state in
a JavaScript store that Trinket's page fills in from its own sliders. The Runner doesn't have that page,
so it keeps its own module and gives it the same names. `tests/core/sense-hat-api.test.ts` reads every
public name out of the fork's source and fails when one is missing from the table below.

<!-- sensehat:api -->
| Where | Supported by the emulator | Not supported (ends the run with an AttributeError that names it) |
| --- | --- | --- |
| SenseHat | `stick`, `colour`, `color`, `has_colour_sensor`, `rotation`, `set_rotation`, `flip_h`, `flip_v`, `set_pixels`, `get_pixels`, `set_pixel`, `get_pixel`, `clear`, `show_message`, `show_letter`, `gamma`, `gamma_reset`, `low_light`, `get_humidity`, `humidity`, `get_temperature_from_humidity`, `get_temperature_from_pressure`, `get_temperature`, `temp`, `temperature`, `get_pressure`, `pressure`, `set_imu_config`, `get_orientation_radians`, `orientation_radians`, `get_orientation_degrees`, `get_orientation`, `orientation`, `get_compass`, `compass`, `get_compass_raw`, `compass_raw`, `get_gyroscope`, `gyro`, `gyroscope`, `get_gyroscope_raw`, `gyro_raw`, `gyroscope_raw`, `get_accelerometer`, `accel`, `accelerometer`, `get_accelerometer_raw`, `accel_raw`, `accelerometer_raw` | `motion`, `load_image` |
| SenseStick | `close`, `get_events`, `wait_for_event`, `direction_up`, `direction_down`, `direction_left`, `direction_right`, `direction_middle`, `direction_any` | none |
| module | `SenseHat`, `AstroPi`, `SenseStick`, `InputEvent`, `DIRECTION_UP`, `DIRECTION_DOWN`, `DIRECTION_LEFT`, `DIRECTION_RIGHT`, `DIRECTION_MIDDLE`, `ACTION_PRESSED`, `ACTION_RELEASED`, `ACTION_HELD` | none |
<!-- /sensehat:api -->

Behaviour:

- Environment readings are fixed and identical on every run: `get_temperature` and
  `get_temperature_from_humidity` 25.0, `get_temperature_from_pressure` 24.0, `get_humidity` 45.0,
  `get_pressure` 1013.0. They are labelled "emulated values" next to the matrix and next to each reading.
- Orientation starts at pitch 0, roll 0, yaw 0, as in the fork. Three number fields next to the matrix set
  it (whole degrees, 0 to 359). The orientation calls return those degrees (or the same angles in radians).
  The raw accelerometer is the gravity vector for that pitch and roll, in G: x is minus sine of pitch, y is
  sine of roll times cosine of pitch, z is cosine of roll times cosine of pitch. The compass heading is the
  yaw, and the raw compass is a field of 25 microtesla in the horizontal plane at that heading plus 40
  microtesla vertical. The raw gyroscope is 0, 0, 0 (at rest). `get_gyroscope` and `get_accelerometer` give
  the orientation, as in the fork. `set_imu_config` checks that its three arguments are booleans, as the
  fork does, and has no effect on the values.
- The colour sensor returns raw counts 200, 120, 60 and 380 (red, green, blue, clear) and `has_colour_sensor()`
  is `True`. `low_light` and `gamma` keep their values; they don't dim the matrix on the page.
- The joystick has five buttons next to the matrix. They work while a program runs. Each push queues a
  `pressed` and a `released` event for `get_events` and `wait_for_event`, and calls the `direction_*`
  callbacks the program set (with the event, or with no argument when the callback takes none). The
  callbacks run while the main program sleeps or waits; a program that never sleeps or reads events never
  lets them run. The fork does the same with its own event queue.
- `set_rotation`, `rotation`, `flip_h` and `flip_v` work on the matrix with the fork's pixel maps.
- `show_message` and `show_letter` are accepted and shown as a text label. They aren't
  scrolled or drawn on the LEDs.
- `motion` and `load_image` aren't supported. In the fork `motion` fails as well, because the class it
  needs (`MotionSensor`) is never defined there. Any attribute not in the table raises `AttributeError` and
  returns no value. The name is written to the output pane, to the line under the matrix, and, when the
  source scan finds it, listed before the run. The scan is best effort (it follows names assigned from
  `SenseHat()`).
- The 8x8 matrix is 64 `div` elements beside the code; colours are set by property
  assignment. No `innerHTML`.
- If the engine has no builtin file table, the module isn't registered and the lesson gets
  the ordinary import error.

Measured on fixtures written for this project (`tests/fixtures/sensehat.ts`, run by
`tests/app/sense-hat-coverage.test.ts` on both engines with the language rules the Runner applies, and in the
browser by `npm run verify:board`): orientation, compass, raw values with `set_imu_config`, rotation and
flips, joystick events, joystick callbacks, colour and low light, and a lesson that ends on `load_image`.
None of this is a measurement of a real lesson that uses these calls.

Measured with both engines in the real Runner: the `sensehat-basic` fixture finished
normally under the stock engine and under the fork (one run each, 2026-12-03). In the raw
harness the fork's own module failed with the Runner's 100 ms yield setting and ran with
yielding turned off, so it wasn't used.

## Processing sketches

Observed results of the `processing-sketch` fixture (also in the Engine_Table above):

- Stock engine: finished with a failure, `ExternalError: TypeError: Cannot set properties of
  undefined (setting 'logger')`. With no canvas container configured it fails earlier with
  `Processing module: Canvas element not specified`, the message seen in the outside check.
- Fork engine with processing.sk and Processing.js: finished normally (3 frames drawn, then
  `exit()` ended the sketch and the program).

How the Runner provides the canvas: `runner.html` contains an empty `#processing`
container before any program starts. Before a run of a lesson that imports `processing`,
the Runner sets `Sk.canvas = "processing"`; processing.sk creates its `<canvas>` inside
that container, inside the sandboxed frame. A lesson that imports `processing` selects the
fork engine, the only one that provides the module.

Stop: the Runner calls `exit()` on the running Processing instance, which ends the draw
loop and returns control to the program, and the run is reported as stopped. A sketch that
never ends by itself (`setup`, `draw`, a mouse handler and `run()`) was stopped in 2 ms in
one run (regression check in the table above). The host's iframe reload remains the hard
stop.

What isn't verified: mouse handlers were defined in the fixtures but no mouse event was
sent, so their behaviour in the Runner isn't measured. Only the 2D renderer was used.

## Archived image assets (opt-in, off by default)

Lessons that used uploaded images list them in the capture's `assets` with Trinket's own
address, which is offline. The extractor returns each asset's name and address as written and
never requests it.

- The Runner starts with archived image mode **off**. While it is off, the page sends no
  request to `web.archive.org` or to any asset address (checked in the browser: see the
  regression table).
- The control labelled "load archived images from web.archive.org" turns the mode on for the
  current lesson. At the next Run, every asset in the lesson's asset list is loaded as an
  image (rule below) and handed to the engine as the turtle `assets` table. An image that fails to load is named in
  the output pane, a blank 1x1 image replaces it, and the program continues.
- A replacement link records the mode only if the teacher ticked the box in the replacement
  panel. A runner opened from such a link shows the mode as on, shows the control to turn it
  off, and loads nothing until Run is pressed. If the asset addresses make the link longer
  than the limit, the panel reports both lengths and offers the link without addresses and
  with the mode off. Added length is measured in `docs/fragment-encoding.md`.
- Availability text in the app ("archived copy available", "no archived copy found",
  "availability unknown") is computed from index data already loaded. The index built today
  has records for embed captures only, none for assets, so every asset currently reads
  "availability unknown". Nothing is requested to find out.
- Which engine: turtle `addshape` raised a `TypeError` under the stock engine for both the
  one-argument and two-argument forms (side measurement, 2026-12-03) and ran under the fork.
  A lesson that calls `addshape` therefore uses the fork. Image loading through the `image`
  module goes through `Sk.imageProxy`, and so does `loadImage` of the `processing` module. The
  Runner points it at the archived address of the image it holds (the `src` of the preloaded
  image) only while the mode is on, and otherwise at `data:,`, which fails without a request.
  The `processing-loadimage` fixture and three regression rows exercise this path (mode off: no
  request and a message naming the number of images and the control; mode on: one request for
  `web.archive.org/web/<timestamp>im_/<asset address>`; mode on with the archive failing: the image
  is named). The stock engine's own `image` module wasn't exercised, because no fixture uses it.
- The 3-second wait: `loadImage` in `processing.sk` gives up after 3 seconds and raises the
  `IOError`, so an archived image that takes longer than that to answer stops a sketch even
  though the mode is on. The Runner preloads the image first, so a normal answer is already in
  the browser's cache when the sketch asks.
- Not verified: how many real assets have an Internet Archive image capture. No real asset
  was requested in any test; the browser checks answer `web.archive.org` requests locally
  with a 1x1 GIF.

### Content Security Policy trade-off

`runner.html` has a static policy: `img-src 'self' data: https://web.archive.org` and no
other new origin (`buildRunnerCsp` in `app/csp.ts`, unit tested). A meta policy cannot depend
on the visitor's choice, so the browser permits images from `web.archive.org` whether or not
the mode is on. What stops the page requesting them while the mode is off is application
code (the Runner never creates an image element for an asset unless the mode is on). The
control's description text says this. The policy doesn't allow any asset origin, so an
asset address itself can never be loaded directly.

### Which archived copy of an image is used (Requirement 32)

**What was measured outside the repository** (build c5f3112, one real Processing lesson with 3
PNG assets, all archived): `web/<lesson capture timestamp>im_/<asset address>` made the archive
redirect to its capture of the asset nearest in time. For this lesson that was an HTTP 500
`text/html` capture from the same day, and the browser refused it (`ERR_BLOCKED_BY_ORB`). The
same asset with timestamp `2` (the archive redirects to its latest capture) or with the
2026-08-29 capture timestamp answered HTTP 200 `image/png`. "Nearest to the lesson capture" is
the wrong rule. That is one lesson; it isn't a rate.

**The rule.** An `<img>` can only observe load or error, and the archive's availability API
isn't readable from the page (no CORS headers). So the Runner asks, for each asset, up to
three captures in this order and keeps the first that loads as an image
(`core/src/asset-images.ts`):

1. timestamp `2`: the archive's latest capture;
2. the lesson's capture timestamp: the capture nearest the lesson's;
3. the Capture_Cutoff, `20260831000000`: the capture nearest the shutdown.

A timestamp that repeats an earlier one, or isn't 14 digits, is left out. The result for each
asset (which attempt loaded, or "not loaded (tried 3 captures)") is shown beside it in the asset
list, and one summary line replaces the progress text in the images section. The program's output pane gets only a note for each image that failed (a first version wrote the summary there too; the Runner row of `processing-loadimage` then failed on an output mismatch, so it was moved).

**Which assets.** With the mode on, every asset in the lesson's list is loaded, not only the
names found in the source. A lesson that builds its file names at run time
(`"prefix_" + str(i) + ".png"`) finds them through `loadImage`, `addshape` and `open` by the
exact name, and by the last part of a path.

**How.** At most 6 assets load at the same time. One attempt gets 30 seconds and one asset 45
seconds in all (measured, see below); after that the asset counts as not loaded and the program
starts without it (a blank image stands in). The page shows "N of M images loaded", with ", F not
loaded" when some failed. Run stays disabled while images load and the program starts once every
asset has settled. Stop during the loading cancels it and the program doesn't start. The checks
that exercise this are in `tests/e2e/archive-image-checks.ts` (first attempt answered 500
`text/html`, second 200 `image/png`; names built at run time; 21 assets with at most 6 in
flight; one asset that never answers, given up after the 45 seconds).

**When the archive has no capture at all.** After 3 assets have failed on every attempt and none
has loaded, the Runner starts no further asset and asks, in the images section, whether to try
the rest or to skip them and run the program. Assets already loading finish first. "Try the rest"
continues as before. "Skip the rest and run" settles every unstarted asset as "not loaded
(skipped, no request was made)". The question is asked once per run and never after an asset has
loaded. Stop answers it as skip. Without the question, 21 assets that all fail cost up to 63
requests; with it and a skip, the Runner makes the requests of the first 3 assets and of those
already in flight (up to 6 at that moment, 3 attempts each).

#### Measured archive times (2026-12-03)

An outside re-check of build 0add28f, a real Processing lesson with 3 archived PNG assets, saw
`web/2im_/<asset>` redirect to a good 2026-08-29 PNG capture, and the request then end with
`net::ERR_ABORTED`. curl needed 3.8 to 6.5 s to the first byte for each of the three addresses,
one at a time. The first build abandoned any attempt after 8 s.

`tests/e2e/archive-timing.ts` reproduces this with a probe page of its own and public images that
were archived long before the shutdown (W3C, Apache, Debian, GNU, Python and other project
logos; no lesson assets). Chromium (Playwright) loads each image with `new Image()` from
`https://web.archive.org/web/2im_/<address>`, with no time limit, and records the time to the
`load` event. Run on one machine and one network on 2026-12-03, with 27 distinct images:

| Parallelism | Images | Time per image (min / median / max) | All images done |
|---|---|---|---|
| 1 | 6 | 2.5 / 3.4 / 7.0 s | 25.7 s |
| 3 | 6 | 3.7 / 8.8 / 14.3 s | 18.3 s |
| 6 | 6 | 3.0 / 8.9 / 10.9 s | 10.9 s |
| 6, second round | 4 | 3.1 / 6.1 / 16.9 s | 16.9 s |
| 3, second round | 3 | 6.5 / 7.2 / 9.2 s | 9.2 s |
| 1, second round | 2 | 4.6 / 14.5 / 14.5 s | 19.1 s |

All 27 images loaded. The longest single load was 16.9 s. A direct curl of one address took
16.0 s to the first byte, and two others 7.6 s each. The numbers show no rise in the time per
image from 1 to 6 parallel loads, and the sets are small. The spread between runs (2.5 s to 16.9 s
for the same kind of image) is larger than any difference between parallelism levels, so the
probe can't separate the two. The whole set finished fastest at parallelism 6 (10.9 s against
25.7 s for 6 images one at a time), so the limit of 6 stays.

Abandoning the load at 8 s, as the first build did (`--old-limit`, images the archive had
already served once), left 1 of 6 images unloaded at parallelism 6 in one run and 3 of 6 in
another, and 1 of 6 at parallelism 3. For each abandoned load Chromium reported
`net::ERR_ABORTED` on the redirected capture address (for example
`web/20261129093435im_/...`), as the outside check saw. The abort comes from the page's own
limit, so a longer limit removes it. Where the archive has no image capture, the load fails with
`net::ERR_BLOCKED_BY_ORB` after 2.2 to 5.1 s (a first run with invented file names), so a missing
asset is slow to give up on only when a capture exists but is slow to arrive.

**What the page can see during a load.** Nothing. For a cross-origin `Image`, Resource Timing
reports `responseStart` 0 and `transferSize` 0; `fetch` with CORS is rejected, because the
archive's image responses send no `Access-Control-Allow-Origin` header; `Image` has no progress
event. The Runner therefore can't tell a request that is still receiving data from one that has
stalled, and an inactivity limit isn't possible. The limits are fixed times taken from the
measurement: one attempt gets 30 s (1.5 times the longest load, 16.9 s, rounded up) and one asset
45 s (1.5 times the attempt limit). A third attempt starts only if the asset's 45 s hasn't run
out.

**Limits.**
- The latest capture can be newer than the image the author used and can differ from it.
  The first attempt is "latest" because the nearest capture was the one that failed; nothing
  here knows which capture is the best image.
- An image that fails all three attempts is reported as not loaded. The archive may hold a good
  capture at another time, and nothing here searches for it.
- Up to 3 requests per asset (63 for 21 assets that all fail, unless the visitor skips the rest
  after the question above), each cancelled at its limit.
- The engine loads the successful address again when the sketch calls `loadImage`, so a
  successful asset is requested at least twice.
- The probe sampled 27 loads from one machine on one day. The archive's speed changes with its
  load, and the 30 s and 45 s limits are 1.5 times the longest of those 27. A slower day can
  exceed them; the asset then counts as not loaded.
- The Runner's checks with the archive replaced by the test never request a real asset. The
  probe is the only code that asks the real archive, and it is run by hand.

### Runner page policy: inline style (Requirement 33)

Processing.js (`vendor/processing-sk/processing.min.js`) appends one `<style>` element at start-up. Its text is
fixed: an empty `@font-face` named `PjsEmptyFont` whose font is a `data:` URI. With
`style-src 'self'` Chromium logged "Applying inline style violates the following Content Security
Policy directive" (reproduced with a Processing sketch; a plain and a turtle lesson did not log it).
The choices were: allow `'unsafe-inline'` (every inline style, rejected), patch the vendored file
(the engine then differs from the one measured), or allow exactly that element by hash. The policy
now has `style-src 'self' 'sha256-OgHWgrEDA1Zrk5bCgBuprAKyEadcujLsRrlZqzGse80='`. Hashing the
element made the next violation visible: the browser then refused its `data:` font under
`font-src 'self'`, so the Runner page has `font-src 'self' data:`. That allows a data-URI font on the
Runner page only; the lesson cannot add DOM content outside the engines. The hash is the hash of the
text in the vendored file: `tests/app/runner-csp.test.ts` evaluates the string in that file, hashes
it and compares. If the engine file changes, that test fails and the hash is recomputed. With the
change the browser check (`archive-image-checks.ts`) sees no policy violation for a plain, a turtle and a
Processing lesson. Chromium still prints two warnings that the library's empty font cannot be decoded;
they aren't policy messages and the sketch isn't affected.

## Circular import through main

When a lesson file other than `main.py` imports `main` and `main.py` imports that file, the
Fidelity_Note says so (class `runs with notes`, Run still offered, no special case in the Runner):
"A module imports main (<file>), and main.py imports that module. This circular import also fails
in standard Python when either file uses a name before the other has defined it; standard Python
resolves it by running main.py a second time under the name main. Nothing shows this lesson ever
ran as written, so a failure here may be the lesson's own."

The sentence says "when", because the claim "this circular import also fails in standard Python"
isn't true for every shape. Checked with CPython 3.12 on three shapes by hand (not an automated
test):

| Shape | CPython 3.12 |
| --- | --- |
| `main.py` calls `events.register()` at top level; `events.py` has `import main` and reads `main.on_click_func` at import time | fails: `AttributeError: partially initialized module 'events' has no attribute 'register'` |
| `main.py` only defines names; `events.py` has `import main` | runs, and the body of `main.py` runs twice (as `main`, then as `__main__`) |
| `events.py` has `import main` and reads `main.on_click_func` only inside a function that `main.py` calls under `if __name__ == "__main__"` | runs |

The fixture `circular-import` has the first shape. Through the Runner it ends with
`AttributeError`, and CPython fails on it too (a different attribute is named). That is one
fixture. It doesn't show that the real lesson fails in CPython; the outside lesson wasn't
available to run there.

## Fidelity classes

`classifyLessonFidelity` (`core/src/fidelity.ts`) gives each lesson exactly one class:

- **runs**: no construct or module recorded as unsupported, no assets, language `python`.
- **runs with notes**: the lesson has assets, imports `sense_hat` (emulated), contains a
  construct recorded as running with a difference, or has language `python3` (the note says
  its fidelity in a browser runtime is unknown). Each reason is listed.
- **can't run here**: the lesson imports a module neither engine provides (the measured list
  `SKULPT_MISSING_MODULES`, probed with `import <name>` under both engines: for example `json`,
  `os`, `numpy`, `socket`), uses a construct the chosen engine is recorded as rejecting, has a
  type other than `python`/`python3`, or imports `processing` when the Processing canvas
  cannot be provided. The module or construct is named, the files are shown as read-only text,
  and no Run control is offered.

Recorded facts in the current build: the stock engine rejects the integer turtle colour form,
`addshape` and `processing`. The fork rejects a non-ASCII string literal (`SyntaxError:
invalid string (possibly contains a unicode character)`) only under the Python 2 language flag,
which the Runner doesn't use. Under the Runner's flag it prints some non-ASCII literals wrongly
and rejects f-strings; both are handled by choosing the stock engine for such lessons (see the
decision above), so no construct is recorded as rejected on the engine the Runner picks.

The class is a prediction from a static scan of the source (best effort: it reads lines, not
the program). It doesn't show that a lesson prints what it printed on Trinket.

## One lesson printed `0.0` on stock and `0` on the fork (settled from the sources)

Lesson `c2009c972b` of the first-run worksheet (type `python`, one file) prints
`"pitch {0} roll {1} yaw {2}".format(pitch, roll, yaw)` with three zero readings. In the built Runner
(`npm run audit:lesson`, 4 December 2026, headless Chromium, one run each) stock Skulpt 1.2.0 prints
`pitch 0.0 roll 0.0 yaw 0.0` and the fork 0.11.1.34 prints `pitch 0 roll 0 yaw 0`. A program with no
Sense HAT in it gives the same split: `"{0}".format(0.0)` prints `0.0` on stock and `0` on the fork,
`"{}".format(float(3))` prints `3.0` and `3`, while `print(0.0)`, `str(0.0)` and `"%s" % 0.0` print `0.0`
on both. So the difference is the fork's own `str.format` for a float with no fractional part, not the
emulator and not the language rules.

What follows. Trinket's `python` type ran on Skulpt in the browser, and the fork 0.11.1.34 is the version
named in Trinket's published `COMPONENTS.md` (`app/public/vendor/skulpt-dist/SOURCE.md`). A lesson run on
that fork prints `0` for this call, so the page, which runs `python` lessons on the fork by default, is
faithful to the engine Trinket named, and stock Skulpt, which prints what CPython prints, is the engine
that differs from what Trinket ran. The rule that picks the engine stays as it is. No test of the rule
changes, because the rule is right for this lesson; the two outputs are recorded here instead.

What stays unverified. This repository holds no capture of what Trinket's page printed for this lesson, and
the document names the component version, not the date it was deployed. Whether Trinket's own `sense_hat`
module handed the lesson floats or integers isn't known, but the fork prints `0` for either. A lesson that
needs CPython's output for this call would be off by the fork's `.0`, as it was on Trinket.

## What still fails or isn't verified

- **No fixture is classified `can't run here`.** The sixteen Fidelity_Fixtures all run, so the
  agreement test checks the `runs here` and `runs with notes` branches against browser results. The
  `can't run here` branch is checked by property and unit tests, and by the raw engine probes
  for the missing-module list, not by a browser run of the Runner.
- **The agreement check covers sixteen original lessons.** It says nothing about the rate at which
  real lessons run. The outside check (seven lessons of type `python`, 2, 4, 5, then 6 finished
  over four builds) is the only measurement on real lessons. It is one convenience sample.
- **Stock engine, all seven lessons of the outside check**: not re-run on build ab5882a, so the
  effect of the fork on each of those lessons is known only from the counts above.
- **The seventh lesson** stops on its circular import. Its 21 images were never loaded, because
  the archive had no image capture for any of them on any attempt.
- **Processing**: mouse handlers are defined but no mouse event was sent; only the 2D renderer
  was used; processing.sk and Processing.js are from 2018.
- **Sense HAT**: `show_message` and `show_letter` are shown as text, not on the LEDs. Sensor values are
  fixed or follow the orientation fields, so they aren't realistic. `motion` and `load_image` aren't
  supported. Joystick callbacks run only while the program sleeps or reads events.
- **`python3` lessons**: still unknown. Trinket ran them on a server.
- **Asset availability**: always "availability unknown" until an index with asset records exists.
  The `image` module's use of archived copies wasn't exercised in the browser.
- **Language rules**: the Runner now follows the rule of Trinket's `wrapper.js` for type `python`
  (section "Language rules for type `python`"). A lesson that uses a Python 2 construct the engines
  parse differently from CPython 2 isn't covered by any fixture. `print(a, b)` in a Python 3 lesson of
  type `python` now shows a tuple, as it did on Trinket's page. Whether every lesson on Trinket was
  run under this rule is unknown, because the file read is the open-source release of March 2026.
- **Fork engine**: Skulpt 0.11.1.34 is older than the stock engine; language features that the
  stock engine added since then may be missing under it. Only the fixtures and the regression
  checks above were run on it.
- **Stop for the fork**: the cooperative stop was measured (about 200 ms for a busy loop); the
  host's frame replacement remains the hard stop and was exercised only for the stock engine in
  `npm run verify:app`.
