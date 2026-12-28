# Design 3: Strict input schemas

## Feature specification

### Problem

Zod objects strip unknown keys by default, and only `locationTrigger` uses
`.strict()`. A wrong field name is therefore ignored without an error:

- A read with `targetList: "Praca"` instead of `filterList` returns reminders
  from every list.
- An update with `subtasks` reports success and changes no subtasks.
- A recurrence object with `intervall: 2` repeats every period.

The model sees success and reports it to the user. The code already works
around this for `section` with explicit "never" fields.

### Goals

- Every unknown field fails before any read or write.
- The error names the field, the closest correct field and, when the field
  belongs to the other action, that action.
- The published JSON Schema and the Zod schema accept the same fields.

### Non-goals

- Renaming fields (design 5).
- Generating JSON Schema from Zod.

### Behavior

| Call | Error text |
| --- | --- |
| `reminders_read { targetList }` | `Unknown field "targetList". Use "filterList".` |
| `reminders_write { action: "create", addTags }` | `"addTags" is only available for action "update".` |
| `reminders_write { action: "update", subtasks }` | `Unknown field "subtasks" … Use the reminders_subtasks_write tool.` |
| `reminders_read { foo }` | `Unknown field "foo". Allowed fields: id, filterList, …` |
| `reminders_write { section }` | The existing EventKit sections message |

### Architecture

Schemas become strict. `validateInput` turns Zod's `unrecognized_keys` issue
into the text above using an optional hint map. The router passes the hint map
and the sibling action's schema.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Only set `additionalProperties: false` in JSON Schema | Clients may not validate. The server must. |
| Accept common aliases silently | Two names for one field keep the ambiguity and grow the contract. |
| Suggest names by edit distance | Real mistakes such as `targetList` for `filterList` are semantic. A short explicit map covers them. |
| Return a warning with the result | A filtered read would still return the wrong records. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A client adds its own metadata fields to arguments | MCP metadata travels in `_meta` outside `arguments`. No exception is made. |
| Hint map goes stale after renames | A test checks that every hint target exists in the schema or names a registered tool. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/validation/schemas.ts` | Strict schemas, `getSchemaKeys`, new `validateInput` options; remove `UnsupportedSection` fields and the `z.never` `attendees` fields from design 2; hints replace them |
| `src/validation/fieldHints.ts` | New. Hint map per tool |
| `src/tools/handlers/shared.ts` | `extractAndValidateArgs(args, schema, context?)`; `ToolOperation` in `src/tools/registry.ts` gains the same context |
| `src/tools/handlers/*.ts` | Pass the context |
| `src/tools/definitions.ts` | `additionalProperties: false` on every `inputSchema` and on `recurrence` |
| `src/validation/schemas.test.ts`, `src/tools/definitions.test.ts`, `src/tools/handlers.test.ts` | Tests below |

### Phase 1: strictness

1. Add `.strict()` to every exported tool schema, before `.superRefine`, and to
   `ReminderRecurrenceSchema`. Prompt argument schemas stay unchanged.
2. `getSchemaKeys(schema)` unwraps `ZodEffects` through `innerType()` and
   returns `Object.keys(shape)`.
3. Context type:

   ```typescript
   interface ValidationContext {
     hints?: Record<string, string>; // field -> full sentence after the name
     otherAction?: { name: string; schema: z.ZodTypeAny };
   }
   ```

4. For each key in an `unrecognized_keys` issue at the top level, use the first
   match: hint, other action, allowed-field list. For nested objects, always
   use the allowed-field list with the path, for example
   `recurrence: Unknown field "intervall". Allowed fields: …`.
5. `action` is removed before validation, as today.

### Phase 2: hints

Initial map, rewritten by design 5 when names change:

| Tool | Field | Hint |
| --- | --- | --- |
| `reminders_read` | `targetList`, `list` | Use "filterList". |
| `reminders_read` | `tags` | Use "filterTags". |
| `reminders_read` | `priority` | Use "filterPriority". |
| `reminders_write` | `filterList`, `list` | Use "targetList". |
| `reminders_write` | `notes` | Use "note". |
| `reminders_write` (update) | `subtasks` | Use the reminders_subtasks_write tool. |
| `calendar_read` | `targetCalendar`, `calendar` | Use "filterCalendar". |
| `calendar_write` | `filterCalendar`, `calendar` | Use "targetCalendar". |
| `calendar_write` | `notes` | Use "note". |
| `calendar_write` | `attendees` | Use the calendar_invite tool. |
| both reminder tools | `section`, `filterSection`, `targetSection` | EventKit does not expose Reminders sections. Use lists or tags instead. |

### Test plan

- One test per row in the behavior table and in the hint table.
- For every registered tool, an unknown field returns `isError: true` and the
  repository mock is not called.
- Parity: for every tool, the keys of `inputSchema.properties` without `action`
  equal the union of its Zod schemas' keys.
- `recurrence` with an unknown key fails.
- Existing valid-input tests stay green without edits, except those that
  asserted silent stripping.

### Acceptance

No registered tool accepts an unknown field. An evaluation run labelled `strict`
shows no confirmed regression.
