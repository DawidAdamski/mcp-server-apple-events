# Design 4: Bounded responses

## Feature specification

### Problem

`reminders_read` without filters returns every open reminder with every field.
`calendar_read` returns every event in the window. Notes can hold 20,000
characters each. Claude Code limits a tool response to 25,000 tokens by
default, so a large result is cut or rejected without telling the model how to
continue. The server also repeats every tool description in its `instructions`,
which clients already receive from `tools/list`.

### Goals

- Every read has a predictable maximum size.
- The model can tell that more records exist and how to get them.
- Default results carry the fields needed to answer or to choose a record.

### Non-goals

- Reducing what the `event` CLI transfers to the server. That needs a Swift
  change.
- Stable snapshots across pages. The store can change between calls.

### Behavior

`reminders_read` and `calendar_read` accept:

| Field | Type | Default | Meaning |
| --- | --- | --- | --- |
| `limit` | integer 1 to 200 | 50 | Maximum records |
| `offset` | integer from 0 | 0 | Records to skip |
| `detail` | `concise` or `full` | `concise` | Fields per record |

A read by `id` always returns one full record. Combining `id` with any other
field is an error.

Every read returns `page` next to `records`:

```json
{ "page": { "total": 312, "returned": 50, "offset": 0, "nextOffset": 50 } }
```

`nextOffset` is absent on the last page. The trusted text summary says the same:
`Read reminders: 1-50 of 312. Continue with offset 50, or narrow with a filter.`

Concise records:

| Record | Fields |
| --- | --- |
| Reminder | `id`, `title`, `list`, `isCompleted`, and when set: `dueDate`, `priority`, `tags`, `subtaskProgress`, `hasNotes: true`, `isRecurring: true` |
| Event | `id`, `title`, `calendar`, `startDate`, `endDate`, `isAllDay`, and when set: `timeZone`, `startDateISO`, `endDateISO`, `location`, `hasNotes: true`, `isRecurring: true`, `attendeeCount` |

`hasNotes` tells the model that reading by ID gives more. Search still matches
full notes.

Besides `limit`, serialized `records` stop at 40,000 characters. The page ends
before the record that would exceed the budget, and `nextOffset` points to it.
A page always holds at least one record, so progress is guaranteed.

Order is fixed so that offsets are meaningful: reminders by due date with
undated last, then title, then ID; events by start, then title, then ID.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Opaque cursor | Needs server state or an encoded position. The full collection is read on every call, so an offset is equally exact. |
| `full` as default | The common tasks need a title, a date and a list. |
| Truncate long notes inside records | Partial notes look complete. `hasNotes` is explicit. |
| Drop the JSON text copy of `structuredContent` | The MCP specification asks for it for older clients. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| The model counts records on one page and reports it as the total | `page.total` and the summary state the total. The `list-filter` task covers it. |
| A page shifts when data changes between calls | Documented in the field description. |
| 40,000 characters exceed 25,000 tokens in some scripts, or a client counts both copies | The constant is in one place. The evaluation reports result size. |
| One record larger than the budget | Returned alone. Notes written through this server are at most 20,000 characters. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/utils/constants.ts` | `RESPONSE = { DEFAULT_LIMIT: 50, MAX_LIMIT: 200, MAX_RECORD_CHARS: 40_000 }` |
| `src/tools/pagination.ts` | New. `sortReminders`, `sortEvents`, `paginate` |
| `src/tools/projections.ts` | New. `conciseReminder`, `conciseEvent` |
| `src/tools/handlers/shared.ts` | `createStructuredToolResult` accepts an optional `page` |
| `src/tools/handlers/reminderHandlers.ts`, `calendarHandlers.ts` | Sort, project, paginate |
| `src/validation/schemas.ts`, `src/tools/definitions.ts` | Three fields on both read tools |
| `src/server/server.ts` | Shorter instructions |
| Matching `*.test.ts` files, `README.md`, `features/structured-tool-results.feature` | Tests and docs |

### Phase 1: pagination

1. `paginate(records, { offset, limit })` works on already projected records.
   It returns `{ records, page }` and applies both limits. Size is
   `JSON.stringify(record).length` summed over records.
2. Sorting compares `dueDate` and `startDateISO ?? startDate` as strings, then
   `title` with `localeCompare`, then `id`. Records without a due date sort
   last.
3. An `offset` at or beyond `total` returns no records, no `nextOffset` and the
   summary `No records at offset N; total is M.`
4. When `id` is present, reject other fields in `superRefine` with
   `Read by id takes no other fields.` `showCompleted` therefore loses its Zod
   default; the handler applies `false`.

### Phase 2: projections

1. Projections build new objects from an allowlist. Unset fields are omitted.
2. `priority` is omitted when 0. `attendeeCount` is omitted when there are no
   attendees.
3. Unreadable encrypted records in network mode keep
   `notes: '[Encrypted data unavailable]'`; concise output shows
   `hasNotes: true`.

### Phase 3: instructions

Replace `buildServerInstructions` content with, in this order: the untrusted
data sentence, the active confirmation mode, the backend sentence (local or
network), and the permission dialog or inferred calendars sentence. Remove the
tool and prompt lists. Safety text comes first because some clients cut long
instructions.

### Test plan

- `paginate`: empty input, exact fit, limit reached, character budget reached,
  single oversized record, offset past the end.
- Walking pages by `nextOffset` over 300 records returns each ID once.
- Sorting is stable for equal dates and puts undated reminders last.
- Projections never include `notes`, `url`, `attendees` or `alarms`.
- `id` with `limit` is a validation error.
- `getInstructions()` contains no tool description and starts with the
  untrusted data sentence.

### Acceptance

An unfiltered read of the 300-record fixture is at most 41,000 characters in
`records`. The median result size for `list-filter` and `overdue` falls, and an
evaluation run labelled `bounded` shows no confirmed regression.
