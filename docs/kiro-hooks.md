# Kiro hooks

Hooks live in `.kiro/hooks/repo-hooks.json`. Format: Kiro CLI 3.8.1 standalone hook file, as documented at <https://kiro.dev/docs/hooks/> (`version: "v1"`, `hooks[]` with `name`, `trigger`, `matcher`, `action`, plus optional `description`, `timeout`, `enabled`). Trigger names are PascalCase. The command receives the event as JSON on stdin. A `PreToolUse` command that exits non-zero blocks the tool call and its stderr goes to the agent. For other triggers, stdout (exit 0) or stderr (non-zero) goes to the agent.

Each hook command is a small TypeScript script in `scripts/hooks/`, run with the local `tsx`. Each appends one line to `.kiro/hooks/hook-runs.log`:

```
<ISO time (UTC)> <hook name> <trigger> <outcome>
```

The log is tracked in git on purpose (`.gitignore` has an exception for it to override `*.log`). It is the evidence that hooks fired. Set `HOOK_RUNS_LOG=/some/path` to redirect it (the unit tests do).

## Hooks

### test-core-on-save (`PostFileSave`)

- **Matcher:** path matches `(^|/)(core/src|tests/core)/.*\.ts$`.
- **Does:** `core/src/x.ts` runs `tests/core/x.*.test.ts`; a saved `tests/core/*.test.ts` runs itself; anything with no mapping runs `tests/core`. Prints a pass line, or exits 1 with the last 40 lines of Vitest output.
- **Why:** a core regression shows up in the same session as the edit that caused it.
- **Script:** `scripts/hooks/test-on-save.ts`. The docs don't say which field of the event holds the saved path, so the script checks `file_path`, `filePath`, `path`, `file` and `tool_input.path`. If none is present it runs the whole core suite and logs the event's keys.

### guard-trinket-capture (`PreToolUse`, matcher `write`)

- **Does:** before any write-category tool call (`fs_write`, `str_replace`, ...), blocks content that is a real-looking capture: a `trinketObject` assignment to an object (`=` followed by `{`, any whitespace) that contains at least three real lesson keys (`id`, `code`, `lang`, `name`, `lastUpdated`, ...) and has no `"__fixture": true` marker. The marker is accepted in plain, `&quot;`, `&#34;` and backslash-escaped forms. Blocking is exit code 2 with the reason on stderr.
- **Why:** the steering rule "never commit real Trinket lessons".
- **Script:** `scripts/hooks/guard-capture.ts` (event handling) and `scripts/hooks/capture-rule.ts` (the rule, shared with the two checks below), tested in `tests/scripts/hooks.test.ts`.
- **Deliberate narrowing:** a bare `trinketObject =` isn't enough to block. The repo already has legitimate files that mention it (the extractor's comments and error text, tiny test strings, specs). Requiring the lesson-shaped object keeps those editable. Markdown files are exempt because docs and specs describe the page shape.
- **Limits:** it only sees the text passed to the write tool. For `str_replace` that is the replacement text, not the whole file. Writes through `execute_bash` (`cat > file`, `curl -o`) are covered by the `after-shell` hook and the pre-commit check below. It is a safeguard against accidents, and a deliberate evasion can get past it. The fixture-marker repository test planned in `.kiro/specs` remains the backstop for files already on disk.
- **Test authors:** build sample capture text by string concatenation (for example `"trinket" + "Object = "`), as `tests/scripts/hooks.test.ts` does, so the test file itself isn't blocked.

### typecheck-on-stop (`Stop`)

- **Does:** runs `npm run typecheck` and prints one line: `typecheck: PASS` or `typecheck: FAIL (n errors)`. Always exits 0.
- **Why:** end-of-turn check that the agent left the tree type-correct.
- **Script:** `scripts/hooks/typecheck-on-stop.ts`.

### after-shell (`PostToolUse`, matcher `execute_bash|shell`)

- **Why:** in later sessions most edits went through `sed -i`, `cat >` and Python scripts. A shell write is neither a save event nor a write-tool call, so the two hooks above never saw it.
- **Does:** after each shell command it lists the files git knows about (`git ls-files -co --exclude-standard`, so ignored files such as `dist/` and `scripts/.cache/` are left out) with a size-and-mtime signature, and compares the list with the one stored in `.kiro/hooks/.tree-state.json` (gitignored). It then:
  1. applies the capture rule to every created or changed file, whatever its directory, and reports an unmarked real-looking capture (exit 2, text on stderr);
  2. when a file under `core/src`, `app/src` or `tests/` changed, runs the related Vitest files: `core/src/x.ts` runs `tests/core/x.*.test.ts`, `app/src/**/x.ts` runs `tests/app/x.test.ts`, a changed test runs itself, and a file with no mapped test runs the whole `tests/core` or `tests/app`. `tests/e2e` has no automatic target because those are browser checks.
- **First run:** records a baseline of the tree and runs nothing.
- **Limits:** it reports after the command ran, so it can't stop a write. It sees changes only when a shell command ends, so two commands that change the same file between looks count once. Because `hook-runs.log` is tracked, each look sees the log as one changed file; that file isn't watched, so it triggers nothing.
- **Script:** `scripts/hooks/after-shell.ts` (I/O) and `scripts/hooks/tree-watch.ts` (pure mapping), tested in `tests/scripts/hooks.test.ts`, including a temporary git repository.

### guard-staged (git `pre-commit`)

- **Does:** reads the staged content of each added, copied or modified file (`git show :path`) and refuses the commit when one is an unmarked real-looking capture. It covers files from any route: the write tool, a shell command, an editor, `curl -o`.
- **Install:** `npm run prepare` (npm runs it after `npm install`) writes `.git/hooks/pre-commit`. It updates its own file, keeps a pre-commit hook that it didn't write, and never fails the install.
- **Limits:** `git commit --no-verify` skips it, like any pre-commit hook. It treats files over 2 MB and binary files as clean.
- **Script:** `scripts/hooks/guard-staged.ts`, `scripts/install-git-hook.ts`.

## What was observed (Kiro CLI 3.8.1, 3 December 2026)

Hook files created mid-session were picked up by the same running session without a restart.

| Hook | Observed |
| --- | --- |
| `guard-trinket-capture` | Fired on every `fs_write` and `str_replace` in the setup session. It blocked an `fs_write` of an unmarked capture, and the file wasn't created. It also fired in a nested `kiro-cli chat --no-interactive --trust-workspace --trust-all-tools` session (allowed a harmless probe file). |
| `test-core-on-save` | Fired after each `str_replace` of `core/src/fidelity.ts` and ran `tests/core/fidelity.test.ts` (21 tests passed). It stayed silent for a write to `tests/scripts/hooks.test.ts` and to the root-level probe file, which is right because neither matches the matcher. The no-mapping fallback (whole core suite) had only unit tests then, and a live trigger later (see "Later observations"). |
| `typecheck-on-stop` | A nested non-interactive session that wrote a file logged `typecheck-on-stop Stop typecheck: PASS` when it finished. A nested session that answered "ok" with no tool logged no Stop line, and the cause wasn't investigated. Treat a Stop line on a tool-less turn as unlikely. Whether it fires at the end of the setup session itself can't be seen from inside that session; check the log. |

The log lines for these events are in `.kiro/hooks/hook-runs.log`. The probe and the blocked-write attempt left no files behind.

## Maintaining

- Edit hooks in `.kiro/hooks/repo-hooks.json`; set `"enabled": false` to switch one off.
- `npm test` covers the scripts (`tests/scripts/hooks.test.ts`). It doesn't exercise the hook wiring itself; check `hook-runs.log` for that.
- The log grows by a line per write, since the guard logs allowed writes too. Trim it by hand if it gets unwieldy.

## Later observation (session of 3 December 2026 that added requirements 32 to 36)

`hook-runs.log` gained one line in that session: the guard allowed an `fs_write` of `docs/kiro-usage.md`. The session
made its other edits with shell commands and Python scripts. A `PreToolUse` hook with matcher `write` doesn't see
those, and a shell write isn't a `PostFileSave` event, so `test-core-on-save` never ran in that session. The three
nested `kiro-cli chat --no-interactive --trust-workspace` sessions (the agents in `.kiro/agents/`) logged no hook line;
they ran shell commands and read tools only. Whether a shell write could be made to trigger the hooks wasn't tried.

## Later observations (the session that added `after-shell`, `guard-staged` and the manual-step work)

Each new hook was exercised for real in the session that wrote it. The log lines are in `.kiro/hooks/hook-runs.log`.

| Hook | What the log shows |
| --- | --- |
| `after-shell` baseline | `after-shell PostToolUse baseline files=534`: the first shell command after the hook was registered. The hook was picked up without a restart. |
| `after-shell` related tests | After a shell command that edited `core/src/handoff.ts` it ran `tests/core` (244 passed). After one that edited `app/src/ui/lesson.ts` it ran `tests/app/lesson.test.ts` (10 passed). After one that wrote three new test files it ran those three files. |
| `after-shell` failures | Three FAIL lines. A shell edit left tests failing and the hook reported it right after the command: `app/src/adapters/manual.ts` (3 failed, because the test's fake file had no `arrayBuffer`), then `app/src/main.ts` (a string literal that the source scan refuses) and the next edit, `app/src/theme/base.css`, which still ran the same failing tests. Both causes were fixed in the following steps. In the previous session the same failures would have waited for a manual `npm test`. |
| `after-shell` capture flag | A shell command wrote an unmarked, real-looking capture to `tests/fixtures/probe-unmarked.html`. The log has `guard-trinket-capture PostToolUse flagged-after-shell tests/fixtures/probe-unmarked.html`. The file was removed afterwards. |
| `guard-staged` | With that file staged, running `.git/hooks/pre-commit` exited 1 and logged `guard-staged pre-commit refused tests/fixtures/probe-unmarked.html`. I ran the hook file directly and didn't attempt a commit, because commits are the user's. A temporary-repository test runs a real `git commit` and sees it refused. |
| `test-core-on-save` | It fired on each `fs_write` of a `core/src` file and ran the whole core suite (244 passed), since a new module has no mapped test yet. The same edit made through a shell command was caught by `after-shell` instead. |
| `guard-trinket-capture` | Logged each `fs_write` of the session as allowed. |

Things the log doesn't show, or got wrong:

- The first `after-shell` pass line says `tests=no summary`. Vitest wrote colour codes into the pipe, which hid the summary line. Both test hooks now strip the codes and set `NO_COLOR`.
- The documentation says hook output reaches the agent as text. I read the log to confirm what each hook did, and can't say from inside the session what text I was shown.
- Nothing was tried on the `Stop` hook beyond counting its lines.
- `git commit` with a refused file ran only in the temporary-repository test.
