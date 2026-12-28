# Design 2: Tool split and annotations

## Feature specification

### Problem

Each of the four main tools mixes reading, writing and deleting behind an
`action` field. Hosts grant permission per tool, and MCP annotations describe a
whole tool. A user therefore cannot allow all reads and still be asked before a
deletion. The server also sends no annotations, so a host cannot tell that
`calendar_calendars` only reads.

### Goals

- One tool has one permission meaning: read, write, delete or invite.
- Every tool carries accurate annotations.
- The tool list costs no more context than today. The baseline is 15,804
  characters of JSON across five tools.

### Non-goals

- Changing field names (design 5), limits (design 4) or description wording
  beyond what the split requires (design 6).
- Aliases for old tool names.

### Proposed tools

| Tool | Replaces | `readOnlyHint` | `destructiveHint` | `idempotentHint` | `openWorldHint` |
| --- | --- | --- | --- | --- | --- |
| `reminders_read` | `reminders_tasks` read, `reminders_subtasks` read | true | false | true | false |
| `reminders_lists_read` | `reminders_lists` read | true | false | true | false |
| `reminders_write` | `reminders_tasks` create, update | false | true | false | false |
| `reminders_lists_write` | `reminders_lists` create, update | false | true | false | false |
| `reminders_subtasks_write` | `reminders_subtasks` create, update, reorder | false | true | false | false |
| `reminders_delete` | delete on reminders, lists, subtasks | false | true | true | false |
| `calendar_read` | `calendar_events` read | true | false | true | false |
| `calendar_calendars_read` | `calendar_calendars` | true | false | true | false |
| `calendar_write` | `calendar_events` create, update | false | true | false | true |
| `calendar_delete` | `calendar_events` delete | false | true | false | true |
| `calendar_invite` | `calendar_events` update with `attendees` | false | true | false | true |

Reasons for the less obvious values:

- Write tools are marked destructive because an update overwrites values. MCP
  defines a non-destructive write as additive only.
- Calendar writes and deletions are open-world because changing an event that
  has attendees can notify them.
- `calendar_delete` is not idempotent. A repeated single-occurrence delete can
  address a different occurrence.
- `calendar_invite` is separate because it sends messages to other people. The
  handler already refuses to combine attendees with other fields.
- Subtask reads disappear because a reminder read by ID already returns
  `subtasks`. `toggle` disappears because `update` with `completed` is explicit
  and safe to repeat.

### Architecture

A registry replaces the parallel `TOOLS` array, `TOOL_ROUTER_MAP` and the
`action !== 'read'` check. Each entry holds the definition (name, description,
input schema, annotations) and its handler or handlers by action. Whether a
call needs confirmation derives from `annotations.readOnlyHint`, so the
permission metadata and the enforcement cannot disagree.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Keep five tools and add annotations | A mixed tool must be marked destructive, so reads still cannot be allowed separately. |
| Four tools: read and write per domain | Deletions and invitations stay inside write permission. |
| One tool per operation, about 17 | More names to choose from, repeated schemas. |
| Put lists and subtasks behind a `target` field in `reminders_write` | One schema would hold fields that only apply to some targets. That is the problem design 3 removes. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| Eleven names may confuse a model more than five | Compare evaluation results with the baseline. If the total pass count drops, merge the two `*_lists_*` tools into their parents before design 3. |
| Hosts ignore annotations | Annotations are hints. Design 8 enforces confirmation on the server. |
| Existing host permissions refer to old names | The README lists the mapping. The user grants permission again. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/utils/constants.ts` | Replace `TOOLS` names with the eleven names |
| `src/types/index.ts` | Replace the five `*ToolArgs` types and action constants with one type per tool |
| `src/tools/registry.ts` | New. Registry type and entries |
| `src/tools/definitions.ts` | Export definitions per tool, with annotations; fields copied from the current union, narrowed to the tool |
| `src/tools/index.ts` | `handleToolCall` looks up the registry; `TOOLS` is derived from it |
| `src/tools/handlers/calendarHandlers.ts` | Move the attendee branch to `handleInviteCalendarAttendees`; drop the "update attendees on their own" check |
| `src/tools/handlers/subtaskHandlers.ts` | Remove `handleReadSubtasks` and `handleToggleSubtask` |
| `src/tools/handlers/index.ts` | Update exports |
| `src/utils/subtaskUtils.ts` | Remove `toggleSubtask` if nothing else uses it |
| `src/validation/schemas.ts` | Remove `attendees` from `UpdateCalendarEventSchema`; add `InviteCalendarAttendeesSchema` (`id`, required `attendees`) and `DeleteReminderItemSchema`; remove `ReadSubtasksSchema` and `ToggleSubtaskSchema` |
| `src/server/promptAbstractions.ts` | Line 127: `calendar_events` becomes `calendar_write` |
| `src/server/server.ts` | No logic change; its text already derives from `TOOLS` |
| Tests under `src/` that name old tools | Update names; see Test plan |
| `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `GEMINI.md`, `docs/network-mode.md`, `docs/migration-to-event-cli.md`, `features/*.feature` | Update names; README gets the mapping table |

### Phase 1: registry with current behavior

1. Define:

   ```typescript
   interface ToolEntry {
     definition: Tool & { annotations: Required<Pick<ToolAnnotations,
       'readOnlyHint' | 'destructiveHint' | 'idempotentHint' | 'openWorldHint'>> };
     handle: (args: Record<string, unknown>) => Promise<CallToolResult>;
   }
   ```

2. A helper `byAction({ create, update })` returns a `handle` that selects by
   `args.action` and returns the existing `Unknown <tool> action` error for
   other values. Read tools, `calendar_delete` and `calendar_invite` take no
   `action`.
3. `handleToolCall` keeps `structuredClone(args)` before confirmation, then
   confirms when `readOnlyHint` is false, then calls `handle`.

### Phase 2: split

1. `reminders_delete` takes `target` (`reminder`, `list` or `subtask`,
   required), `id` (reminder ID for `reminder` and `subtask`), `subtaskId` and
   `name` (list name for `list`). `DeleteReminderItemSchema` is a
   `z.discriminatedUnion('target', …)` that requires exactly the fields for the
   target. The handler dispatches to the three existing delete handlers.
2. `calendar_write` keeps `targetCalendar` for both actions so the existing
   error about moving events still appears.
3. Update names everywhere the file table lists.

### Test plan

- Registry: names are unique, every entry has all four annotation values, and
  the annotation table above is asserted literally.
- Each read tool runs without calling the confirmation callback. Each of the
  seven other tools calls it once and does not run when it returns false.
- `reminders_delete`: each target routes correctly; a missing field for the
  target is a validation error; `target: 'list'` with only `id` fails.
- `calendar_invite` rejects an empty list; `calendar_write` no longer accepts
  invitations.
- `JSON.stringify(TOOLS).length` is at most 15,804.
- An MCP client over `InMemoryTransport` receives annotations from
  `tools/list`.

### Acceptance

All checks pass, and an evaluation run labelled `split` has a total pass count
at least equal to `baseline`.
