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
`read`. `calendar_calendars` bypasses this path. The callback in
`src/server/handlers.ts` approves without asking unless the server was started
with `--require-write-confirmation`. With that option it
shows an MCP form, and a refused form returns an error and changes nothing.

### Goals

- Each tool has one effect on reminders, lists and events: read, write, delete
  or invite. Removing a checklist line counts as editing its reminder.
- Every tool carries all four MCP annotation hints.
- A call with invalid arguments never reaches the confirmation step. Checks that
  read stored data, such as duplicate list names, still run after it.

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
- Deleting a list is marked non-idempotent because a new list can take the name
  between two calls. Deleting a reminder uses an ID, so a repeat has no further
  effect.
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
`TOOL_ROUTER_MAP`. Each entry holds the definition, an `effect`, the hints and
one or more operations. An operation is a schema and a handler. `readOnlyHint` and the confirmation decision both derive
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
| Twelve names confuse a model more than five | Apply the comparison rule in [design 1](01-agent-evaluations.md). On a confirmed regression, read the call logs. If they show the wrong tool, fix names or descriptions first. If that does not help, revise this design with the evidence. |
| The tool list grows | It is 15,810 characters today (`JSON.stringify(TOOLS).length` at commit `649c401`). Annotations add about 100 characters per tool. It is 18,544 after this design. Design 6 sets the limit. |
| A host ignores annotations | Annotations are hints. Until design 8 is merged, the server asks only with `--require-write-confirmation`, as today. |
| An entry has the wrong `effect` | A literal test asserts the whole table above. |
| Old host rules stop matching | An old "allow" is asked again. An old "deny" or "ask" rule silently stops protecting. The README mapping tells users to move those rules before they upgrade. |
| Two lists share a name | The CLI repository takes the first match today and will refuse instead. Network mode already refuses. |

## Implementation plan

The split and the registry land together. A registry with the old mixed tools
could not hold one effect per tool. Step 6 is independent and can land first.

### Files

| Path | Change |
| --- | --- |
| `src/utils/constants.ts` | `ToolName`, a union of the twelve names, replaces `TOOLS` |
| `src/types/index.ts` | Remove the five `*ToolArgs` types, `BaseToolArgs` and unused action types and constants |
| `src/tools/registry.ts` | New. `REGISTRY: Map<string, ToolEntry>` and the derived `TOOLS` |
| `src/tools/definitions.ts` | Export `DEFINITIONS: Record<ToolName, Tool>` without annotations |
| `src/tools/index.ts` | `handleToolCall`; re-export `TOOLS` from the registry |
| `src/server/server.ts` | Import `TOOLS` from `../tools/index.js` |
| `src/server/handlers.ts` | Arguments are `Record<string, unknown>` |
| `src/tools/handlers/shared.ts` and the four handler files | Arguments are `Record<string, unknown>`; types come from the schema output |
| `src/tools/handlers/calendarHandlers.ts` | Attendee branch becomes `handleInviteCalendarAttendees`; two checks move to schemas |
| `src/tools/handlers/reminderHandlers.ts` | `checkTargetList` moves to schemas |
| `src/tools/handlers/subtaskHandlers.ts` | Remove `handleReadSubtasks` and `handleToggleSubtask` |
| `src/tools/handlers/index.ts` | Exports |
| `src/utils/subtaskUtils.ts` | Remove `toggleSubtask`; only the removed handler uses it |
| `src/utils/reminderRepository.ts` | `resolveListIdByName` refuses duplicates |
| `src/validation/schemas.ts` | Step 3 |
| `src/server/promptAbstractions.ts` | `calendar_events` becomes `calendar_write` |
| `README.md`, `README.zh-CN.md` | Names, examples with `toggle`, the attendee section, mapping table and rule warning (step 7) |
| `CLAUDE.md`, `GEMINI.md`, `docs/network-mode.md`, `docs/migration-to-event-cli.md`, `CHANGELOG.md` | Names; breaking change entry |
| `features/calendar-catalog-reads.feature`, `features/mcp-protocol-read-timeouts.feature` | Names |
| `features/structured-tool-results.feature` | Names; the subtask read scenario becomes a read of a reminder by ID; drop `toggle` |
| `features/write-confirmation.feature` | Names; drop the `toggle` row |
| Tests | Listed under Tests |

Do not rename `calendar_events` in `d1SyncClient.ts`,
`httpCalendarRepository.ts` or their tests. There it is a sync entity name.

### Tool inputs

Properties equal the schema keys of the tool's operations, plus `action` where
the tool has actions. Field descriptions are copied, without the clauses about
operations that the tool does not have.

| Tool | Actions | Required | Other properties |
| --- | --- | --- | --- |
| `reminders_read` | none | none | `id`, `filterList`, `showCompleted`, `search`, `dueWithin`, `startDate`, `endDate`, `filterPriority`, `filterRecurring`, `filterLocationBased`, `filterTags` |
| `reminders_lists_read` | none | none | none |
| `reminders_write` | create, update | `action` | `id`, `title`, `startDate`, `dueDate`, `note`, `url`, `completed`, `priority`, `targetList`, `tags`, `addTags`, `removeTags`, `subtasks`, `recurrence`, `clearRecurrence`, `alarms`, `addAlarms`, `clearAlarms`, `locationTrigger`, `clearLocationTrigger` |
| `reminders_lists_write` | create, update | `action`, `name` | `newName` |
| `reminders_subtasks_write` | create, update, delete, reorder | `action`, `reminderId` | `subtaskId`, `title`, `completed`, `order` |
| `reminders_delete` | none | `id` | none |
| `reminders_lists_delete` | none | `name` | none |
| `calendar_read` | none | none | `id`, `startDate`, `endDate`, `filterCalendar`, `search`, `availability` |
| `calendar_calendars_read` | none | none | `startDate`, `endDate` |
| `calendar_write` | create, update | `action` | `id`, `title`, `startDate`, `endDate`, `note`, `location`, `timezone`, `url`, `alarms`, `addAlarms`, `clearAlarms`, `availability`, `targetCalendar` |
| `calendar_delete` | none | `id` | `span`, `occurrenceDate` |
| `calendar_invite` | none | `id`, `attendees` | none |

Tool descriptions for this step are the texts in
[design 6](06-tool-descriptions.md), without the sentences about paging and
`detail`, which do not exist yet, and with the current field names. They include the statement
that calendar writes and deletions can notify attendees.

### Steps

1. Entry type:

   ```typescript
   type Effect = 'read' | 'write' | 'delete' | 'invite';
   interface ToolOperation {
     schema: z.ZodTypeAny;
     handle: (args: Record<string, unknown>) => Promise<CallToolResult>;
   }
   type ToolEntry = {
     definition: Tool;
     effect: Effect;
     hints: { destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean };
   } & ({ operation: ToolOperation } | { actions: Record<string, ToolOperation> });
   ```

2. Handlers map one to one: `handle<Action><Object>` with
   `<Action><Object>Schema`, as today. New pairs are `handleReadReminderLists`
   with `ReadReminderListsSchema`, and `handleInviteCalendarAttendees` with
   `InviteCalendarAttendeesSchema`. The invite result keeps
   `{ event, updated }`.
3. Schemas:
   - Add `ReadReminderListsSchema = z.object({})` and
     `InviteCalendarAttendeesSchema` (`id`, required `attendees`). Remove
     `.optional()` from `AttendeesSchema`.
   - Remove `ReadSubtasksSchema` and `ToggleSubtaskSchema`.
   - On both event write schemas, declare `attendees` as `z.never` with the
     message `Use calendar_invite to add attendees.`, following the
     `UnsupportedSection` pattern. Without this, Zod would drop the field and
     the update would report success.
   - Move three handler checks into refinements with their current messages:
     `targetCalendar` on an event update, `span` together with
     `occurrenceDate`, and a blank `targetList`. They gain the prefix
     `Input validation failed: <path>: `.
4. `handleToolCall(name, args, confirm)`:
   1. Look the name up in the `Map`. If it is missing, return the current
      unknown-tool error.
   2. Clone `args ?? {}`.
   3. For an entry with actions, select by `action` using `Object.hasOwn`. If it
      is missing or unknown, return the current unknown-action error.
   4. Remove `action` for entries with actions. For other entries, remove it as
      well until design 3 rejects it.
   5. Validate with `validateInput`. On `ValidationError`, return its message as
      an `isError` result.
   6. If the effect is not `read`, call `confirm(name, clone)` with the full
      cloned arguments, and keep the current declined and unavailable messages.
   7. Call the handler with the clone. It validates again, which keeps it safe
      when called directly.
5. `ConfirmWrite` becomes
   `(name: string, args: Record<string, unknown>) => Promise<boolean>`.
6. The duplicate-list error in the CLI repository reads: `More than one list is
   named '<name>'. Rename one in the Reminders app first. Nothing was changed.`
7. The README gets the "Replaces" column as a mapping table and this warning:
   `Permission rules in your MCP client refer to tool names. Before you upgrade,
   move every "deny" or "ask" rule to the new names. Old rules no longer match
   and stop protecting you without a message.`

### Tests

| File | Cases |
| --- | --- |
| `src/tools/registry.test.ts` (new) | The effect and hint table literally; unique names; the tool input table; `calendar_write` does not publish `attendees` |
| `src/tools/index.test.ts` | Four read tools never call the callback; the other eight call it once and do nothing on refusal. Unknown action, invalid field and the three moved checks fail without calling it. Missing arguments. A tool named `toString` is unknown |
| `src/tools/handlers.test.ts` | Invitation result; event create and update with `attendees` return an error that names `calendar_invite`, and the repository is not called; invitation in network mode returns the existing unsupported error |
| `src/validation/schemas.test.ts` | New and changed schemas; missing and empty `attendees` |
| `src/utils/reminderRepository.test.ts` | Deleting or renaming a duplicated list name changes nothing |
| `src/server/handlers.test.ts` | An SDK client over `InMemoryTransport` receives the annotations |
| `src/tools/definitions.test.ts` | Import from `registry.js`; new names |
| `src/cli.test.ts`, `src/e2e.test.ts`, `src/server/reminderRecurrence.test.ts`, `src/server/writeConfirmation.test.ts`, `src/server/writeValidation.test.ts`, `src/tools/reminders_subtasks.test.ts`, `src/utils/subtaskUtils.test.ts`, `src/utils/calendarRepositoryAttendees.test.ts`, `src/utils/repositoryFactory.test.ts` | New names and argument shapes; remove `toggle` and subtask read cases |
| `evals/fixture.test.mjs` | If it calls a tool by name, use the new name |

### Acceptance

All checks in the [index](README.md) and `pnpm run test:evals` pass. After
`pnpm run eval --label split`, the comparison with `evals/baseline.json` shows no
confirmed regression. The pull request text records that table and the new value
of `JSON.stringify(TOOLS).length`.

### Result

The run `split` passed 39 of 42 trials against 42 of 42. The three failures were
`free-slot`, which then passed 6 of 10 on both versions, so the regression is not
confirmed. The cause was the verifier: it rejected the inflected title "wizytę u
lekarza". With the corrected verifier, both runs pass 42 of 42.
