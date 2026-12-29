# Design 7: Actionable errors

Depends on designs [2](02-tool-split-and-annotations.md) and
[3](03-strict-input-schemas.md). Implemented last, so names are those after
[design 5](05-output-contract.md).

## Feature specification

### Problem

`errorHandling.ts` shows validation errors, `CliUserError` and permission errors
in full. Everything else becomes `Failed to <operation>: System error occurred`.
A model cannot tell from that whether to retry, narrow the query or stop. After a
failed write it cannot tell whether the change happened. The same is true when a
network, CalDAV or invitation request fails.

Four other faults:

- A wrong subtask ID is the caller's mistake, but it is reported as a system
  error.
- An error counts as a permission error when its text contains words such as
  "access denied". That text can include a command line with a title or notes, so
  a note with those words can be shown in an error.
- The missing-binary message tells users to run `bin/run.cjs`, which does not
  exist. The entry point is `dist/index.js`.
- An unknown tool returns a tool result with `isError`. The MCP specification
  classifies it as a protocol error, code -32602.

### Goals

- A failure of the server's own code, its helper processes or its network
  requests says what failed and whether anything changed.
- When a change may have happened, the error says to check before a retry.
- No error shows record content or raw process output. Structured `Error:` lines
  from the `event` CLI are the exception, because they are written for the user.

### Non-goals

- Machine-readable error codes in results.
- Translating messages.
- Rewriting messages that already state a cause and a fix, or messages of the
  `event` CLI itself.

### Behavior

Two sentences describe the outcome:

- **Unchanged:** `Nothing was changed.`
- **Unknown:** `The change may have been saved. Check with a read tool before you
  retry.`

| Failure | Text after `Failed to <operation>: ` | Outcome |
| --- | --- | --- |
| The helper could not start | `the helper could not start. Tell the user to rebuild bin/event.` | Unchanged |
| The helper crashed, was stopped, or gave no readable answer | `the helper did not return a usable answer.` | Unchanged for a read command, unknown for a change |
| Any other exception | `internal error. If this was a change, check with a read tool before you retry.` | Stated in the text |

These errors have no `Failed to` prefix today and keep it that way:

| Failure | Text | Outcome |
| --- | --- | --- |
| Helper timeout | Current text without the raw output | Unchanged or unknown, by command |
| Sync request failed or timed out, or its answer is invalid | Current text | Unchanged for a pull, unknown for a push or delete |
| CalDAV request failed or timed out | Current text without `Retry the request.` | Unchanged for a read, unknown for a write |
| CalDAV conflict or failed sign-in | Current text | Unchanged |
| Calendar.app reported an error during an invitation | `Calendar did not confirm the invitation. Automation access may be missing (System Settings → Privacy & Security → Automation).` | `The invitation may have been sent. Check attendees with calendar_read before you retry.` |
| Calendar.app did not find the event, or found several | `Calendar found no matching event.` or `Calendar found several events with this title on this day.` | Unchanged |

Not-found errors from the server's own code gain a next step:

| Current text | New text |
| --- | --- |
| `List '<name>' not found.` and, in network mode, `Reminder list not found.` | Current text, then `Call reminders_lists_read for exact names. Nothing was changed.` |
| `Reminder not found.` (network mode) | `Reminder not found. Call reminders_read for current ids. Nothing was changed.` |
| `Calendar event not found or ambiguous.` (network mode) | Current text, then `Call calendar_read with dates for current ids. Nothing was changed.` |
| `Subtask with ID '<id>' not found.` | Current text, then `Call reminders_read with the reminder id for current subtask ids. Nothing was changed.` |
| `Reorder array is missing subtask ID …` | `order must list every subtask id once. Call reminders_read with the reminder id for current subtask ids. Nothing was changed.` |

The quoted name or ID is the caller's own input.

Two date messages gain an example. The format messages already have one:
`Date must be a real date, for example "2026-01-31" or "2026-01-31 18:00:00".`
The second starts with the field name instead of `Date`.

The result text is the same in every mode. In development mode, the server also
writes the original error to stderr.

### Architecture

The place that throws knows whether a change was attempted, so the outcome is
decided there and not in the handlers. This is safe because every handler makes
at most one changing call, and makes it last. A failed read before that call
therefore changed nothing.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Return the raw message | JSON parse errors quote part of the input, which can be private notes. |
| Decide the outcome from the tool's effect | A write tool that fails in its first read would claim that the change may have been saved. |
| List the available list names in the error | Stored names are untrusted content, and errors are outside the untrusted envelope. |
| Retry automatically | A write could be applied twice. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A model retries a write anyway | The instruction to check first is the last sentence. |
| A later handler makes two changing calls | A comment on `CliInternalError` states the rule. A handler test counts changing calls. |
| Detail needed for support is gone from results | Development mode writes it to stderr. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/utils/errorHandling.ts` | `CliInternalError`; `CliPermissionError` moves here; `outcomeText(changed)`; new order of checks |
| `src/utils/eventCli.ts` | Classification below; re-export `CliPermissionError`; fix `bin/run.cjs`; update the comment that quotes the old text |
| `src/utils/subtaskUtils.ts` | `CliUserError` with the new texts |
| `src/utils/reminderRepository.ts`, `src/utils/httpReminderRepository.ts` | Not-found texts |
| `src/utils/httpCalendarRepository.ts` | Not-found text; wrap encryption errors as `httpReminderRepository.ts` does |
| `src/utils/d1SyncClient.ts`, `src/utils/caldavClient.ts` | Outcome by HTTP method; turn a failed CalDAV connection into `CalDavError('CalDAV request failed.')` |
| `src/utils/appleScriptAttendees.ts` | New texts without process output or stored names; update the comment |
| `src/validation/schemas.ts` | The two `refine` messages |
| `src/tools/index.ts` | Throw `McpError(ErrorCode.InvalidParams, MESSAGES.ERROR.UNKNOWN_TOOL(name))` |
| `src/utils/errorHandling.test.ts`, `eventCli.test.ts`, `subtaskUtils.test.ts`, `reminderRepository.test.ts`, `httpReminderRepository.test.ts`, `httpCalendarRepository.test.ts`, `d1SyncClient.test.ts`, `caldavClient.test.ts`, `appleScriptAttendees.test.ts`, `icalendarExdate.test.ts` in `src/utils/`; `src/validation/schemas.test.ts`, `src/tools/index.test.ts`, `src/tools/handlers.test.ts`, `src/e2e.test.ts` | Tests below; old texts |

All changes land together.

### Steps

1. `class CliInternalError extends Error { constructor(readonly summary: string,
   readonly detail: string) }`. `summary` is shown and `detail` goes only to
   stderr in development mode.
2. `isChangingCommand(args)` is true when one of the words before the first
   option is `create`, `update` or `delete`, unless the next argument is
   `--help`.
3. `runEventCli` checks in this order:
   1. `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`: unchanged text, plus the outcome.
   2. `killed`: timeout text, plus the outcome. Remove the current sentence about
      a write that may have completed.
   3. Any other string `code`, or an exception thrown by `execFile` itself: could
      not start.
   4. stderr that starts with `Error: `: as today.
   5. Everything else, including death by signal: no usable answer.
4. `executeEventCliJson` treats blank output and unreadable JSON as no usable
   answer. `executeEventCliPlain` still accepts empty output as success, because
   deletions use it.
5. `createErrorMessage` checks the class in this order: `ValidationError` and
   `CliUserError` (text as is), `CliPermissionError` (with prefix),
   `CliInternalError` (prefix and `summary`), anything else (internal error).
   The list of permission words is deleted.
6. In `d1SyncClient.ts` and `caldavClient.ts`, methods other than `GET`,
   `PROPFIND` and `REPORT` count as a change.

### Test plan

- One test per row of the behavior tables. Rows that depend on the command are
  tested for a read and for a change.
- A write tool whose first read fails says `Nothing was changed.`
- Truncated JSON with `secret access denied`, unstructured stderr with the same
  words, and a failing command whose notes contain them: none appear in the
  result, and outside development mode none appear on stderr.
- A real permission error keeps its full text.
- `2026-02-30` as an optional and as a required date.
- An unknown tool rejects with code -32602 through an SDK client.
- The missing-binary message contains `dist/index.js` and not `run.cjs`.

### Acceptance

`grep -rn "System error" src` finds nothing. An evaluation run labelled `errors`
shows no confirmed regression.
