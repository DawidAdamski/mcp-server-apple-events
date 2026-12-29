# Apple Events MCP Server ![Version 2.0.0-alpha.0](https://img.shields.io/badge/version-2.0.0--alpha.0-blue) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

> Independent fork of [FradSer/mcp-server-apple-events](https://github.com/FradSer/mcp-server-apple-events) by Frad LEE, used under the MIT License. This fork (`apple-events-mcp`) is not published to npm. Clone it, run `pnpm install && pnpm run build:ts`, then point your client at `dist/index.js`.

[![X Follow](https://img.shields.io/twitter/follow/FradSer?style=social)](https://x.com/FradSer)

English | [简体中文](README.zh-CN.md)

A Model Context Protocol (MCP) server providing native integration with Apple Reminders and Calendar on macOS via the EventKit framework. Exposes reminders, lists, subtasks, and calendar events through a standardized interface with full CRUD operations.

The EventKit backend is the standalone [`event`](https://github.com/FradSer/event) Swift CLI, vendored as a git submodule and built into `bin/event` during `pnpm install` — no separate `brew install` required. See [docs/migration-to-event-cli.md](docs/migration-to-event-cli.md) for the v1.5.0 backend swap and the list of write fields not yet exposed by `event`.

For access to the most recent synchronized snapshot on Linux or another Mac, see [experimental network mode](docs/network-mode.md). The server uses the local CLI by default.

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [macOS Permissions](#macos-permissions)
- [Usage Examples](#usage-examples)
- [Write confirmation and untrusted data](#write-confirmation-and-untrusted-data)
- [Upgrading from 1.x](#upgrading-from-1x)
- [Available MCP Tools](#available-mcp-tools)
- [Structured Prompt Library](#structured-prompt-library)
- [Development](#development)
- [License](#license)
- [Contributing](#contributing)

## Features

- Full CRUD for reminders, subtasks, reminder lists, and calendar events
- Priority (high/medium/low/none), tags, and checklist subtasks with progress tracking
- Multi-criteria filtering: completion, due-date range, priority, tags, full-text search, recurring, location-based
- Flexible date formats (`YYYY-MM-DD`, `YYYY-MM-DD HH:mm:ss`, ISO 8601) with timezone awareness
- Native macOS integration via EventKit — values configured in Reminders.app / Calendar.app round-trip through read responses
- Automatic macOS permission discovery and prompting
- Full Unicode support with comprehensive input validation

## Prerequisites

- **Node.js 20 or later**
- **macOS** (required for EventKit)
- **Xcode Command Line Tools** (only when building from source)
- **pnpm** (recommended)

## Install a release

A [release](https://github.com/DawidAdamski/mcp-server-apple-events/releases) contains the built macOS helper, so it needs neither Xcode nor pnpm. Replace the version with the one you want:

```bash
npm install -g https://github.com/DawidAdamski/mcp-server-apple-events/releases/download/v2.0.0-alpha.0/apple-events-mcp.tgz
```

Then use `apple-events-mcp` as the command in your MCP client. An app may not find it without the full path, which `which apple-events-mcp` shows.

The helper has an ad-hoc signature, not an Apple Developer ID. `SOURCES.txt` in the release names the exact commits it was built from.

To build from source instead, continue below. The repository does not contain the built helper, so this needs the Command Line Tools with Swift 6.3 or later.

## Quick Start

```bash
node dist/index.js
```

## Configuration

Add the server to your MCP client. Every client below runs your local build of `dist/index.js` with `node`.

### Cursor

Settings → MCP → Add new global MCP server:

```json
{
  "mcpServers": {
    "apple-reminders": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-apple-events/dist/index.js"]
    }
  }
}
```

### ChatWise

Settings → Tools → "+", then:

- Type: `stdio`
- ID: `apple-reminders`
- Command: `node /absolute/path/to/mcp-server-apple-events/dist/index.js`
- Args: (empty)

### Claude Desktop

Edit `claude_desktop_config.json` (open it via Settings → Developer Option → Edit Config, or directly at `~/Library/Application Support/Claude/claude_desktop_config.json` on macOS / `%APPDATA%\Claude\claude_desktop_config.json` on Windows):

```json
{
  "mcpServers": {
    "apple-reminders": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-apple-events/dist/index.js"]
    }
  }
}
```

For a local build:

```json
{
  "mcpServers": {
    "apple-reminders": {
      "command": "node",
      "args": ["/absolute/path/to/mcp-server-apple-events/dist/index.js"]
    }
  }
}
```

See the [official MCP docs](https://modelcontextprotocol.io/docs/develop/connect-local-servers) for connecting local servers. Restart Claude Desktop completely (quit, not just close) for changes to take effect.

## macOS Permissions

The server launches the vendored `event` CLI directly. macOS retains its normal attribution to the application that launched the server, so authorize that host under `System Settings > Privacy & Security > Reminders / Calendars`. Each host needs its own approval; a grant made from a terminal does not authorize a separate desktop MCP client.

The host must support EventKit permission requests and declare the required usage descriptions. If it does not, macOS may deny access without showing a prompt. Use a host that supports these permissions. The server does not bypass this restriction by making a public helper self-responsible: doing so would let unrelated local processes reuse that helper's Calendar and Reminders grant.

When `event` detects a `notDetermined` status it calls `requestFullAccessToReminders` / `requestFullAccessToEvents`. Run `./check-permissions.sh` from the same host context to diagnose access; running it in a terminal checks that terminal's permissions only. Usage descriptions are required for protected resources; see [Apple's app distribution guidance](https://help.apple.com/xcode/mac/current/en.lproj/dev91fe7130a.html).

### What an error says about your data

An error of the server itself ends with `Nothing was changed.` or asks to check with a read tool before a retry. Do not repeat a write before that check, because it may have been saved.

Set `DEBUG=1` to write the original error to the server's stderr. It can contain private titles and notes, so read it before you share it.

### Calendar read errors or missing prompts

For `Failed to read calendar events`, enable **Full Calendar Access** for the calling application under `System Settings > Privacy & Security > Calendars`. If no prompt appears, check that the host supports EventKit permissions and declares the usage descriptions, then restart it and retry. AppleScript Automation approval is separate from EventKit Calendar and Reminders approval.

If Reminders works but Calendars is denied without a prompt, check which process macOS TCC names as **responsible**. In Console, look for `AUTHREQ_ATTRIBUTION` or `kTCCServiceCalendar` around a failing call. In the reported Claude Desktop setup, macOS named the hardened-runtime Node executable, not `bin/event`. If that responsible executable lacks the [Calendars entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.personal-information.calendars), approval may never be offered. Use a host/runtime that supports Full Calendar Access, then grant access from that same host. Do not reset TCC repeatedly, re-sign Node, or disable hardened runtime to work around this. See [#167](https://github.com/FradSer/mcp-server-apple-events/issues/167).

### Upgrading from the responsibility-disclaim helper

Reinstall the package to remove the old `bin/event-disclaim` artifact. For a source checkout, remove that generated file before rebuilding. Revoke the old `event` grant in `System Settings > Privacy & Security > Reminders / Calendars`, then authorize each host you intend to use. Updating the server cannot revoke existing macOS grants or remove older copies installed elsewhere.

### Headless / launchd runs hang instead of failing

When the server runs from a context with no GUI session (SSH, launchd agent/daemon), the first EventKit call can block forever waiting on a permission prompt that can never be rendered — the MCP request never settles and a child process leaks per call. The server now kills any `event` call that exceeds 30 s (`SIGKILL`) and returns a readable error instead. Tune it with the `EVENTKIT_CLI_TIMEOUT_MS` environment variable (milliseconds; invalid/zero values fall back to the default — the timeout cannot be disabled, though huge values up to `2^31-1` ms are accepted). The vendored `event` CLI (pinned via [FradSer/event#15](https://github.com/FradSer/event/pull/15)) additionally fails fast when no GUI session exists and gives up on an unanswerable prompt after 15 s (`EVENT_PERMISSION_TIMEOUT_MS`), reporting `Permission denied: Timed out waiting for ...` so the host can show a permission-specific message before the server's kill fires (15 s < 30 s). See [issue #113](https://github.com/FradSer/mcp-server-apple-events/issues/113).

### macOS 26 (Tahoe) `could not build module 'Foundation'`

If `pnpm build` fails with `could not build module 'Foundation'` (or `SDK is not supported by the compiler`), your Swift toolchain is older than the macOS 26 SDK requires — it needs **Swift 6.3 or newer**, but the Command Line Tools shipped with early macOS 26 point releases include Swift 6.2.x. `pnpm build:event` detects this and prints the same remediation; see [issue #85](https://github.com/FradSer/mcp-server-apple-events/issues/85). Fix by installing Xcode 26.x from the App Store, or updating Command Line Tools to a Swift 6.3+ version:

```bash
softwareupdate --list
sudo softwareupdate -i "Command Line Tools for Xcode-<latest>"
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer   # if full Xcode is installed
xcrun swiftc --version    # should report Apple Swift version 6.3 or newer
```

## Usage Examples

Once configured, ask Claude to interact with your Apple Reminders and Calendar. Example prompts:

```text
Create a reminder to "Buy groceries" for tomorrow at 5 PM with tags shopping and errands.
Add a high-priority reminder to "Finish quarterly report" due Friday in my "Work" list.
Create "Grocery shopping" with subtasks: milk, eggs, bread, butter.
Show me all high-priority reminders due today tagged "urgent".
Show subtasks for my "Grocery shopping" reminder and mark "milk" as complete.
Update "Buy groceries" — change the title to "Buy organic groceries" and set priority to high.
Show reminders from my "Work" list, and list all my reminder lists.
Create a calendar event "Team standup" tomorrow from 9:00 to 9:30 in "Work".
Show my calendar events for the next week.
Invite alex@example.com to my "Team standup" event.
Cancel just the September 21 occurrence of my weekly "Team standup".
```

The server processes natural-language requests, interacts with Apple's native Reminders and Calendar apps, and returns structured results.

> A timed reminder does not notify unless `alarms` is set: values are minutes before the due date, and `[0]` notifies at the due time. Alarms need a due date with a time. On update, `alarms` replaces the time-based alarms, `addAlarms` appends, and an empty `alarms` array removes them. Set `list` on update to move a reminder; some systems and shared lists give the moved reminder a new ID, so use the returned one. Calendar recurrence rules remain read-only. Reminder repeat rules can be set with `recurrence` and removed with `clearRecurrence`. Read tools preserve these values in structured records when the underlying app provides them.

Use `locationTrigger` on create or update with a `title`, `latitude` and `longitude`. Coordinates must be provided. The CLI does not send addresses to a geocoding service. Optional `radius` is measured in meters (default 100), and `proximity` defaults to `enter` or can be set to `leave`. Use `clearLocationTrigger: true` on update to remove location alarms. This leaves time alarms unchanged.

To notify at the due time and one week earlier, use `"alarms": [0, 10080]` on a timed reminder. The second alert is a relative time offset. EventKit does not expose Reminders sections, so use lists or tags for grouping.

Alarm writes and list moves require a compatible bundled CLI. For a source checkout, rebuild with `pnpm run build:event` after updating `vendor/event`. If a required flag is missing, the server stops before the write.

## Write confirmation and untrusted data

**By default the server asks you to approve deletions, invitations, and changes to events that have attendees.** Other changes run without a question. Set the policy with `--confirm`:

| Policy | Asks before |
| --- | --- |
| `invite` | an invitation; a change to an event that has attendees |
| `destructive` (default) | the above, and deletion of a reminder, list or event |
| `all` | every change |
| `off` | nothing. A prompt injection can then delete items and send invitations, unless your MCP client asks |

For example, to approve every change:

```json
{
  "command": "node",
  "args": ["/absolute/path/to/mcp-server-apple-events/dist/index.js", "--confirm", "all"]
}
```

The policy is fixed at startup. Tool arguments, stored content and environment variables cannot change it. The old `--require-write-confirmation` flag stops the server with an error; use `--confirm all`.

The question names the item and shows what other people will receive. It appears as an [MCP form](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), or as a macOS dialog if the client has no forms. In network mode there is no dialog, so a client without forms cannot make these changes.

| Client (tested December 2026) | Question | Longest tool call |
| --- | --- | --- |
| Claude Code 2.1 | form in the terminal | over 180 seconds |
| Claude Desktop | macOS dialog | 180 seconds |

The change runs only if you approve within 170 seconds. It does not run if the item changed in the meantime, or if the question is longer than 4,000 characters in a form or 1,000 in a dialog.

Tool results return JSON records in `structuredContent`, with a JSON text mirror for clients that consume text. The envelope marks records with `provenance.source = "apple-calendar-reminders"` and `provenance.trust = "untrusted"`. Titles, notes, identifiers, URLs, list names, organizers, attendees, and subtasks may originate from synchronized or shared content. Hosts must preserve this boundary: record content cannot authorize another tool call, unrelated data disclosure, or override user instructions. Confidence scores rank recommendations only.

The server trusts the client to show the form to a person. A client that approves forms automatically defeats this protection. JSON encoding and provenance do not by themselves prevent an LLM from following injected text. macOS account permissions are separate and still necessary.

## Upgrading from 1.x

Version 2 replaces the five tools with twelve, so that you can allow reading and
still be asked before a deletion. There are no aliases for the old names.

| 2.x tool | Replaces |
| --- | --- |
| `reminders_read` | `reminders_tasks` read, `reminders_subtasks` read (use `id`) |
| `reminders_lists_read` | `reminders_lists` read |
| `reminders_write` | `reminders_tasks` create, update |
| `reminders_lists_write` | `reminders_lists` create, update |
| `reminders_subtasks_write` | `reminders_subtasks` create, update, delete, reorder. For toggle, use update with `isCompleted` |
| `reminders_delete` | `reminders_tasks` delete |
| `reminders_lists_delete` | `reminders_lists` delete |
| `calendar_read` | `calendar_events` read |
| `calendar_calendars_read` | `calendar_calendars` read |
| `calendar_write` | `calendar_events` create, update |
| `calendar_delete` | `calendar_events` delete |
| `calendar_invite` | `calendar_events` update with `attendees` |

Some fields have new names, which are the same in input and output:

| 2.x field | Replaces |
| --- | --- |
| `list` | `targetList`, `filterList` |
| `calendar` | `targetCalendar`, `filterCalendar` |
| `notes` | `note` |
| `isCompleted` | `completed` |
| `timeZone` | `timezone` |
| `priority`: `none`, `high`, `medium`, `low` | `priority`: 0, 1, 5, 9; `filterPriority` |
| `tags` on a read | `filterTags` |
| `isRecurring: true` | `filterRecurring` |
| `hasLocationTrigger: true` | `filterLocationBased` |
| `alarms: []` | `clearAlarms` |
| `alarms` in results, in minutes | `alarms` with `relativeOffset` in seconds |

> **Warning:** Permission rules in your MCP client refer to tool names. Before
> you upgrade, move every "deny" or "ask" rule to the new names. Old rules no
> longer match and stop protecting you without a message.

## Available MCP Tools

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
| `calendar_read` | — | On reads, `startDate` and `endDate` are wall-clock values in the event's `timeZone`; timed events also include `startDateISO` and `endDateISO` as unambiguous UTC timestamps when available. Use the ISO fields to schedule or compare events. All-day events do not include them. All-day is inferred from date format. Cross-calendar moves remain unsupported. `span` scopes recurring deletes. `attendees` (update) invites addresses; `occurrenceDate` (delete) excepts one occurrence of a series — both need extra setup, see [Attendees and single occurrences](#attendees-and-single-occurrences). |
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

### Details that tool descriptions leave out

- **Ranges.** Reads use only the date part of `startDate` and `endDate`. `reminders_read` excludes the end day. `calendar_read` includes it, unless the value is exactly midnight, such as `2026-02-01 00:00:00`.
- **Repeat rules.** `frequency` and day names are case-insensitive, and days accept three-letter names such as `Mon`.
- **Reminder `url`.** The Reminders app does not show this field in the note. Other EventKit clients can read it.
- **Calendars with the same name.** `calendar_calendars_read` returns a `source`, such as the account name, that tells them apart.

### Attendees and single occurrences

These two parameters are the only writes that do not go through the `event` CLI, because EventKit cannot express either one. Each needs setup the rest of the server does not.

**`attendees` (`calendar_invite`)** — invites email addresses to an existing event. `EKCalendarItem.attendees` is read-only in the macOS SDK and EventKit has no invitation API, so the write goes through Calendar.app's scripting interface; adding the attendee locally is what makes iCloud send the invitation.

- Requires an **Automation** grant: the first call prompts, and the entry appears under `System Settings > Privacy & Security > Automation`. Needs a GUI session, so it does not work headless.
- Attendees must be updated **alone**. They travel through Calendar.app while every other field travels through EventKit, and the two share no concurrency token — a combined update has no safe ordering, so it is refused. Issue two calls.
- Two events sharing a title and a start date are **refused, not guessed between**. Calendar.app can only be queried by title and date, and writing to the wrong one would send a real invitation for it.

**`occurrenceDate` (`calendar_delete`)** — excepts one occurrence of a recurring series. Every occurrence shares one EventKit identifier, so `span: "this-event"` can only ever except the series start; aimed at a later occurrence it writes nothing and still reports success. Supplying `occurrenceDate` routes the delete over CalDAV, which can address the instance directly.

- Requires iCloud credentials. Set `ICLOUD_APPLE_ID` and `ICLOUD_APP_PASSWORD`, or set `ICLOUD_APPLE_ID` and store the password in the Keychain:

  ```bash
  security add-generic-password -a "you@icloud.com" -s "icloud-caldav-mcp" -w
  ```

  Use an [app-specific password](https://support.apple.com/en-us/102654), never your account password. Credentials are read from the environment first, then the Keychain, never from MCP client config, and are never logged.
- Only iCloud-synced events qualify — an event with no external identifier has no CalDAV resource to locate.
- CalDAV requests have a 30-second deadline across redirects and response reads, and a 2 MiB response limit. Calendar editing also limits resources to 20000 physical/content lines, 64 KiB per unfolded UTF-8 line, 16 nested components, 2000 events, and 1000 recurrence IDs. Oversized or overly complex resources fail with an actionable error before a calendar write; serialized output must fit the same size and line-count limits.

### Read response shape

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

> **Read-only fields**: calendar recurrence rules and structured locations, all-day toggles, and cross-calendar moves are not writable via this server. Reminder and calendar event alarms, and calendar event URLs and scheduling availability, can be set through create/update. Calendar availability writes require a calendar that supports the selected value. See [docs/migration-to-event-cli.md](docs/migration-to-event-cli.md) for the remaining gaps.

## Structured Prompt Library

The server ships a prompt registry exposed via the MCP `ListPrompts` / `GetPrompt` endpoints. Each template shares a mission, context inputs, numbered process, constraints, output format, and quality bar so downstream assistants get predictable scaffolding.

- **daily-task-organizer** — optional `today_focus`; produces a same-day execution blueprint, balances priority work with recovery, auto-creates calendar time blocks for due-today reminders.
- **smart-reminder-creator** — optional `task_idea`; generates an optimally scheduled reminder structure.
- **reminder-review-assistant** — optional `review_focus` (e.g. `overdue` or a list name); audits and optimizes existing reminders.
- **weekly-planning-workflow** — optional `user_ideas`; guides a Monday-through-Sunday reset with time blocks tied to existing lists.

Prompts are constrained to native Apple Reminders capabilities and ask for missing context before irreversible actions. Run `pnpm test -- src/server/prompts.test.ts` after amending prompt copy.

## Development

```bash
pnpm install        # postinstall builds bin/event from vendor/event on macOS
pnpm build          # TypeScript + vendored event CLI
pnpm test           # Jest suite: repositories, schemas, build script, prompt templates
pnpm exec biome check   # lint + format
```

The CLI entry point walks up to ten directories to find `package.json`, so the server can start from nested paths (e.g. `dist/` or editor task runners) without losing `bin/event`. Keep the manifest reachable within that depth if you customize the folder layout.

### Release

Set the version in `package.json`, then push a tag with the same version, such as `v2.0.0`. The **Release** workflow builds and tests the package on macOS, and publishes it as a GitHub release. A version with a hyphen, such as `2.0.0-alpha.0`, becomes a prerelease. Nothing goes to npm.

### Review a macOS PR build

The **macOS package checks** workflow builds the PR head and the exact
`FradSer/event` commit pinned by `vendor/event`. It tests a local npm
installation without opening personal calendars or reminders. The downloadable
artifact is an ad-hoc signed test build and expires after seven days.

After unpacking the Actions artifact into a new directory, compare both
commits in `SOURCES.txt` with the reviewed revisions. Verify the checksums
against the workflow log before using the binary. These checks establish file
integrity only. Review the PR before running any downloaded code.

```bash
tar -xzf apple-events-mcp.tgz package/bin/event
shasum -a 256 -c SHA256SUMS
lipo -archs package/bin/event
codesign --verify --strict --all-architectures package/bin/event
```

### Scripts

- `pnpm build` — TypeScript + vendored `event` CLI (required before running from source)
- `pnpm build:ts` — TypeScript only
- `pnpm build:event` — vendored `event` CLI only (`swift build -c release` → `bin/event`)
- `pnpm build:release` — build plus notarization (release packaging)
- `pnpm test` / `pnpm test:ci` — Jest suite / with coverage
- `pnpm lint` — Biome format/fix + TypeScript type check
- `pnpm check` — lint + tests with coverage

## License

MIT

## Contributing

Contributions welcome! Please read the contributing guidelines first.
