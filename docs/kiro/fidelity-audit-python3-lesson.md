# Fidelity audit run 2

Produced by the `fidelity-auditor` agent, Kiro CLI 3.8.1, 2026-12-03.
Command: `kiro-cli chat --agent fidelity-auditor --no-interactive --trust-workspace "Audit the capture page tests/fixtures/captures/python3-lesson.html."`
The text below is the agent output, unedited except that terminal colour codes were removed.

```
[tool] Finding dist/runner.html in kiroween-2026
[tool] Finding tests/fixtures/captures/* in kiroween-2026
[tool] status: Completed
[tool] status: Completed
The runner build is missing, so I'll build it.
[tool] Running: npm run build 2>&1 | tail -15
[tool] status: Completed
[tool] Running: npm run audit:lesson -- tests/fixtures/captures/python3-lesson.html 2>&1 | tail -40
[tool] Searching for '^#|python3|Engine_Table' in runtime-fidelity.md
[tool] status: Completed
[tool] status: Completed
[tool] Running: grep -n -i -E "^#|python3|fstring|f-string|SyntaxError" docs/runtime-fidelity.md | head -60; grep -n -i -E "python3|fstring" docs/engine-table.json | head
[tool] status: Completed
[tool] Running: npm run audit:lesson -- tests/fixtures/captures/python3-lesson.html 2>&1 | grep -v '^$' | head -20; sed -n 172,178p docs/runtime-fidelity.md; sed -n 464,482p docs/runtime-fidelity.md
[tool] status: Completed
## Fidelity audit: tests/fixtures/captures/python3-lesson.html
**Verdict:** agrees. The predicted class is `runs with notes`, and the stock engine that the Runner picks finished normally.
**Predicted class:** runs with notes (`"causes": []`, note: "This type originally ran on a server; its fidelity in this browser runtime is unknown.")
**Engine the Runner picks:** stock

| Engine | Result | First output line / error |
| --- | --- | --- |
| stock | finished normally | `n is 7` |
| fork | finished with a failure (SyntaxError: bad input) | `SyntaxError: bad input` (in main.py, line 2) |

**Recorded measurement:** `docs/runtime-fidelity.md` ("Decision: default engine per lesson type") says no `python3` fixture was measured, and that stock stays the default for `python3` because neither engine is known to match the server. `docs/engine-table.json` has no row for this capture, because it is not one of the ten fixtures. The fork's failure here matches the recorded `fstring-print` row: stock finished normally, and the fork gave `SyntaxError: bad input`. The JSON does not say which construct is on line 2. The match with `fstring-print` is a similarity and I did not confirm it. The default for `python3` is stock, so the Runner's choice does not depend on that match.
**Not known:**
- Whether this lesson behaves as it did on Trinket. It has type `python3`, which Trinket ran on a server, so fidelity is unknown.
- What the output would be on CPython. I did not compare against it.
- Anything about other lessons. This is one lesson in headless Chromium with the archive refused (`"caveat"` in the JSON), and it does not show a rate.
- Whether the fork's failure comes from an f-string. The JSON gives only the error type and the line number.

I ran `npm run build` first because `dist/runner.html` was missing. I changed no source files, but the build did write `dist/`.
```
