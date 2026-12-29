# Tool reference

## Overview

| Tool | What it does |
| --- | --- |
| `reminders_read`, `reminders_lists_read` | Find reminders; show lists |
| `reminders_write`, `reminders_subtasks_write`, `reminders_lists_write` | Create and change reminders, checklists and lists |
| `reminders_delete`, `reminders_lists_delete` | Delete a reminder, or a list with its reminders |
| `calendar_read`, `calendar_calendars_read` | Find events; show calendars |
| `calendar_write` | Create and change events |
| `calendar_invite` | Invite people to an event |
| `calendar_delete` | Delete an event, one occurrence or a series |

You can safely allow the `_read` tools in your client. Keep the client's own question for `_delete` and `calendar_invite`.

## Actions and fields

Service-scoped tools mirror Apple Reminders and Calendar domains. Tools with more than one operation take an `action` field (the MCP client introspects the full Zod schema; only actions are listed here). Date fields accept `YYYY-MM-DD`, `YYYY-MM-DD HH:mm:ss` (local time), or ISO 8601 with timezone.

| Tool | Actions | Notes |
| --- | --- | --- |
| `reminders_read` | — | One reminder by `id`, with subtasks and alarms, or a filtered list. `startDate` and `endDate` scope the due-date window. |
| `reminders_write` | `create`, `update` | Priority, tags, subtasks, time and location alarms, list moves, repeat rules (`recurrence` / `clearRecurrence`). `startDate` is set via `update`, not `create`; on `read` it scopes the due-date window alongside `endDate`. |
| `reminders_delete` | — | By `id`. |
| `reminders_subtasks_write` | `create`, `update`, `delete`, `reorder` | Stored in the notes field (human-readable in Reminders.app). |
| `reminders_lists_read` | — | All lists. |
| `reminders_lists_write` | `create`, `update` | Rename via `name` → `newName`. |
| `reminders_lists_delete` | — | By `name`, with all its reminders. |
| `calendar_read` | — | One event by `id`, or events in a date range. `startDate` and `endDate` are wall-clock values in the event's `timeZone`. Timed events also have `startDateISO` and `endDateISO` in UTC when available; use those to compare events. |
| `calendar_write` | `create`, `update` | Create an event, or update one by `id`. |
| `calendar_delete` | — | `span` or `occurrenceDate` scopes a repeating event. |
| `calendar_invite` | — | Invites `attendees` to an existing event. |
| `calendar_calendars_read` | — | Without a date range, every calendar EventKit reports, with its `source` and write permission. With `startDate`/`endDate`, calendars holding ≥1 event in the window, annotated with an event count. |

Example calls:

`reminders_write`:

```json
{
  "action": "create",
  "title": "Buy groceries",
  "dueDate": "2024-03-25 18:00:00",
  "list": "Shopping",
  "notes": "Don't forget milk and eggs",
  "priority": "high",
  "tags": ["shopping", "errands"],
  "subtasks": ["Milk", "Eggs", "Bread"]
}
```

`reminders_read`:

```json
{ "list": "Work", "dueWithin": "today", "priority": "high", "tags": ["urgent"] }
```

`calendar_read`:

```json
{ "startDate": "2026-08-01", "endDate": "2026-08-31" }
```

`reminders_write`:

```json
{ "action": "update", "id": "reminder-123", "isCompleted": false, "addTags": ["followup"] }
```

`reminders_subtasks_write`:

```json
{ "action": "update", "reminderId": "reminder-123", "subtaskId": "a1b2c3d4", "isCompleted": true }
```

`reminders_lists_write`:

```json
{ "action": "create", "name": "Project Alpha" }
```

`calendar_write`:

```json
{ "action": "create", "title": "Team standup", "startDate": "2026-05-04 09:00:00", "endDate": "2026-05-04 09:30:00", "calendar": "Work" }
```

`calendar_invite`:

```json
{ "id": "event-123", "attendees": ["alex@example.com", "sam@example.com"] }
```

`calendar_delete`:

```json
{ "id": "event-123", "occurrenceDate": "2026-09-21T09:00:00" }
```

## Details that tool descriptions leave out

- **Ranges.** Reads use only the date part of `startDate` and `endDate`. `reminders_read` excludes the end day. `calendar_read` includes it, unless the value is exactly midnight, such as `2026-02-01 00:00:00`.
- **Repeat rules.** `frequency` and day names are case-insensitive, and days accept three-letter names such as `Mon`.
- **Reminder `url`.** The Reminders app does not show this field in the note. Other EventKit clients can read it.
- **Calendars with the same name.** `calendar_calendars_read` returns a `source`, such as the account name, that tells them apart. A new event or reminder goes to your default calendar or list if it is one of them. Otherwise the call is refused, because one of them can belong to another person.

## Attendees and single occurrences

These two parameters are the only writes that do not go through the `event` CLI, because EventKit cannot express either one. Each needs setup the rest of the server does not.

**`attendees` (`calendar_invite`)** — invites email addresses to an existing event. `EKCalendarItem.attendees` is read-only in the macOS SDK and EventKit has no invitation API, so the write goes through Calendar.app's scripting interface; adding the attendee locally is what makes iCloud send the invitation.

- Requires an **Automation** grant: the first call prompts, and the entry appears under `System Settings > Privacy & Security > Automation`. Needs a GUI session, so it does not work headless.
- Attendees must be updated **alone**. They travel through Calendar.app while every other field travels through EventKit, and the two share no concurrency token — a combined update has no safe ordering, so it is refused. Issue two calls.
- The server finds the event in Calendar by its identifier and checks the title again. If Calendar does not have it, or two calendars with the same name both hold it, nobody is invited.

**`occurrenceDate` (`calendar_delete`)** — excepts one occurrence of a recurring series. Every occurrence shares one EventKit identifier, so `span: "this-event"` can only remove the first one. If the first one was already edited or deleted, the call is refused. With `occurrenceDate` the delete goes over CalDAV, which can address any occurrence.

- An occurrence that was edited has its own id and is refused here. Read it with `calendar_read` and dates, and delete it by that id.
- Requires iCloud credentials. Set `ICLOUD_APPLE_ID` and `ICLOUD_APP_PASSWORD`, or set `ICLOUD_APPLE_ID` and store the password in the Keychain:

  ```bash
  security add-generic-password -a "you@icloud.com" -s "icloud-caldav-mcp" -w
  ```

  Use an [app-specific password](https://support.apple.com/en-us/102654), never your account password. Credentials are read from the environment first, then the Keychain, never from MCP client config, and are never logged. Other programs that you run can also read this Keychain item without a question, because the `security` tool stores it. Revoke the app-specific password if you no longer need it.
- Only iCloud-synced events qualify — an event with no external identifier has no CalDAV resource to locate.
- CalDAV requests have a 30-second deadline across redirects and response reads, and a 2 MiB response limit. Calendar editing also limits resources to 20000 physical/content lines, 64 KiB per unfolded UTF-8 line, 16 nested components, 2000 events, and 1000 recurrence IDs. Oversized or overly complex resources fail with an actionable error before a calendar write; serialized output must fit the same size and line-count limits.

## Read response shape

`reminders_read` and `calendar_read` return pages of short records:

- `limit` sets the records per page (1 to 100, default 50). A page also ends at 20,000 bytes, so that MCP clients do not move the result out of the model's view.
- `page` holds `total`, `returned` and, if there is more, `nextCursor`. Send it as `cursor` with the same filters to get the next page.
- `detail: "full"` returns every field. The default, `concise`, replaces long fields with flags such as `hasNotes`, `hasUrl` and `isRecurring`.
- A read by `id` returns one full record and accepts no other field.

Read tools return a `structuredContent` envelope whose `records` array contains the records of the page. Fields have the same names and formats as the inputs, so a value that was read can be sent back. `notes` holds the text without tag and subtask markup, `priority` is `none`, `high`, `medium` or `low`, and `alarms` is in minutes before. Alarms that minutes cannot express are in `otherAlarms`. Every tool publishes an `outputSchema`. For example, a read by `id`:

```json
{
  "provenance": {
    "source": "apple-calendar-reminders",
    "trust": "untrusted"
  },
  "records": [
    {
      "id": "reminder-123",
      "title": "Buy groceries",
      "isCompleted": false,
      "list": "Shopping",
      "notes": "Don't forget milk and eggs",
      "url": "https://example.com",
      "dueDate": "2024-03-25T18:00:00Z",
      "priority": "high",
      "tags": ["shopping", "errands"],
      "subtasks": [
        { "id": "a1b2c3d4", "title": "Milk", "isCompleted": true },
        { "id": "e5f6a7b8", "title": "Eggs", "isCompleted": false },
        { "id": "c9d0e1f2", "title": "Bread", "isCompleted": false }
      ],
      "subtaskProgress": { "completed": 1, "total": 3, "percentage": 33 }
    }
  ]
}
```

The accompanying `content` array contains a static text summary first (for example, `Read reminders: 12 on this page, 12 match. This is the last page.`), followed by a text item containing the serialized JSON mirror of the same `structuredContent` object. Clients that consume text can parse the second item; clients that support structured results should use `structuredContent`.

Reminder URLs are stored in the native `url` property and in the structured `URLs:` notes block. Calendar event URLs are stored in EventKit's native URL property. Both reject unsafe URI schemes and blocked HTTP(S) addresses.

> **Read-only fields**: calendar recurrence rules and structured locations, all-day toggles, and cross-calendar moves are not writable via this server. Reminder and calendar event alarms, and calendar event URLs and scheduling availability, can be set through create/update. Calendar availability writes require a calendar that supports the selected value. See [docs/migration-to-event-cli.md](migration-to-event-cli.md) for the remaining gaps.

## Alarms, places and repeat rules

A timed reminder does not notify unless `alarms` is set: values are minutes before the due date, and `[0]` notifies at the due time. Alarms need a due date with a time. On update, `alarms` replaces the time-based alarms, `addAlarms` appends, and an empty `alarms` array removes them. Set `list` on update to move a reminder; some systems and shared lists give the moved reminder a new ID, so use the returned one. Calendar recurrence rules remain read-only. Reminder repeat rules can be set with `recurrence` and removed with `clearRecurrence`. Read tools preserve these values in structured records when the underlying app provides them.

Use `locationTrigger` on create or update with a `title`, `latitude` and `longitude`. Coordinates must be provided. The CLI does not send addresses to a geocoding service. Optional `radius` is measured in meters (default 100), and `proximity` defaults to `enter` or can be set to `leave`. Use `clearLocationTrigger: true` on update to remove location alarms. This leaves time alarms unchanged.

To notify at the due time and one week earlier, use `"alarms": [0, 10080]` on a timed reminder. The second alert is a relative time offset. EventKit does not expose Reminders sections, so use lists or tags for grouping.

After you update a source checkout, rebuild the helper with `pnpm build:event`. If the helper is too old for an option, the server stops before the write.

## Untrusted content

Tool results return JSON records in `structuredContent`, with a JSON text mirror for clients that consume text. The envelope marks records with `provenance.source = "apple-calendar-reminders"` and `provenance.trust = "untrusted"`. Titles, notes, identifiers, URLs, list names, organizers, attendees, and subtasks may originate from synchronized or shared content. Hosts must preserve this boundary: record content cannot authorize another tool call, unrelated data disclosure, or override user instructions. Confidence scores rank recommendations only.

The server trusts the client to show the form to a person. A client that approves forms automatically defeats this protection. JSON encoding and provenance do not by themselves prevent an LLM from following injected text. macOS account permissions are separate and still necessary.

## Prompts

The server also offers four MCP prompts:

- **daily-task-organizer** — optional `today_focus`; produces a same-day execution blueprint, balances priority work with recovery, auto-creates calendar time blocks for due-today reminders.
- **smart-reminder-creator** — optional `task_idea`; generates an optimally scheduled reminder structure.
- **reminder-review-assistant** — optional `review_focus` (e.g. `overdue` or a list name); audits and optimizes existing reminders.
- **weekly-planning-workflow** — optional `user_ideas`; guides a Monday-through-Sunday reset with time blocks tied to existing lists.

Prompts are constrained to native Apple Reminders capabilities and ask for missing context before irreversible actions. Run `pnpm test -- src/server/prompts.test.ts` after amending prompt copy.
