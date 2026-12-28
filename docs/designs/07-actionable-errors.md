# Design 7: Actionable errors

## Feature specification

### Problem

`errorHandling.ts` shows validation errors, `CliUserError` and permission
errors in full. Everything else becomes `Failed to <operation>: System error
occurred`. That is safe, but a model cannot tell whether to retry, narrow the
query or stop. After a failed write it cannot tell whether the change happened.

Two other faults:

- The missing-binary message tells users to run `bin/run.cjs`, which does not
  exist. The entry point is `dist/index.js`.
- An unknown tool returns a tool result with `isError`. The MCP specification
  classifies it as a protocol error, code -32602.

### Goals

- Every failure says what failed, whether anything changed and what to do next.
- No error exposes record content, file paths outside the project or raw
  process output that is not already a structured `Error:` line.

### Non-goals

- Machine-readable error codes in results.
- Translating messages.
- Changing messages that already state a cause and a fix.

### Behavior

| Cause | Today | New text after `Failed to <operation>: ` |
| --- | --- | --- |
| CLI printed output that is not JSON | System error occurred | the helper returned an unreadable answer. |
| CLI printed nothing | System error occurred | the helper returned no answer. |
| CLI ended with unstructured stderr | System error occurred | the helper stopped unexpectedly. |
| CLI could not start | System error occurred | the helper could not start. Reinstall or rebuild bin/event. |
| Any other exception | System error occurred | internal error. |

A suffix follows, chosen by operation type:

- Read: `Nothing was changed. Try once more; if it fails again, tell the user.`
- Write: `The change may have been saved. Read the item again before you retry.`

Not-found errors from the server's own code gain a next step that contains no
stored names: `List '<name>' not found. Call reminders_lists_read for exact
names.` The quoted name is the caller's own input.

Date errors gain one example: `Date must be a real date, for example
"2026-01-31" or "2026-01-31 18:00:00".`

### Architecture

`eventCli.ts` throws a new `CliInternalError` with a `reason` instead of plain
`Error`. `handleAsyncOperation` takes the operation type and builds the text.
The original message goes to stderr only when `isDevelopmentMode()` is true, as
JSON parse errors can quote record content.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Return the raw message | Node's JSON parse errors include a snippet of the input, which can be private notes. |
| List the available list names in the error | Stored names are untrusted content. Errors are outside the untrusted envelope. |
| Retry automatically | A write could be applied twice. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| A model retries a write anyway | The write suffix comes last and says to read first. |
| Development mode changes messages in tests | Tests set and restore `NODE_ENV` and `DEBUG` explicitly, as existing tests do. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/utils/errorHandling.ts` | `CliInternalError`, `OperationKind`, message table |
| `src/utils/eventCli.ts` | Throw `CliInternalError`; fix `bin/run.cjs` to `dist/index.js` |
| `src/utils/reminderRepository.ts` | Not-found text |
| `src/validation/schemas.ts` | Date text |
| `src/tools/handlers/*.ts` | Pass `'read'` or `'write'` |
| `src/tools/index.ts` | Throw `McpError(ErrorCode.InvalidParams, 'Unknown tool: <name>')` |
| Matching `*.test.ts` files | Tests below |

### Steps

1. `type CliFailure = 'unreadable' | 'empty' | 'crashed' | 'spawn'` and
   `class CliInternalError extends Error { constructor(message: string, readonly
   reason: CliFailure) }`. It lives in `errorHandling.ts` to avoid a circular
   import.
2. Map in `eventCli.ts`: `parseCliJson` failure is `unreadable`; empty stdout is
   `empty`; stderr without the `Error:` prefix and empty stderr with a non-zero
   exit are `crashed`; `error.code` as a string such as `ENOENT` or `EACCES` is
   `spawn`.
3. Signature: `handleAsyncOperation(operation, operationName, kind)`, with
   `kind: 'read' | 'write'` required so that a new handler cannot omit it.
4. In development mode, keep today's text and append the suffix.
5. Validation, `CliUserError` and permission errors keep their text and get no
   suffix.

### Test plan

- One test per row of the behavior table, for a read and for a write.
- A CLI answer of `{"notes":"secret` produces an error without `secret` in the
  result and, outside development mode, without it on stderr.
- An unknown tool rejects with code -32602 through an SDK client.
- The missing-binary message contains `dist/index.js`.

### Acceptance

`System error occurred` no longer appears in `src/` outside tests.
