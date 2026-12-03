# Release check run

Produced by the `release-checker` agent (`.kiro/agents/release-checker.json`), Kiro CLI 3.8.1, 2026-12-03, on the working tree with this session's uncommitted changes (the agent copies the tree, it does not use git).
Command: `kiro-cli chat --agent release-checker --no-interactive --trust-workspace "Run the release check on the current working tree."`
Wall time: 66 s. The text below is the agent output, unedited except that terminal colour codes were removed.

```
[tool] Running: pwd; ls; WORK=$(mktemp -d /tmp/afterclass-judge-XXXXXX); echo "$WORK" > /tmp/afterclass-work-path; echo "$WORK"; s=$(date +%s); rsync -a --exclude node_modules --exclude dist --exclude .gi...
[tool] status: Completed
[tool] Running: W=$(cat /tmp/afterclass-work-path); s=$(date +%s); npm ci 2>&1 | tail -20; echo "rc=${PIPESTATUS[0]} secs=$(( $(date +%s)-s ))"
[tool] status: Completed
[tool] Running: s=$(date +%s); npm run typecheck 2>&1 | tail -20; echo "rc=${PIPESTATUS[0]} secs=$(( $(date +%s)-s ))"; s=$(date +%s); npm test 2>&1 | tail -20; echo "rc=${PIPESTATUS[0]} secs=$(( $(date +...
[tool] status: Completed
[tool] Running: s=$(date +%s); npm run build 2>&1 | tail -20; echo "rc=${PIPESTATUS[0]} secs=$(( $(date +%s)-s ))"; ls -l dist/index.html dist/runner.html; find dist -type f -printf '%s %p\n' | sort -rn |...
[tool] status: Completed
[tool] Running: s=$(date +%s); npm run check:judge-path 2>&1 | tail -150; echo "rc=${PIPESTATUS[0]} secs=$(( $(date +%s)-s ))"
[tool] status: Completed
[tool] Running: W=$(cat /tmp/afterclass-work-path); case "$W" in /tmp/afterclass-judge-*) rm -rf "$W"; rm -f /tmp/afterclass-work-path;; esac; ls -d /tmp/afterclass-judge-* 2>&1 | head
[tool] status: Completed
## Release check
| Step | Command | Result | Detail | Seconds |
|---|---|---|---|---|
| 1 | `mktemp -d` + `rsync -a --exclude node_modules --exclude dist --exclude .git --exclude 'scripts/.cache' ./ "$WORK"/` | pass | Copied to `/tmp/afterclass-judge-m2tUFD`. | 0 |
| 2 | `npm ci` | pass | 70 packages added, 0 vulnerabilities. npm warned that the esbuild postinstall script is not covered by `allowScripts`. | 2 |
| 3 | `npm run typecheck` | pass | `tsc --noEmit` printed no errors. | 5 |
| 4 | `npm test` | pass | 53 of 53 test files passed. 529 of 529 tests passed. | 10 |
| 5 | `npm run build` | pass | `dist/index.html` (4,589 B) and `dist/runner.html` (4,582 B) both exist. The largest asset is `vendor/skulpt/skulpt.min.js` at 559,460 B. The largest bundled JS is `index-*.js` at 54.20 kB. Vite warned that the two `<script src>` tags in `runner.html` (`skulpt.min.js` and `skulpt-stdlib.js`) can't be bundled without `type="module"`. | 6 |
| 6 | `npm run check:judge-path` | pass | See the table below. | 20 |
| 7 | `rm -rf "$WORK"` | pass | Removed only the directory from step 1. No `/tmp/afterclass-judge-*` directory remains. | 0 |

Judge path results, the same at both sizes:

| Size | Six stage states | "No signal" frame at start | Frame at end | Runner inside the frame | In the viewport | Requests outside the local server |
|---|---|---|---|---|---|---|
| 1280x800 | parse, lookup, capture, extract, run and link all `done` | dead | lit | yes | yes | 0 |
| 390x844 | parse, lookup, capture, extract, run and link all `done` | dead | lit | yes | yes | 0 |

**Judge path:** passes

**Not checked:** Real archive captures. The demonstration uses a bundled capture, and no request went to `archive.org` or `web.archive.org`. Browsers other than headless Chromium. The live URL and the GitHub Pages deployment. `LIVE_URL` is not set, so the README says the site is not published. `npm run verify:runtime`, `npm run verify:app` and `npm run test:e2e` were not run, because the procedure doesn't include them. The rest of the UI was not checked either, including the paste, lookup and manual recovery path. The Vite warning about `runner.html` and the esbuild `allowScripts` warning were not investigated.
```
