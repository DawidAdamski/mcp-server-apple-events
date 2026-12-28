# Design 3: Strict input schemas

Depends on [design 2](02-tool-split-and-annotations.md). There, `handleToolCall`
validates arguments with the schema of the registry operation before anything
else runs.

## Feature specification

### Problem

Zod objects drop unknown keys by default, and only `locationTrigger` uses
`.strict()`. A wrong field name is therefore ignored without an error:

- A read with `targetList: "Praca"` instead of `filterList` returns reminders
  from every list.
- An update with `subtasks` passes validation, and the field never reaches the
  handler.
- A recurrence object with `intervall: 2` repeats every period.

The code already works around this for `section` with explicit "never" fields.

### Goals

- Every unknown field fails before a question to the user and before any read
  or write.
- The error lists the allowed fields or names the action or tool that has the
  field.
- The published JSON Schema and the Zod schema accept the same fields.

### Non-goals

- Renaming fields ([design 5](05-output-contract.md)).
- Generating JSON Schema from Zod.
- Suggesting a replacement for each wrong name. The list of allowed fields shows
  it. Add a hint later only if evaluation logs show that the list is not enough.

### Behavior

Each result starts with the existing prefix `Input validation failed: `. The
table shows the rest in full.

| Call | Text after the prefix |
| --- | --- |
| `reminders_lists_write { action: "create", name, foo }` | `Unknown field "foo". Allowed fields: name.` |
| `reminders_write { action: "create", title, addTags }` | `"addTags" is only available for action "update".` |
| `reminders_subtasks_write { action: "create", …, subtaskId }` | `"subtaskId" is only available for actions "update", "delete".` |
| `reminders_write { action: "update", id, subtasks }` | `"subtasks" is only available for action "create". To change an existing checklist use reminders_subtasks_write.` |
| `calendar_write { …, attendees }` | `Unknown field "attendees". Use calendar_invite.` |
| `reminders_write { …, section }` | `Unknown field "section". EventKit does not expose Reminders sections. Use lists or tags instead.` |
| `recurrence: { frequency, intervall }` | `recurrence: Unknown field "intervall". Allowed fields: frequency, interval, …` with every field listed |
| `reminders_read { action: "delete" }` | `Unknown field "action". Allowed fields: …` with every field listed |
| `reminders_lists_read { foo }` | `Unknown field "foo". This tool takes no fields.` |

Several problems are joined with `; `, unknown fields first, in the order of
the input.

### Architecture

Schemas become strict. `handleToolCall` passes the registry entry's other
actions to `validateInput`, which turns Zod's `unrecognized_keys` issue into the
texts above. Handlers keep their own plain validation call. A routed call with
an unknown field has already failed by then.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Only set `additionalProperties: false` in JSON Schema | Clients may not validate. The server must. |
| Accept common aliases silently | Two names for one field keep the ambiguity and grow the contract. |
| A replacement hint for each known wrong name | Design 5 renames most fields and would reverse the hints. |
| Return a warning with the result | A filtered read would still return the wrong records. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A client adds its own metadata to arguments | MCP metadata travels in `_meta` outside `arguments`. No exception is made. |
| `clearAlarms: false` on create fails, although it is accepted today | Accepted. The field has no meaning on create. |

## Implementation plan

### Files

| Path | Change | Phase |
| --- | --- | --- |
| `src/validation/unknownFields.ts` | New. `objectSchemaOf`, `schemaAtPath`, `describeUnknownField`, the three hints | 1 |
| `src/validation/schemas.ts` | `validateInput(schema, input, otherActions?)`; strict schemas | 1 |
| `src/tools/index.ts` | Pass the entry's other actions | 1 |
| `src/tools/definitions.ts` | `additionalProperties: false` on every `inputSchema` and on `recurrence` | 1 |
| `src/validation/unknownFields.test.ts` | New | 1 |
| `src/validation/schemas.test.ts`, `src/tools/definitions.test.ts`, `src/tools/index.test.ts`, `src/tools/handlers.test.ts` | See Tests | 1 |

There is one phase. Strictness without the hints would lose the existing
section and invitation messages.

### Steps

1. `objectSchemaOf(schema)` unwraps `ZodEffects` with `innerType()`,
   `ZodOptional` and `ZodNullable` with `unwrap()`, and `ZodDefault` with
   `removeDefault()`, until it reaches a `ZodObject`. It returns `undefined`
   for anything else.
2. `schemaAtPath(root, path)` steps through `shape[segment]` and unwraps at each
   step. Array indexes are not needed, as no array holds objects.
3. For each key in an `unrecognized_keys` issue at the top level, use the first
   match:
   1. a hint, for `attendees` on `calendar_write`, and for `section`,
      `filterSection` and `targetSection` everywhere;
   2. every other action whose schema has the key, in registry order;
   3. the allowed fields, from the schema's shape.

   `subtasks` on `reminders_write` appends its sentence to case 2. Below the top
   level, use case 3 with the path as prefix.
4. `ValidationError.details` uses the unknown field's name as the key. An issue
   with an empty path is shown without `: `.
5. Add `.strict()` before `.superRefine` on every tool schema and on
   `ReminderRecurrenceSchema`, including the empty schema of
   `reminders_lists_read` from design 2. Prompt argument schemas do not change.
6. Remove the fields that exist only to be rejected: the `UnsupportedSection`
   fields, `attendees` on the two event schemas, and `addAlarms`,
   `clearAlarms`, `clearLocationTrigger` and `clearRecurrence` on
   `CreateReminderSchema` with their checks.
7. `handleToolCall` removes `action` only for entries with `actions`. For other
   tools it stays in and fails as an unknown field.

### Tests

- One test per row of the behavior table through `handleToolCall`, and one with
  two unknown fields and a type error.
- For every registry operation, an unknown field returns `isError: true`, and
  neither the confirmation callback nor the handler is called.
- Parity for every operation: Zod keys equal the JSON Schema `properties` that
  belong to it. For a tool with actions, the union over actions plus `action`
  equals `properties`. The same check covers `recurrence` and
  `locationTrigger`.
- `additionalProperties` is `false` on every `inputSchema`, `recurrence` and
  `locationTrigger`.
- Existing tests that expect silent dropping (`schemas.test.ts` lines 947, 1140,
  1186, 1217, 1242, 1252, 1312, 1328 and `handlers.test.ts` line 1216 at commit
  `649c401`): keep the assertions about valid fields and add one that expects
  rejection.
- The section tests (`schemas.test.ts` line 1021) and the "only supported on
  update" tests (line 1052) move to `validateInput` and assert the new texts.

### Acceptance

No registered tool accepts an unknown field. An evaluation run labelled `strict`
shows no confirmed regression.
