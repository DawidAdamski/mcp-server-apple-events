# Design 5: Output contract and field names

Depends on designs [2](02-tool-split-and-annotations.md),
[3](03-strict-input-schemas.md) and [4](04-bounded-responses.md).

## Feature specification

### Problem

A model reads a record and then writes it back. Today the names and formats
differ between the two directions:

| Meaning | Input | Output |
| --- | --- | --- |
| Notes | `note` | `notes`, with tag markup, and subtask markup that input rejects |
| Completed | `completed` | `isCompleted` |
| List | `targetList`, `filterList` | `list` |
| Calendar | `targetCalendar`, `filterCalendar` | `calendar` |
| Time zone | `timezone` | `timeZone` |
| Priority | number on write, word on read filter | number |
| Alarms | minutes before, positive | `relativeOffset` in seconds, negative |

A write also returns less than a read. A written reminder lacks the parsed `tags`
and `subtasks`. A written event lacks `startDateISO` and `endDateISO`. Both can
contain `null`. No tool publishes an `outputSchema`.

The priority filter matches only 1, 5 and 9. EventKit treats 1 to 4 as high and
6 to 9 as low, so a reminder with priority 2 matches no filter.

### Goals

- One name and one format per concept, in both directions, with the exceptions
  listed under Non-goals.
- A create or update returns the same record shape as a read by `id`.
- Every tool publishes an `outputSchema`, and results conform to it.

### Non-goals

- Changing repository types, which mirror the CLI.
- Making these symmetric:
  - `recurrence` replaces the one supported rule, while `recurrenceRules` can
    hold rules that this server cannot write.
  - `subtasks` on create takes titles; output adds IDs and completion.
  - List tools take `name` and `newName` but return `title`.
  - `attendees` takes email addresses; output has names and replies.
- Moving an event to another calendar. `calendar` on an update stays an error
  that explains this, even when the value is unchanged.

### Canonical names

| Concept | Name | Format |
| --- | --- | --- |
| Notes | `notes` | text without tag and subtask markup |
| Completed (reminder and subtask) | `isCompleted` | boolean |
| List, as filter and destination | `list` | name |
| Calendar, as filter and destination | `calendar` | title |
| Time zone | `timeZone` | IANA name |
| Priority | `priority` | `none`, `high`, `medium`, `low` |
| Tag filter | `tags` | must match all |
| Recurring filter | `isRecurring` | `true` only |
| Location filter | `hasLocationTrigger` | `true` only |
| Alarms | `alarms` | minutes before, integers from 0 |
| Other alarms | `otherAlarms` | current alarm objects, output only |

`clearAlarms` is removed because `alarms: []` does the same. All other names stay.

### Results by tool

Every result has `provenance` and `records`. Paged reads add `page`.

| Tool | Record | Required keys |
| --- | --- | --- |
| `reminders_read` | Reminder, concise or full | `id`, `title`, `list`, `isCompleted` |
| `reminders_write` | Reminder, full | the same |
| `reminders_delete` | `{ id }` | `id` |
| `reminders_lists_read`, `reminders_lists_write` | List | `id`, `title` |
| `reminders_lists_delete` | `{ name }` | `name` |
| `reminders_subtasks_write` | `{ reminderId, subtaskId, title, isCompleted }` for create and update; `{ reminderId, subtaskId }` for delete; `{ reminderId, order }` for reorder | `reminderId` |
| `calendar_read` | Event, concise or full | `id`, `title`, `calendar`, `startDate`, `endDate`, `isAllDay` |
| `calendar_write` | Event, full | the same |
| `calendar_delete` | `{ id }`, plus `occurrenceDate` when one occurrence was removed | `id` |
| `calendar_calendars_read` | Calendar | `id`, `title` |
| `calendar_invite` | `{ id, title, invited }`, where `invited` repeats the addresses | all three |

`calendar_invite` no longer returns the event. The server reads the event before
it sends the invitation, so that copy does not show the new attendees.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Rename outputs to match inputs | `isCompleted` and `timeZone` follow EventKit and are clearer. |
| Keep numeric priority | A model must remember that 1 is higher than 9. |
| Hide alarms that minutes cannot express | An alarm at a fixed time would still fire. |
| Refuse `alarms` when `otherAlarms` exist | "Remove all alarms" would need a separate field again. |
| Closed output schemas (`additionalProperties: false`) | A new CLI field would make the client reject the result of a write that has already happened. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Sending `alarms` back also removes `otherAlarms`: the time alarms of a reminder, or all of an event | The `alarms` description says so. Omitting `alarms` keeps both. |
| A result fails client validation after the write has happened | Required keys are few, enums in output are open strings, and `null` is removed in one place. Tests validate every result shape. |
| Writing priority back changes a stored 2 to 1 | Only when the caller sends `priority`. |
| Output schemas add context in clients that show them to the model | They list types without descriptions. |

### Architecture

Repositories and filters keep working on the current domain types. Conversion
happens at the tool boundary only: `src/tools/records.ts` builds every returned
reminder and event, and handlers turn input names and priority words into
repository parameters. Subtask and tag handling therefore still sees the raw
notes.

## Implementation plan

### Files

| Path | Change | Phase |
| --- | --- | --- |
| `src/utils/priority.ts`, `src/utils/priority.test.ts` | New. `toPriorityName`, `toPriorityNumber` | 1 |
| `src/utils/dateFiltering.ts`, `src/utils/dateFiltering.test.ts` | Both priority filters use `toPriorityName(priority) === filter`; delete `PRIORITY_FILTER_MAP` | 1 |
| `src/utils/helpers.ts`, `src/utils/helpers.test.ts` | Add `dropNulls`; remove `clearAlarms` | 1, 2 |
| `src/types/repository.ts`, `src/utils/reminderRepository.ts`, `src/utils/calendarRepository.ts`, `src/utils/httpReminderRepository.ts`, `src/utils/httpCalendarRepository.ts` and their tests | The four create and update methods return the mapped domain types; remove `clearAlarms` | 1, 2 |
| `src/tools/records.ts`, `src/tools/records.test.ts` | Add `fullReminder`, `fullEvent`, `splitAlarms`; `priority` becomes a word | 1 |
| `src/tools/handlers/shared.ts` | `createStructuredToolResult` calls `dropNulls` | 1 |
| `src/tools/handlers/reminderHandlers.ts`, `calendarHandlers.ts`, `subtaskHandlers.ts` in the same folder | Result shapes; new input names | 1, 2 |
| `src/validation/schemas.ts`, `src/tools/definitions.ts`, `src/tools/describe.ts` | New input names | 2 |
| `src/tools/outputSchemas.ts`, `src/tools/outputSchemas.test.ts` | New | 3 |
| `src/tools/definitions.ts` | `outputSchema` per tool | 3 |
| `src/validation/schemas.test.ts`, `src/tools/definitions.test.ts`, `src/tools/handlers.test.ts`, `src/tools/index.test.ts`, `src/tools/describe.test.ts`, `src/tools/reminders_subtasks.test.ts`, `src/server/writeConfirmation.test.ts`, `src/e2e.test.ts`, `evals/fixture.test.mjs` | New names and shapes | 2 |
| `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `docs/migration-to-event-cli.md`, `CHANGELOG.md` | New names; migration table | 2 |

Evaluation checks read stored records, so `evals/tasks.mjs` does not change.

### Phase 1: output

1. `toPriorityName`: 1 to 4 is `high`, 5 `medium`, 6 to 9 `low`, anything else
   `none`. `toPriorityNumber`: `none` 0, `high` 1, `medium` 5, `low` 9.
2. `fullReminder` and `fullEvent` copy the domain record and change only
   `notes`, `priority` and `alarms`. For a reminder, `notes` is
   `stripTags(stripSubtasks(notes))`, omitted when empty.
3. `conciseReminder` omits `priority` when it is `none`. Full records always
   have it.
4. `splitAlarms(alarms, promoted?)` returns `{ alarms?, otherAlarms? }`:
   - Leave out the alarm that a reminder already shows as `locationTrigger`.
     That is its first location alarm. Events pass nothing here.
   - Leave out an alarm that cannot fire: it has no offset, no fixed time, and
     no location or the proximity `none`.
   - An alarm goes to `alarms` when its `alarmType` is absent or `display`, it
     has only a `relativeOffset`, and that is zero or a negative whole number of
     minutes. The list is unique and ascending.
   - Everything else goes to `otherAlarms` unchanged.
   - Empty lists are omitted.
5. `dropNulls` removes `null` and `undefined` at every level. An array drops its
   `null` items. `nullToUndefined` stays, because repositories use it for typing.

### Phase 2: input

| Tool | Old name | New name and type |
| --- | --- | --- |
| `reminders_read` | `filterList` | `list`: string |
| `reminders_read` | `filterPriority` | `priority`: word |
| `reminders_read` | `filterTags` | `tags`: string array |
| `reminders_read` | `filterRecurring` | `isRecurring`: literal `true` |
| `reminders_read` | `filterLocationBased` | `hasLocationTrigger`: literal `true` |
| `reminders_write` | `targetList`, `note`, `completed` | `list`, `notes`, `isCompleted` |
| `reminders_write` | `priority`: number | `priority`: word |
| `reminders_write`, `calendar_write` | `clearAlarms` | removed |
| `reminders_subtasks_write` | `completed` | `isCompleted` |
| `calendar_read` | `filterCalendar` | `calendar`: string |
| `calendar_write` | `targetCalendar`, `note`, `timezone` | `calendar`, `notes`, `timeZone` |

- Repository parameters keep their names, except for the removed `clearAlarms`.
- The create and update handlers call `toPriorityNumber` when `priority` is set.
- Messages that quote an old name use the new one: `Provide a nonblank list or
  omit it.` and `Choose only one of alarms or addAlarms.`
- An old name fails as an unknown field, and the error lists the allowed fields.

### Phase 3: output schemas

Build each schema from the table "Results by tool". `provenance.source` and
`provenance.trust` are constants. `page` is optional, because a read by `id` has
none. Known optional fields are listed with their types. Extra fields are
allowed.

### Test plan

- Reminder round trip: read by `id` a reminder with tags, subtasks, a time alarm
  and a fixed-time alarm. Send `title`, `notes`, `priority`, `list`,
  `isCompleted` and `tags` back. The CLI arguments express the stored values, and
  the subtasks survive.
- Event round trip: `title`, `notes`, `location`, `timeZone`, `availability` and
  `alarms`.
- Sending `alarms` back clears a fixed-time alarm, as documented.
- `splitAlarms`: zero, negative minutes, positive offset, 90 seconds, fixed time,
  `email` type, a location alarm on an event, two on a reminder, proximity
  `none`.
- Priority 2 matches `high`; 7 matches `low`.
- Through an SDK client on `InMemoryTransport`: call `listTools()` first, because
  the client validates only the schemas it has cached. Check that all twelve
  tools have an `outputSchema`. Then call every action and every result shape,
  with fixtures that hold `null` in every nullable field, and check that
  `isError` is not true. One deliberately wrong result must be rejected.
- The keys of every `inputSchema.properties` contain no old name from the table.

### Acceptance

All tests pass, and an evaluation run labelled `contract` shows no confirmed
regression against `evals/baseline.json`.
