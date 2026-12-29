# Upgrading from 1.x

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

## Upgrading from the responsibility-disclaim helper

Reinstall the package to remove the old `bin/event-disclaim` artifact. For a source checkout, remove that generated file before rebuilding. Revoke the old `event` grant in `System Settings > Privacy & Security > Reminders / Calendars`, then authorize each host you intend to use. Updating the server cannot revoke existing macOS grants or remove older copies installed elsewhere.
