# Design 5: Output contract and field names

## Feature specification

### Problem

A model reads a record, then writes it back. Today the names differ between the
two directions:

| Meaning | Input | Output |
| --- | --- | --- |
| Notes | `note` | `notes` |
| Completed | `completed` | `isCompleted` |
| List | `targetList`, `filterList` | `list` |
| Calendar | `targetCalendar`, `filterCalendar` | `calendar` |
| Time zone | `timezone` | `timeZone` |
| Priority | number on write, word on read filter | number |
| Alarms | minutes before, positive | `relativeOffset` in seconds, negative |

Create and update also return the raw CLI record, with `null` values and
without the parsed `tags` and `subtasks` that a read returns. No tool publishes
an `outputSchema`.

The priority filter matches only 1, 5 and 9. EventKit treats 1 to 4 as high and
6 to 9 as low, so a reminder with priority 2 matches no filter.

### Goals

- One name and one format per concept, in both directions.
- A write returns the same record shape as a read by ID.
- Every tool publishes an `outputSchema`, and results conform to it.

### Non-goals

- Changing the repository layer's JSON types, which mirror the CLI.
- Making recurrence symmetric. Input `recurrence` replaces the single supported
  rule. Output `recurrenceRules` can hold rules that this server cannot write.

### Canonical names

| Concept | Name | Format |
| --- | --- | --- |
| Notes | `notes` | string |
| Completed (reminder and subtask) | `isCompleted` | boolean |
| List, as filter and destination | `list` | name |
| Calendar, as filter and destination | `calendar` | title |
| Time zone | `timeZone` | IANA name |
| Priority | `priority` | `none`, `high`, `medium`, `low` |
| Tag filter | `tags` | must match all |
| Recurring filter | `isRecurring` | `true` only |
| Location filter | `hasLocationTrigger` | `true` only |
| Alarms | `alarms` | minutes before, integers from 0 |
| Alarms that minutes cannot express | `otherAlarms` | current alarm objects, read only |
| New list name | `newName` | unchanged |

The `filter` prefix is no longer needed because read tools take only filters.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Rename outputs to match inputs | `isCompleted` and `timeZone` follow EventKit and are clearer than `completed`. |
| Keep numeric priority | A model must remember that 1 is higher than 9. |
| Omit alarms that minutes cannot express | Hides an absolute-time alarm that will still fire. |
| Strict `additionalProperties: false` in output schemas | A new CLI field would make the client reject the whole result. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A `null` in a result fails client validation and loses the read | All results pass through one mapper that drops `null`. Tests validate every handler result with the SDK's validator. |
| Writing priority back changes an original 2 to 1 | Only when the caller sends `priority`. An update without it leaves the stored value. |
| Output schemas add context in hosts that forward them | Schemas list only stable fields, without descriptions. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/types/index.ts` | `Reminder`, `CalendarEvent`, `Subtask` use the canonical formats; tool argument types renamed |
| `src/utils/priority.ts` | New. `toPriorityName(n)`, `toPriorityNumber(name)` |
| `src/utils/alarms.ts` | New. `splitAlarms(alarms)` |
| `src/utils/reminderRepository.ts` | `mapReminder` uses both; create and update return `Reminder` |
| `src/utils/calendarRepository.ts` | `mapEvent` uses `splitAlarms`; create and update return `CalendarEvent` |
| `src/utils/httpReminderRepository.ts`, `httpCalendarRepository.ts` | Same return types |
| `src/types/repository.ts` | Return types of the four write methods |
| `src/utils/dateFiltering.ts` | Priority filter compares names by range |
| `src/validation/schemas.ts`, `src/validation/fieldHints.ts` | New names; hints map old to new names |
| `src/tools/definitions.ts` | New names and `outputSchema` |
| `src/tools/outputSchemas.ts` | New. Schemas |
| `src/tools/projections.ts`, `src/tools/handlers/*.ts` | New names |
| `evals/tasks.mjs`, `evals/fixture.mjs` | Verifiers read stored records, not tool output; adjust only if a stored name changed (none should) |
| Tests, `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `docs/network-mode.md`, `features/*.feature` | New names |

### Phase 1: mapping

1. `toPriorityName`: 0 is `none`, 1 to 4 `high`, 5 `medium`, 6 to 9 `low`.
   Any other number maps to `none`.
2. `toPriorityNumber`: `none` 0, `high` 1, `medium` 5, `low` 9.
3. `splitAlarms` puts an alarm in `alarms` when it has a `relativeOffset` that
   is zero or negative and a whole number of minutes, no `absoluteDate` and no
   `locationTrigger`. Result is sorted ascending and unique. Location alarms
   are skipped, because `locationTrigger` already reports them. The rest go to
   `otherAlarms` unchanged. Empty arrays are omitted.
4. A shared `dropNulls` removes `null` and `undefined` recursively from mapped
   records.

### Phase 2: rename inputs

Rename in schemas, definitions, argument types and handlers. Repository method
parameters keep their names. Hints from design 3 now map every old name to its
new one, for example `note` to `Use "notes".`

### Phase 3: output schemas

1. Each schema is an object with `provenance` (`source` and `trust` as
   constants), `records` (array) and, on the two paged reads, `page`. Required:
   `provenance` and `records`, plus `page` where present.
2. Record schemas require only `id` and `title`, or the keys that a result
   always has. Other known fields are listed with types. Extra fields are
   allowed.
3. Delete results repeat the input: `{ id }` for reminders and events, `{ name }`
   for lists, `{ reminderId, subtaskId }` for subtasks.

### Test plan

- Round trip: read a reminder by ID, send `notes`, `priority`, `alarms`, `list`
  and `isCompleted` back unchanged, and check that the CLI arguments express
  the same values.
- `splitAlarms`: zero, negative minutes, positive offset, 90 seconds, absolute
  date, location.
- Priority 2 matches `high`; 7 matches `low`.
- Results of all twelve tools validate against their `outputSchema` through an
  SDK client on `InMemoryTransport`, using CLI fixtures that contain `null` in
  every nullable field.
- No old field name appears in `definitions.ts`.

### Acceptance

All tests pass, and an evaluation run labelled `contract` shows no confirmed
regression.
