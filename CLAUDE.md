# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
# Install dependencies and build bin/event
pnpm install

# Build TypeScript and the Swift helper (required before running)
pnpm build

# Run all tests
pnpm test

# Test the Swift helper; opens no private data
pnpm test:helper

# Run a single test file
pnpm test -- src/path/to/file.test.ts

# Run tests matching a pattern
pnpm test -- --testNamePattern="pattern"

# Format and lint with Biome, then ESLint (size limits, promises), then typecheck
pnpm lint

# Combined lint + typecheck
pnpm check
```

## Architecture

This is an MCP (Model Context Protocol) server providing native macOS integration with Apple Reminders and Calendar via EventKit. It is an independent fork of FradSer/mcp-server-apple-events (MIT) and is not published to npm.

Two backends exist. `src/utils/repositoryFactory.ts` selects one per process from `EVENT_BACKEND_MODE`: `cli` (default, local EventKit) or `network` (opt-in encrypted AppleSyncKit snapshot, see `docs/network-mode.md`). In `cli` mode, attendees go through AppleScript and single-occurrence exceptions through CalDAV.

### Layer Structure

```text
src/
├── index.ts              # Entry point: loads config, starts server
├── server/
│   ├── server.ts         # MCP server setup with stdio transport
│   ├── handlers.ts       # Request handler registration (tools, prompts)
│   ├── approval.ts       # Asks the user through an MCP form or the dialog
│   ├── nativeDialog.ts   # macOS dialog for clients without forms
│   ├── prompts.ts        # Prompt template definitions and builders
│   └── promptAbstractions.ts
├── tools/
│   ├── definitions.ts    # MCP tool schemas
│   ├── index.ts          # Tool routing: dispatches to handlers
│   ├── pagination.ts     # Pages and cursors for list reads
│   ├── records.ts        # Returned records: concise, full, sort keys
│   ├── outputSchemas.ts  # Published result schemas
│   ├── describe.ts       # Approval questions; cleans stored text
│   └── handlers/         # Domain-specific CRUD handlers
│       ├── reminderHandlers.ts
│       ├── subtaskHandlers.ts
│       ├── listHandlers.ts
│       ├── calendarHandlers.ts
│       └── shared.ts     # Shared helpers (extractAndValidateArgs, createStructuredToolResult; static summary + untrusted record envelope)
├── utils/
│   ├── eventCli.ts       # Runs the Swift helper bin/event, parses raw JSON
│   ├── reminderRepository.ts  # Repository pattern for reminders
│   ├── calendarRepository.ts  # Repository pattern for calendar events
│   ├── binaryValidator.ts     # Secure binary path validation
│   ├── errorHandling.ts       # Centralized async error wrapper (CliUserError / CliPermissionError)
│   ├── helpers.ts             # CLI argument builders (addOptionalArg, nullToUndefined)
│   ├── tagUtils.ts            # TS-side tag parsing/writing in the reminder notes field
│   └── subtaskUtils.ts        # TS-side subtask parsing/writing in the reminder notes field
├── validation/
│   └── schemas.ts        # Zod schemas for input validation
└── types/
    └── index.ts          # TypeScript interfaces and type constants
```

The Swift helper lives in `helper/`, a Swift package without third-party
dependencies: `Command.swift` holds the entry point, `*Commands.swift` the
commands, `ReminderEdit.swift` and `EventEdit.swift` the changes, and
`Records.swift` the JSON output. `scripts/build-event.mjs` builds it for arm64
and x86_64, links `scripts/event-Info.plist` into the `__TEXT,__info_plist`
section, writes `bin/event`, and signs it with the hardened runtime and
`scripts/event.entitlements`, which EventKit access needs.

### Data Flow

1. MCP client sends tool call via stdio
2. `handlers.ts` routes to `handleToolCall()` in `tools/index.ts`
3. Tool router dispatches to specific handler (e.g., `handleCreateReminder`)
4. Handler validates input via Zod schema, calls repository
5. Repository calls `executeEventCliJson()` / `executeEventCliPlain()`, which spawn `bin/event` for EventKit operations
6. The `event` CLI performs the EventKit operations and prints either raw JSON to stdout or a plain status line ("Reminder deleted successfully"). Errors land on stderr as `Error: <message>` with a non-zero exit code.
7. Response flows back through layers as `CallToolResult`

### Permission Handling

The `event` CLI requests EventKit permissions via the native APIs (`requestFullAccessToReminders` / `requestFullAccessToEvents`). When access is denied, restricted, or write-only, it emits an `Error: Permission denied: …` line on stderr; `eventCli.ts` maps that into a domain-typed `CliPermissionError` (`'reminders'` or `'calendars'`) which the host surfaces verbatim.

`eventCli.ts` launches the validated `bin/event` directly and preserves macOS attribution to the calling application. Do not reintroduce responsibility-disclaim helpers: a public self-responsible CLI lets unrelated local processes reuse its prior EventKit grant. Each host must support EventKit permission requests, including the required usage descriptions; hosts that cannot request access fail without bypassing TCC.

### Swift Bridge

The helper in `helper/` runs one command and exits. TypeScript spawns it with raw flag args; no JSON envelope is used:

```typescript
// `event` prints raw JSON to stdout; errors land on stderr with non-zero exit.
const reminders = await executeEventCliJson<ReminderJSON[]>([
  'reminders',
  'list',
  '--include-completed',
  '--json',
]);
```

Non-JSON commands (e.g. `event reminders delete`) call `executeEventCliPlain` instead, which returns the trimmed stdout text.

Rules for the Swift code:

- Check every option before `Access.withStore`, so that a wrong command changes nothing.
- Convert `EKEvent` and `EKReminder` to records inside `withStore`. They lose their fields when the store is released.
- Keep the prefixes in `HelperError`; `eventCli.ts` reads them.
- Keep the package free of third-party dependencies.

## Key Patterns

### Zod Schema Validation

All handler inputs are validated through Zod schemas in `validation/schemas.ts`.

### Repository Pattern

Data access is abstracted through repositories (`reminderRepository.ts`, `calendarRepository.ts`) that handle CLI execution and response mapping.

### Error Handling

Use `handleAsyncOperation()` wrapper from `errorHandling.ts` for consistent error formatting:

```typescript
return handleAsyncOperation(async () => {
  // operation logic
}, "operation description");
```

Only `ValidationError`, `CliUserError` and `CliPermissionError` texts reach the model. For anything that may hold private text, throw `CliInternalError(summary, detail)`; `detail` goes to stderr in development mode only.

Code that throws after a failed step states the outcome with `outcomeText(mayHaveChanged)`. This is correct only while every handler makes at most one changing call, and makes it last (`src/tools/outcomes.test.ts`).

## Testing

- Tests use Jest with `@swc/jest`; type checking runs separately via `tsc --noEmit`
- Mock the CLI executor in `src/utils/__mocks__/eventCli.ts` (`jest.mock('./eventCli.js')`)
- Coverage thresholds live in `jest.config.mjs` (currently 93/78/97/94 statements/branches/functions/lines)
- `src/__tests__/build-event.test.ts` pins the build script, Info.plist and entitlements; `scripts/check-universal-event.sh` checks the built program
- `pnpm test:helper` runs the Swift tests (Swift Testing)
- `src/utils/projectUtils.ts` is excluded from coverage (import.meta.url incompatible with Jest)

### Notes Field Conventions

Subtasks and tags are stored in the reminder notes field using structured formats:

```text
User notes here...

[#tag1] [#tag2]

---SUBTASKS---
[ ] {a1b2c3d4} First subtask
[x] {e5f6g7h8} Completed subtask
---END SUBTASKS---
```

When modifying notes programmatically, preserve existing tags and subtasks unless explicitly updating them.

## Critical Constraints

- **macOS only**: Requires EventKit framework
- **Permission handling**: Swift layer manages `EKEventStore.authorizationStatus()`
- **Binary security**: Path validation in `binaryValidator.ts` restricts allowed binary locations
- **Date formats**: Prefer `YYYY-MM-DD HH:mm:ss` for local time, ISO 8601 with timezone for UTC

## Prompt System

### Confidence and Write Confirmation

All prompts use a three-tier confidence system for recommendations. Confidence ranks proposed actions; it never authorizes a write:

- **HIGH CONFIDENCE (>80%)**: Present a recommendation with exact MCP tool arguments and wait for fresh human approval through the server-requested MCP form elicitation
- **MEDIUM CONFIDENCE (60-80%)**: Provide recommendations in tool-ready format with rationale
- **LOW CONFIDENCE (<60%)**: Use AskUserQuestion tool to present options to the user
- The server asks the user before deletions, invitations and changes to events with attendees (`--confirm destructive`, the default). Other policies: `invite`, `all`, `off`.
- It asks through an MCP form, or through a macOS dialog when the client has no forms. Without approval nothing changes.

### Example: reminder-review-assistant Prompt Output

**HIGH Confidence Action (requires confirmation)**:

```
### Action queue

**HIGH CONFIDENCE (>80%) — Awaiting confirmation**

Recommendation: Mark "Complete project documentation" as complete
  - Tool: reminders_write, action: update, id: D15A5A2B-EEDB-42DB-A368-9748F1400326, isCompleted: true
  - Rationale: Note contains complete research content, task appears finished
```

**LOW Confidence Action (should use AskUserQuestion)**:

Instead of text like:
```
**LOW CONFIDENCE (<60%) — Need confirmation**
- [LOW, 45%] Delete unclear tasks in Ideas list
```

Should trigger:
```
[AskUserQuestion tool call with:
  question: "Found 3 tasks with unclear titles in Ideas list. What should we do with them?"
  options: [
    { label: "Delete all", description: "Remove tasks: 'Task A', 'Task B', etc." },
    { label: "Keep for now", description: "Leave them in the list, review later" },
    { label: "Show me details", description: "I'll review each one individually" }
  ]
]
```

### Key Prompt Constraints

- HIGH confidence actions MUST result in exact recommendations that remain pending until a human confirms them, through the server's question or through the host
- LOW confidence decisions MUST use AskUserQuestion tool, not text questions
- No text-based questions should appear in final output - use AskUserQuestion for low-confidence choices and server-requested MCP form elicitation for write approval
- Updates and deletions require fresh human confirmation regardless of confidence, through the server's question when the policy covers them and otherwise through the host
- New reminders should only be created when explicitly requested by the user

