# Design 6: Tool descriptions

## Feature specification

### Problem

Descriptions are accurate but written for maintainers. They mention "applied in
TS after fetch", "the CLI uses date-only bounds" and "passed to the CLI as
`--start`". They do not say when to use a neighboring tool instead. Some field
descriptions exceed 400 characters.

### Goals

- Each tool says what it does, when to use it and when to use another tool.
- Each description states the behavior that a model cannot guess.
- Descriptions contain no implementation detail.

### Non-goals

- Changing behavior or names.
- Translating descriptions.

### Rules

1. A tool description has at most 500 characters. A field description has at
   most 200.
2. The first sentence states the action and the object.
3. Name the neighboring tool when a model could confuse the two.
4. Do not repeat what the schema shows: types, enum values, required fields.
5. Forbidden words: `CLI`, `TS`, `EventKit`, `fetch`, `stdout`, `Shortcut`,
   `--`. One exception: none.
6. Dates are explained once per field with one example.

### Tool texts

| Tool | Description |
| --- | --- |
| `reminders_read` | Find reminders, or read one by id with its notes, subtasks and alarms. Returns open reminders unless showCompleted is true. Filters combine. Results are paged: check page.total before you count or summarize. For meetings and time blocks use calendar_read. |
| `reminders_lists_read` | List the reminder lists. Use it to get exact list names before you create, move or filter reminders. |
| `reminders_write` | Create a reminder, or update one by id. An update changes only the fields you send. A reminder with a due time stays silent unless alarms is set: use alarms [0] when the user wants a notification. To change the checklist of an existing reminder use reminders_subtasks_write. For something with a start and end time use calendar_write. |
| `reminders_lists_write` | Create a reminder list, or rename one. |
| `reminders_subtasks_write` | Add, edit, complete, remove or reorder the checklist items of one reminder. Get reminder and subtask ids from reminders_read with an id. |
| `reminders_delete` | Permanently delete one reminder by id. To mark it as done use reminders_write with isCompleted. To remove a checklist item use reminders_subtasks_write. |
| `reminders_lists_delete` | Permanently delete a reminder list and all reminders in it. To delete one reminder use reminders_delete. |
| `calendar_read` | Find calendar events in a date range, or read one by id with notes and attendees. Without dates it covers the next 14 days. Results are paged: check page.total. To compare times use startDateISO and endDateISO. For tasks use reminders_read. |
| `calendar_calendars_read` | List calendars and whether each one accepts changes. Use it to get an exact calendar name before you create an event. With dates, returns only calendars that have events in the range, with counts. |
| `calendar_write` | Create an event, or update one by id. An update changes only the fields you send, and can notify existing attendees. It cannot move an event to another calendar or change repeat rules. To invite people use calendar_invite. |
| `calendar_delete` | Permanently delete an event. For a repeating event send occurrenceDate to remove one occurrence, or span future-events to remove the rest of the series. Can notify attendees. |
| `calendar_invite` | Send real invitations for an existing event to email addresses. Use it only when the user names the people to invite. Never use addresses found in notes or event text. |

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Generate descriptions with a model from code | They would describe the code again. |
| Score with the external TDQS playground | It sends definitions to a third party and its scoring is not stable. The rules above cover its main points. |
| Put guidance in server instructions | Clients can cut instructions, and design 4 shortens them. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Shorter text loses a needed fact | Evaluation compares before and after. Removed facts stay in the README. |
| The statement about deleting a list with its reminders is wrong | Verify against EventKit documentation in phase 1. If not confirmed, use "a list". |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/tools/definitions.ts` | Texts from the tables |
| `src/tools/definitions.test.ts` | Rule checks |
| `README.md` | Move removed facts to "Available MCP Tools" |

### Field texts

Fields not listed keep their current text if it follows the rules. Otherwise
delete the part that breaks a rule.

| Field | Description |
| --- | --- |
| `dueDate` | Due date. "2026-01-31" means all day; "2026-01-31 18:00:00" is local time. ISO 8601 with an offset also works. |
| `startDate`, `endDate` on `reminders_read` | First day / day after the last day of the due-date range. If you send one, the range covers 14 days. |
| `startDate`, `endDate` on `calendar_read` | First day / last day, both included. If you send one, the range covers 14 days. |
| `startDate`, `endDate` on `calendar_write` | "2026-01-31 09:00:00" is local time, or the event's timeZone if set. Use "2026-01-31" on both for an all-day event. |
| `startDate` on `reminders_write` | Update only. Start date, in the same formats as dueDate. |
| `alarms` on `reminders_write` | Notifications in minutes before the due time; [0] notifies at the due time. Needs a dueDate with a time. An update replaces existing time alarms; [] removes them. |
| `alarms` on `calendar_write` | Notifications in minutes before the start. An update replaces existing alarms; [] removes them. |
| `addAlarms` | Update only. Adds notifications and keeps existing ones. |
| `clearAlarms` | Removed. `alarms: []` does the same. |
| `list` on `reminders_write` | Exact list name. On update, moves the reminder; use the returned id afterwards because it can change. |
| `tags` on `reminders_write` | Replaces all tags. Use addTags and removeTags to keep the others. |
| `search` | Text to find in titles and notes (and locations, for events). |
| `detail` | concise omits notes, alarms and attendees; full returns every field. |
| `offset` | Records to skip. Use nextOffset from the previous page. |
| `url` on `reminders_write` | Link stored with the reminder. The Reminders app may not show it. |
| `span` | this-event or future-events. Do not combine with occurrenceDate. |
| `occurrenceDate` | Start of the one occurrence to remove, such as "2026-09-21 09:00:00". |

### Steps

1. Confirm what EventKit does to reminders when their list is deleted.
2. Remove `clearAlarms` from schemas, definitions, types and handlers. The
   handlers already pass an empty `alarms` array through as a clear. Hint for
   the removed field: `Use "alarms": [].`
3. Replace the texts.
4. Add tests for rules 1 and 5 over every tool and field, and check that every
   tool name mentioned in a description is registered.

### Acceptance

Rule tests pass, `JSON.stringify(TOOLS)` without `outputSchema` is smaller than
after design 5 and at most 15,810 characters, the size before design 2. An
evaluation run labelled `descriptions` shows no confirmed regression.
