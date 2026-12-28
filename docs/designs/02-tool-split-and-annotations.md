# Design 2: Tool split and annotations

## Feature specification

### Problem

Four of the five tools mix reading, writing and deleting behind an `action`
field. Hosts grant permission per tool, and MCP annotations describe a whole
tool. A user therefore cannot allow all reads and still be asked before a
deletion. The server also sends no annotations, so a host cannot tell that
`calendar_calendars` only reads.

### Current behavior

`handleToolCall` in `src/tools/index.ts` clones the arguments, rejects an
unknown action, and calls a confirmation callback for every action except
`read`. The callback in `src/server/handlers.ts` approves without asking unless
the server was started with `--require-write-confirmation`. With that option it
shows an MCP form, and a refused form returns an error and changes nothing.

### Goals

- Each tool has one effect: read, write, delete or invite.
- Every tool carries all four MCP annotation hints.
- An invalid call never reaches the confirmation step.

An invite adds recipients to an event. A calendar write or delete can still
notify people who are already on the event. The tool descriptions state this.

### Non-goals

- Changing field names ([design 5](05-output-contract.md)), limits
  ([design 4](04-bounded-responses.md)) or descriptions beyond what the split
  requires ([design 6](06-tool-descriptions.md)).
- Turning confirmation on by default ([design 8](08-write-confirmation.md)).
- Aliases for old tool names.

### Proposed tools

| Tool | Effect | Replaces | read-only | destructive | idempotent | open-world |
| --- | --- | --- | --- | --- | --- | --- |
| `reminders_read` | read | `reminders_tasks` read, `reminders_subtasks` read | true | false | true | false |
| `reminders_lists_read` | read | `reminders_lists` read | true | false | true | false |
| `reminders_write` | write | `reminders_tasks` create, update | false | true | false | false |
| `reminders_lists_write` | write | `reminders_lists` create, update | false | true | false | false |
| `reminders_subtasks_write` | write | `reminders_subtasks` create, update, delete, reorder, toggle | false | true | false | false |
| `reminders_delete` | delete | `reminders_tasks` delete | false | true | true | false |
| `reminders_lists_delete` | delete | `reminders_lists` delete | false | true | false | false |
| `calendar_read` | read | `calendar_events` read | true | false | true | false |
| `calendar_calendars_read` | read | `calendar_calendars` | true | false | true | false |
| `calendar_write` | write | `calendar_events` create, update | false | true | false | true |
| `calendar_delete` | delete | `calendar_events` delete | false | true | false | true |
| `calendar_invite` | invite | `calendar_events` update with `attendees` | false | true | false | true |

Reasons for the less obvious values and choices:

- Write tools are destructive because an update overwrites values. MCP
  describes a non-destructive write as additive only.
- Deleting a list by name is not safe to repeat: a second list can have the same
  name. Deleting a reminder uses an ID, so a repeat has no further effect.
- `calendar_delete` is marked non-idempotent as a precaution. Repeating a delete
  with the same `occurrenceDate` adds no second exception. The effect of
  repeating a `this-event` delete without it has not been tested.
- `calendar_invite` only appends attendees, so it destroys no data. It is marked
  destructive on purpose, because a sent invitation cannot be recalled. A repeat
  can add the same address twice.
- Subtask removal stays a write. It edits the notes of one reminder.
- `toggle` is removed. `update` with `completed` replaces it and is safe to
  repeat.
- The subtask read is removed. A reminder read by ID returns `subtasks` when
  there are any and omits the field when there are none
  (`reminderRepository.ts`, `mapReminder`).

Network mode serves the same tools as before. `calendar_invite` raises
`NotSupportedInThisModeError` from `HttpCalendarRepository.addAttendees`, as the
attendee update does today.

### Architecture

A registry in `src/tools/registry.ts` replaces the `TOOLS` array and
`TOOL_ROUTER_MAP`. Each entry holds the definition, an `effect`, a `validate`
function and a handler. `readOnlyHint` and the confirmation decision both derive
from `effect`. The other three hints are written out per tool.

The order in `handleToolCall` is: find the tool, clone the arguments, validate
action and fields, confirm when `effect` is not `read`, run the handler.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Keep five tools and add annotations | A mixed tool must be marked destructive, so reads still cannot be allowed separately. |
| Four tools: read and write per domain | Deletions and invitations stay inside write permission. |
| One `reminders_delete` with a `target` field for reminders, lists and subtasks | Removing a checklist line and a whole list would share one permission, and fields would apply only to some targets. |
| A separate `reminders_create` marked non-destructive | It would let a user allow new reminders without allowing edits. It repeats the largest input schema. It can be added later without changing other tools. |
| One tool per operation, about 17 | More names to choose from and repeated schemas. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Twelve names confuse a model more than five | Apply the comparison rule in [design 1](01-agent-evaluations.md). On a confirmed regression, read the call logs. If they show the wrong tool, fix names or descriptions first. If that fails, merge `reminders_lists_read` and `calendar_calendars_read` into one read tool; both only return names. |
| The tool list grows | It is 15,810 characters today (`JSON.stringify(TOOLS).length` at commit `649c401`). Annotations add about 100 characters per tool. Record the new size here; design 6 sets the limit. |
| A host ignores annotations | Annotations are hints. Until design 8 is merged, the server asks only with `--require-write-confirmation`, as today. |
| An entry has the wrong `effect` | A literal test asserts the whole table above. |
| Old host rules stop matching | An old "allow" is asked again. An old "deny" or "ask" rule silently stops protecting. The README mapping tells users to move those rules before they upgrade. |
| Two lists share a name | `resolveListIdByName` takes the first match today. It will refuse when more than one matches. |

## Implementation plan

The split and the registry land together. A registry with the old mixed tools
could not hold one effect per tool.

### Files

| Path | Change |
| --- | --- |
| `src/utils/constants.ts` | The twelve names |
| `src/types/index.ts` | One argument type per tool; remove the five `*ToolArgs` types and unused action constants |
| `src/tools/registry.ts` | New. Entries and the derived `TOOLS` |
| `src/tools/definitions.ts` | One definition per tool without annotations |
| `src/tools/index.ts` | `handleToolCall`; re-export `TOOLS` from the registry |
| `src/server/server.ts` | Import `TOOLS` from `../tools/index.js` |
| `src/server/handlers.ts` | New argument types |
| `src/tools/handlers/shared.ts` | `extractAndValidateArgs` accepts `Record<string, unknown>` |
| `src/tools/handlers/reminderHandlers.ts`, `listHandlers.ts` | New argument types |
| `src/tools/handlers/calendarHandlers.ts` | Move the attendee branch to `handleInviteCalendarAttendees` |
| `src/tools/handlers/subtaskHandlers.ts` | Remove `handleReadSubtasks` and `handleToggleSubtask` |
| `src/tools/handlers/index.ts` | Exports |
| `src/utils/subtaskUtils.ts` | Remove `toggleSubtask`; only the removed handler uses it |
| `src/utils/reminderRepository.ts` | `resolveListIdByName` refuses duplicates |
| `src/validation/schemas.ts` | See step 2 |
| `src/server/promptAbstractions.ts` | `calendar_events` becomes `calendar_write` |
| `src/cli.test.ts`, `src/e2e.test.ts`, `src/server/{handlers,reminderRecurrence,writeConfirmation,writeValidation}.test.ts`, `src/tools/{definitions,index,handlers,reminders_subtasks}.test.ts`, `src/utils/{subtaskUtils,reminderRepository}.test.ts` | New names and tests below |
| `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `GEMINI.md`, `docs/network-mode.md`, `docs/migration-to-event-cli.md`, `features/{calendar-catalog-reads,mcp-protocol-read-timeouts,structured-tool-results,write-confirmation}.feature` | New names; README gets the mapping and the warning about old rules |

Do not rename `calendar_events` in `d1SyncClient.ts`,
`httpCalendarRepository.ts` or their tests. There it is a sync entity name.

### Steps

1. Entry type:

   ```typescript
   type Effect = 'read' | 'write' | 'delete' | 'invite';
   interface ToolEntry {
     definition: Tool;
     effect: Effect;
     hints: { destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
     actions?: Record<string, ToolOperation>; // tools with an action field
     operation?: ToolOperation;               // tools without one
   }
   interface ToolOperation {
     schema: z.ZodTypeAny;
     handle: (args: Record<string, unknown>) => Promise<CallToolResult>;
   }
   ```

   Exactly one of `actions` and `operation` is set. Only the three `*_write`
   reminder tools and `calendar_write` have `actions`.
2. Schemas: add `InviteCalendarAttendeesSchema` (`id`, required `attendees`).
   Remove `ReadSubtasksSchema` and `ToggleSubtaskSchema`. In
   `CreateCalendarEventSchema` and `UpdateCalendarEventSchema`, declare
   `attendees` as `z.never` with the message `Use calendar_invite to add
   attendees.`, following the existing `UnsupportedSection` pattern. Without
   this, Zod would drop the field and the update would report success.
3. `handleToolCall` validates with the operation's schema before the callback.
   Handlers keep their own validation call. Parsing twice is cheap and keeps
   them safe when called directly.
4. The confirmation callback receives the cloned arguments, as today.
5. The duplicate-list error reads: `More than one list is named '<name>'. Rename
   one in the Reminders app first. Nothing was changed.`
6. `calendar_write` keeps `targetCalendar` on update, so that the existing "move
   it in Calendar.app" error still appears.

### Test plan

- The registry matches the proposed table literally, and names are unique.
- An SDK client over `InMemoryTransport` receives the annotations.
- The four read tools never call the callback. The other eight call it once and
  do nothing when it returns false.
- An unknown action and an invalid field both fail without calling the callback.
- `calendar_write` create and update with `attendees` return an error that names
  `calendar_invite`, and the repository is not called.
- `calendar_invite` rejects an empty list.
- Deleting or renaming a list whose name occurs twice changes nothing.
- `calendar_invite` in network mode returns the existing unsupported error.

### Acceptance

All checks in the [index](README.md) pass. An evaluation run labelled `split`
shows no confirmed regression against `baseline`.
