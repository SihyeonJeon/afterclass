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
- **Script:** `scripts/hooks/test-on-save.ts`. The docs do not say which field of the event holds the saved path, so the script checks `file_path`, `filePath`, `path`, `file` and `tool_input.path`. If none is present it runs the whole core suite and logs the event's keys.

### guard-trinket-capture (`PreToolUse`, matcher `write`)

- **Does:** before any write-category tool call (`fs_write`, `str_replace`, ...), blocks content that is a real-looking capture: a `trinketObject` assignment to an object (`=` followed by `{`, any whitespace) that carries at least three real lesson keys (`id`, `code`, `lang`, `name`, `lastUpdated`, ...) and has no `"__fixture": true` marker. The marker is accepted in plain, `&quot;`, `&#34;` and backslash-escaped forms. Blocking is exit code 2 with the reason on stderr.
- **Why:** the steering rule "never commit real Trinket lessons".
- **Script:** `scripts/hooks/guard-capture.ts`, tested in `tests/scripts/hooks.test.ts`.
- **Deliberate narrowing:** a bare `trinketObject =` is not enough to block. The repo already has legitimate files that mention it (the extractor's comments and error text, tiny test strings, specs). Requiring the lesson-shaped object keeps those editable. Markdown files are exempt because docs and specs describe the page shape.
- **Limits:** it only sees the text passed to the write tool. For `str_replace` that is the replacement text, not the whole file. Writes through `execute_bash` (`cat > file`, `curl -o`) are not inspected, and it is a safeguard against accidents, not a defence against deliberate evasion. The fixture-marker repository test planned in `.kiro/specs` remains the backstop for files already on disk.
- **Test authors:** build sample capture text by string concatenation (for example `"trinket" + "Object = "`), as `tests/scripts/hooks.test.ts` does, so the test file itself is not blocked.

### typecheck-on-stop (`Stop`)

- **Does:** runs `npm run typecheck` and prints one line: `typecheck: PASS` or `typecheck: FAIL (n errors)`. Always exits 0.
- **Why:** end-of-turn check that the agent left the tree type-correct.
- **Script:** `scripts/hooks/typecheck-on-stop.ts`.

## What was observed (Kiro CLI 3.8.1, 3 December 2026)

Hook files created mid-session were picked up by the same running session without a restart.

| Hook | Observed |
| --- | --- |
| `guard-trinket-capture` | Fired on every `fs_write` and `str_replace` in the setup session. It blocked an `fs_write` of an unmarked capture; the file was not created (`tests/fixtures/` still does not exist). It also fired in a nested `kiro-cli chat --no-interactive --trust-workspace --trust-all-tools` session (allowed a harmless probe file). |
| `test-core-on-save` | Fired after each `str_replace` of `core/src/fidelity.ts` and ran `tests/core/fidelity.test.ts` (21 tests passed). It did not fire for a write to `tests/scripts/hooks.test.ts` or to the root-level probe file, which is correct because neither matches the matcher. The no-mapping fallback (whole core suite) was exercised only by unit tests, not by a live trigger. |
| `typecheck-on-stop` | A nested non-interactive session that wrote a file logged `typecheck-on-stop Stop typecheck: PASS` when it finished. A nested non-interactive session that answered "ok" without using any tool logged no Stop line. The cause was not investigated; do not assume Stop fires on tool-less turns in non-interactive mode. Whether it fires at the end of the setup session itself cannot be seen from inside that session; check the log. |

The log lines for these events are in `.kiro/hooks/hook-runs.log`. The probe and the blocked-write attempt left no files behind.

## Maintaining

- Edit hooks in `.kiro/hooks/repo-hooks.json`; set `"enabled": false` to switch one off.
- `npm test` covers the scripts (`tests/scripts/hooks.test.ts`). It does not exercise the hook wiring itself; check `hook-runs.log` for that.
- The log grows by a line per write, since the guard logs allowed writes too. Trim it by hand if it gets unwieldy.

## Later observation (session of 3 December 2026 that added requirements 32 to 36)

`hook-runs.log` gained one line in that session: the guard allowed an `fs_write` of `docs/kiro-usage.md`. The session
made its other edits with shell commands and Python scripts. A `PreToolUse` hook with matcher `write` does not see
those, and a shell write is not a `PostFileSave` event, so `test-core-on-save` never ran in that session. The three
nested `kiro-cli chat --no-interactive --trust-workspace` sessions (the agents in `.kiro/agents/`) logged no hook line;
they ran shell commands and read tools only. Whether a shell write could be made to trigger the hooks was not tried.
