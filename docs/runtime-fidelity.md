# Runtime fidelity

What the in-browser Python runtime does and does not run, measured. Every number here
describes the original fixtures written for this project under `tests/fixtures/runtime/`.
**Fixture results describe the fixtures only.** They do not show that any real lesson runs
or prints what it printed on Trinket.

## One outside check (not a rate)

Before this work, one check outside the repository ran seven real recovered `python`
lessons on stock Skulpt 1.2.0 in headless Chromium. Two finished with a turtle canvas.
One drew, then failed with `ValueError: bad color sequence`, and ran to the end on
Trinket's own Skulpt fork. One failed with `TypeError: addshape() takes 1 positional
argument but 2 were given`. One failed with `Processing module: Canvas element not
specified`. Two failed with `ImportError: No module named sense_hat`. That is one check on
seven lessons. It is not a rate for all lessons and no lesson text from it is in this
repository.

## How the engines were measured

`npm run verify:runtime` serves a minimal page (`tests/e2e/harness/`) from a local static
server, opens it in headless Chromium once per fixture and engine, runs the fixture's
`main.py`, and records one result: *finished normally*, *finished with a failure* (with
error type and message), or *did not finish* (15 s limit). Both engines get the same
configuration the Runner uses: Python 3 language flag, `Sk.read` over the lesson files,
`Sk.inBrowser = false`, `yieldLimit` 100 ms. The raw rows are in `docs/engine-table.json`.

- **Stock engine**: Skulpt 1.2.0, `app/public/vendor/skulpt/`.
- **Fork engine**: `trinketapp/skulpt-dist` 0.11.1.34 (revision
  `6318612cb356ba254301af9230004f109818e45b`), plus `trinketapp/processing.sk` (revision
  `c4d757e39d6128339a421b4b5d26c4d0323923ae`) and `trinketapp/processing-js` (revision
  `e21ddde47d93b4e7f49846d88112ba80cc545e99`), which processing.sk needs.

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
| emoji-print | fork | trinketapp/skulpt-dist 0.11.1.34 | finished normally | 2026-12-03 |
| sensehat-basic | stock | Skulpt 1.2.0 | finished with a failure: ImportError: No module named sense_hat | 2026-12-03 |
| sensehat-basic | fork | trinketapp/skulpt-dist 0.11.1.34 | finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name') | 2026-12-03 |

Fixtures run: 12. Finished normally: 7. Finished with a failure: 5. Did not finish: 0. Not run: 0.

Side measurements that explain rows above (same harness, one setting changed):

- emoji-print / stock, Python 2 language flag (Sk.python2): finished normally
- emoji-print / fork, Python 2 language flag (Sk.python2): finished with a failure: SyntaxError: invalid string (possibly contains a unicode character)
- sensehat-basic / fork, yieldLimit disabled (null): finished normally
- processing-sketch / stock, no canvas container (Sk.canvas unset): finished with a failure: ExternalError: Error: Processing module: Canvas element not specified
<!-- engine-table:end -->

## Engine choice per fixture

<!-- engine-choice:start -->
- **turtle-color-form** (turtle-color-int-form): Runner uses the **fork** engine. turtle-color-form: stock failed (ValueError: bad color sequence), fork finished normally. Engine_Table rows: turtle-color-form/stock: finished with a failure: ValueError: bad color sequence; turtle-color-form/fork: finished normally.
- **addshape-image** (addshape-image): Runner uses the **fork** engine. addshape-image: stock failed (TypeError, addshape() argument count), fork finished normally. Engine_Table rows: addshape-image/stock: finished with a failure: TypeError: addshape() takes 1 positional argument but 3 were  given; addshape-image/fork: finished normally.
- **processing-sketch** (processing-module): Runner uses the **fork** engine. processing-sketch: stock failed (ExternalError), fork finished normally. Engine_Table rows: processing-sketch/stock: finished with a failure: ExternalError: TypeError: Cannot set properties of undefined (setting 'logger'); processing-sketch/fork: finished normally.
- **turtle-handlers** (turtle-handlers): Runner uses the **stock** engine. turtle-handlers: both engines finished normally, so the default engine is kept. Engine_Table rows: turtle-handlers/stock: finished normally; turtle-handlers/fork: finished normally.
- **emoji-print** (emoji-literal): Runner uses the **stock** engine. emoji-print: both engines finished normally under the Runner's language flag. Under the Python 2 flag the fork failed (SyntaxError) and stock finished normally, so stock is kept. Engine_Table rows: emoji-print/stock: finished normally; emoji-print/fork: finished normally.
- **sensehat-basic** (sense-hat-module): Runner uses the **stock** engine. sensehat-basic: neither engine's own sense_hat ran in the Runner's configuration (stock ImportError, fork ExternalError), so the Runner's emulator is registered with the default engine. Engine_Table rows: sensehat-basic/stock: finished with a failure: ImportError: No module named sense_hat; sensehat-basic/fork: finished with a failure: ExternalError: TypeError: Cannot read properties of undefined (reading 'tp$name').
<!-- engine-choice:end -->
