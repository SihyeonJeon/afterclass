# Fidelity audit run 1

Produced by the `fidelity-auditor` agent (`.kiro/agents/fidelity-auditor.json`), Kiro CLI 3.8.1, 2026-12-03.
Command: `kiro-cli chat --agent fidelity-auditor --no-interactive --trust-workspace "Audit the fixture turtle-color-form."`
Wall time: 27.8 s. The text below is the agent output, unedited except that terminal colour codes were removed.

```
[tool] Finding dist/runner.html
[tool] Reading runtime-fidelity.md:1
[tool] Searching for 'turtle-color-form' in engine-table.json
[tool] status: Completed
[tool] status: Completed
[tool] status: Completed
[tool] Running: npm run build 2>&1 | tail -15
[tool] status: Completed
[tool] Running: npm run audit:lesson -- turtle-color-form 2>&1 | tail -40
[tool] status: Completed
## Fidelity audit: turtle-color-form
**Verdict:** agrees. The predicted class is `runs here`, and the fork engine that the Runner picks finished normally.
**Predicted class:** runs here (`causes: []`, `notes: []`, `runOffered: true`; language `python`, one file `main.py` of 8 lines, 0 assets)
**Engine the Runner picks:** fork
| Engine | Result | First output line / error |
| --- | --- | --- |
| stock | finished with a failure: ValueError, "bad color sequence" | `ValueError: bad color sequence` (in main.py, line 3) |
| fork | finished normally | `drew two lines` |

The audit JSON also shows 0 CSP violations on both engines. The fork run produced 2 turtle canvases, and the stock run produced 0.

**Recorded measurement:**
- `docs/engine-table.json` and the Engine_Table in `docs/runtime-fidelity.md` record stock as "finished with a failure: ValueError: bad color sequence" and fork as "finished normally" (both 2026-12-03). This observation matches both rows.
- The Runner rows in `docs/runtime-fidelity.md` record the Runner using the fork, predicting `runs`, and observing "finished normally". This matches too.
- The "Engine choice per fixture" section says this fixture uses the integer-colour form (`turtle-color-int-form`), which stock rejects.

**Not known:**
- This is one lesson in one headless Chromium run with the archive refused. It gives no rate.
- It does not show that the lesson behaves as it did on Trinket.
- The audit did not compare the drawing itself with the original. It records only that the run finished, that the output was `drew two lines`, and that 2 turtle canvases existed.
- The audit did not test the forms the line scan cannot see, such as integer colours passed through variables.
```
