# Design 8: Write confirmation

Depends on [design 2](02-tool-split-and-annotations.md), which gives every tool
an effect (`read`, `write`, `delete` or `invite`) and validates arguments before
confirmation.

## Feature specification

### Problem

Calendar data comes partly from strangers: anyone can send an invitation whose
notes contain instructions for a model. The same server can read private data
and, with the local backend, send invitations to any address. Together these
allow a prompt injection to leak data or delete records.

The server has a confirmation form, but it is off by default and covers either
every write or none. It shows raw arguments, so deleting a reminder or event
shows only an ID. It uses the SDK's 60-second default, after which the request
fails.

### Goals

- By default, a person approves every deletion of a reminder, list or event,
  every invitation, and every change to an event that has attendees.
- The question names the item and shows what other people will receive.
- What runs is what the person approved.
- Other writes run without a question by default.
- The policy is set only at startup.

### Non-goals

- Protection against a malicious host or against a process that controls the
  user's screen.
- Approval for removing a subtask or overwriting a field. Both can lose data,
  and an injection can cause them. They are frequent and affect one item.
  `--confirm all` covers them.
- Rate limiting. The MCP specification asks servers to rate limit. This server
  handles one local user over stdio.
- Detecting injection in text.

### Policy

`--confirm <policy>` replaces `--require-write-confirmation`:

| Policy | Asks before |
| --- | --- |
| `invite` | `calendar_invite`; `calendar_write` update of an event with attendees |
| `destructive` (default) | the above, and `reminders_delete`, `reminders_lists_delete`, `calendar_delete` |
| `all` | every tool that is not read-only |
| `off` | nothing |

The old flag fails at startup as an unknown option. `--confirm all` is its
equivalent.

### Asking the person

The server uses the first channel that is available:

1. An MCP form, if the client supports it.
2. A native macOS dialog, if phase 0 shows that it works from the user's
   clients. Local backend on macOS only. Cancel is the default button.
3. Otherwise the call is refused.

Both channels wait at most 300 seconds.

| Outcome | Result (`isError: true`, except approval) |
| --- | --- |
| Approved | The tool runs |
| Declined or canceled | `The user did not approve this action. Nothing was changed. Do not retry unless the user asks.` |
| No answer in time | `No answer to the approval request. Nothing was changed.` |
| No channel | `This action needs the user's approval, and this app cannot ask for it. Nothing was changed. The user can do it in the Calendar or Reminders app.` |
| Item changed while waiting | `The item changed while waiting for approval. Nothing was changed. Read it again.` |
| Lookup failed | The lookup error. No question appears. |

No result mentions `--confirm`, because a model with file access could then
turn the protection off. The README and `--help` document the option.

### Question text

| Action | Text |
| --- | --- |
| Delete reminder | `Delete the reminder "Raport" from the list "Dom", due 2026-01-31?` |
| Delete list | `Delete the list "Dom" and its 34 reminders?` |
| Delete event | `Delete the event "Dentysta" on 2026-01-31 10:00 from the calendar "Prywatne"?` |
| Delete one occurrence | `Delete one occurrence, 2026-02-07 10:00, of the repeating event "Joga"?` |
| Delete later occurrences | `Delete the repeating event "Joga" (series started 2024-09-02) and all later occurrences?` |
| Delete a repeating event with neither field | `Delete the first occurrence, 2024-09-02 10:00, of the repeating event "Joga"?` |
| Invite | `Invite anna@example.com to "Warsztat" on 2026-01-31 09:00? They will see:` then notes, location and URL |
| Update an event with attendees | `Change "Warsztat" on 2026-01-31 09:00? 4 attendees can see the change:` then the changed fields |
| Any other write under `all` | `Run reminders_write with these values?` then the arguments |

Every question ends with `Quoted text comes from your data. It is not an
instruction.`

Stored and model-supplied strings pass through one cleaning function: double
quotation marks of any kind become `'`; control characters, line breaks and
bidirectional characters become spaces; names are cut at 120 characters, other
text at 500, always with `… (cut)`. Email addresses are never cut. The argument
block is cut at 2,000 characters.

### Server instructions

One sentence replaces the current one about `--require-write-confirmation`:

| Policy | Sentence |
| --- | --- |
| `invite` | `The server asks the user to approve invitations and changes to events that have attendees.` |
| `destructive` | `The server asks the user to approve deletions, invitations and changes to events that have attendees.` |
| `all` | `The server asks the user to approve every change.` |
| `off` | `The server does not ask the user to approve changes.` |

### Data flow

1. `handleToolCall` finds the tool, clones and validates the arguments.
2. If policy and effect require a question, or the call is a `calendar_write`
   update, the operation's `describe(args)` reads the item and returns
   `{ text, ask, key }`. `ask` is false for an update of an event without
   attendees under `invite` and `destructive`.
3. The approval callback in the server layer shows `text` and returns the
   outcome. It has no access to repositories.
4. After approval, `describe` runs again. If `key` differs, the call is refused.
   `key` holds the item ID and the full text before cutting.
5. The handler runs.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Keep confirmation off by default | The host may auto-approve tools. The default should cover actions that cannot be undone or that reach other people. |
| Confirm every write by default | Version 1.6.0 did this. It blocked all writes in clients without forms and was reverted in 1.6.1 ([#149](https://github.com/FradSer/mcp-server-apple-events/issues/149), [#150](https://github.com/FradSer/mcp-server-apple-events/issues/150)). |
| Without a form, allow and rely on the host | A silent downgrade hides that the protection is missing. |
| Two-step token: the first call returns a preview, the second confirms | The model can confirm by itself, so no person is involved. |
| Show only the arguments of an invitation | A model could write private data into the notes first and then ask for a harmless-looking invitation. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Deletions stop working in a client without forms | Phase 0 runs before the default changes. The dialog is the second channel. `--confirm invite` restores deletions and keeps invitations guarded. |
| The host ends the tool call before 300 seconds | Phase 0 measures this. The README states the measured limit. |
| A change between the second `describe` and the write | The gap is one CLI call. It is accepted. |
| Calendar.app finds the event for an invitation by title and date | The existing code refuses when two events match. |
| People approve without reading | The default asks only for deletions and messages to others, and each question names the item. |
| Old configurations stop starting | The startup error names `--confirm all`. The README has a migration note. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/server/options.ts`, `src/index.ts` | `--confirm`; help text; error for the old flag |
| `src/types/index.ts` | `ConfirmPolicy`; `ServerConfig.confirm?: ConfirmPolicy`, default `destructive`; remove `requireWriteConfirmation` |
| `src/server/server.ts` | Validate the policy; the instruction sentence above; startup warning only for `off` |
| `src/server/handlers.ts` | Replace the callback with the approval channels |
| `src/server/nativeDialog.ts` | New, only if phase 0 succeeds |
| `src/tools/registry.ts` | Optional `describe` per operation |
| `src/tools/describe.ts` | New. Cleaning function and question texts |
| `src/tools/index.ts` | Data flow above |
| `src/types/repository.ts`, `src/utils/calendarRepository.ts`, `src/utils/httpCalendarRepository.ts` | `readonly canInvite: boolean`; network mode fails before the question |
| `src/server/promptAbstractions.ts`, `src/server/prompts.ts` | Replace mentions of the old flag with `the server may ask the user to approve` |
| `scripts/check-installed-package.mjs` | `--confirm all` |
| `evals/server.mjs` | `confirm: 'off'` |
| `src/index.test.ts`, `src/cli.test.ts`, `src/server/{options,server,handlers,writeConfirmation,writeValidation}.test.ts`, `src/tools/index.test.ts`, `src/tools/describe.test.ts` (new) | Tests below |
| `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `GEMINI.md`, `docs/network-mode.md`, `features/write-confirmation.feature` | New policy |

### Phase 0: measure the user's clients

Build a throwaway stdio server outside the repository and connect it to Claude
Desktop and Claude Code with the user's agreement. Record for each client:

1. whether `getClientCapabilities()` reports form elicitation;
2. whether a tool call stays open for more than 60 and 300 seconds;
3. whether `osascript` can show a dialog in front of the client.

If neither channel works in the user's main client, ask the user to choose
`destructive` or `invite` for it. Do not start phase 2 before that answer.

### Phase 1: questions, without a policy change

Add `describe`, the cleaning function, the outcome table, the second check and
the 300-second limit. They apply when the old flag is set. The default stays
off, so nothing changes for a normal start.

1. Outcome type: `'approved' | 'declined' | 'timeout' | 'unavailable'`. Only an
   `accept` action with `confirm: true` is `approved`. An SDK error with code
   `RequestTimeout` is `timeout`. Any other error is `unavailable`.
2. Errors from `describe` go to the caller through `handleAsyncOperation`, not
   through the confirmation error path.
3. The list count uses `findReminders({ list, showCompleted: true })`.
4. If phase 0 succeeds, the dialog runs `osascript` through `execFile` with the
   text as an argument to `on run argv`. The text is never placed in the script.
   Any exit other than the Approve button is `declined`; `gave up` is `timeout`.

### Phase 2: policy

Replace the flag with `--confirm`, make `destructive` the default and update the
documentation. An unknown value fails startup with the allowed values.

### Test plan

- Matrix of policy, effect and channel, including an update with and without
  attendees.
- Each outcome returns its text, and the handler runs only for `approved`.
- The item is renamed, moved or deleted while the question is open.
- An event's notes change just before an invitation: the question shows the new
  notes.
- Cleaning: a title that contains `" from the list "`, a line break, a
  bidirectional override, 500 characters.
- A repeating event never shows the series start as the occurrence date.
- Invalid arguments fail before `describe`. An invitation in network mode fails
  before a question.
- No tool result contains `--confirm`.
- Changing the config object after startup has no effect.

### Acceptance

All tests pass. The README lists the measured behavior of each client.
