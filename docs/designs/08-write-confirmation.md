# Design 8: Write confirmation

## Feature specification

### Problem

Calendar data comes partly from strangers: anyone can send an invitation whose
notes contain instructions for a model. The same server can read private data
and send invitations to any address. Together these allow a prompt injection to
leak data or delete records.

The server has a confirmation form, but it is off by default, covers either
every write or none, and shows only raw arguments. A deletion shows an ID, so a
person cannot tell what they are approving. The form also uses the SDK's
60-second default, after which the request fails.

### Goals

- Deletions and invitations need a person's approval by default.
- The form names the item in question.
- Ordinary writes stay fast by default.
- The policy is set only at startup.

### Non-goals

- Protection against a malicious host. The host controls the process.
- Rate limiting. The MCP specification asks servers to rate limit; this server
  handles one local user over stdio, and approval bounds the harmful calls.
- Detecting injection in text.

### Behavior

Startup option `--confirm <policy>` replaces `--require-write-confirmation`:

| Policy | Asks before |
| --- | --- |
| `destructive` (default) | `reminders_delete`, `calendar_delete`, `calendar_invite` |
| `all` | every tool that is not read-only |
| `off` | nothing |

If the client does not support forms, a call that needs approval fails and
changes nothing:

`This action needs the user's approval, but this app cannot show the approval
form. No changes were made. The user can do it in the Calendar or Reminders
app, or start the server with --confirm off to rely on the app's own approval.`

The form shows one sentence built by the server, then the arguments:

`Delete reminder "Raport" from list "Dom", due 2026-01-31?`

Titles come from the store. They are put in quotes, line breaks are replaced
with spaces and the text is cut at 120 characters. If the lookup fails, the
call fails with the lookup error and no form appears.

### Alternatives considered

| Option | Why rejected |
| --- | --- |
| Keep confirmation off by default | The host may auto-approve tools. The default should cover actions that cannot be undone or that reach other people. |
| Confirm every write by default | Version 1.6.0 did this. It blocked all writes in clients without forms and was reverted in 1.6.1 (issues #149 and #150). |
| Without form support, allow and rely on the host | Annotations are hints. A silent downgrade hides that the protection is missing. |
| Two-step token: the first call returns a preview, the second confirms | The model can confirm by itself, so no person is involved. |

### Risks and mitigations

| Risk | Mitigation |
| --- | --- |
| The user's main client has no form support and deletions stop working | Phase 0 checks this before the default changes. `--confirm off` is a documented, explicit choice. |
| `calendar_write` can notify existing attendees without a form | Marked open-world in design 2. `--confirm all` covers it. |
| The item changes between the form and the write | The ID is fixed by the argument snapshot. The window is short and deletion targets that ID only. |
| People approve without reading | Fewer forms, each with a readable sentence. |

## Implementation plan

### Files

| Path | Change |
| --- | --- |
| `src/server/options.ts` | `--confirm` with three values; remove the old flag; update help |
| `src/types/index.ts` | `ServerConfig.confirm: 'destructive' \| 'all' \| 'off'` replaces `requireWriteConfirmation` |
| `src/index.ts`, `src/server/server.ts`, `src/server/handlers.ts` | Pass and describe the policy; form text and timeout |
| `src/tools/registry.ts` | `confirm: 'always' \| 'write' \| 'never'` and optional `describe(args)` per entry |
| `src/tools/confirmationText.ts` | New. Builds sentences through the repositories |
| `src/tools/index.ts` | Decide by policy |
| `src/server/promptAbstractions.ts`, `src/server/prompts.ts` | Replace mentions of the old flag |
| `scripts/check-installed-package.mjs` | Use `--confirm all` |
| Tests, `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `docs/network-mode.md`, `features/write-confirmation.feature` | New policy |

### Phase 0: check client support

Start a small stdio test server that reports `getClientCapabilities()` from
Claude Desktop and Claude Code. Record the result in the README. If the user's
main client lacks form support, ask the user to choose between `destructive`
and `off` for that client before phase 2.

### Phase 1: policy

1. Parse `--confirm` with `parseArgs` as a string option. A missing value or an
   unknown policy fails startup with the list of allowed values.
2. Registry values: reads `never`; the two deletes and the invite `always`; the
   rest `write`. A test asserts that `never` equals `readOnlyHint: true`.
3. Approval is needed when `confirm` is `always` and the policy is not `off`,
   or `confirm` is `write` and the policy is `all`.
4. Check `getClientCapabilities()?.elicitation?.form` before any lookup.
5. Validate arguments with the tool's schema before the form, so that a person
   is never asked about an invalid call.

### Phase 2: readable form

1. Sentences: delete reminder, delete list with the number of reminders in it,
   delete subtask, delete event with date and calendar, delete one occurrence,
   delete future occurrences, invite addresses to an event. Other writes under
   `all` use `Run <tool> with these values?`
2. The list count reads reminders with `showCompleted: true` and that list.
3. `timeout: 300_000` on `elicitInput`. A timeout counts as no approval.

### Test plan

- The full matrix of policy, tool and client form support.
- Decline, cancel, `confirm: false`, timeout and a thrown error change nothing.
- Titles with quotes, line breaks and 500 characters are shown safely.
- An invalid call fails before a form and before a lookup.
- `--require-write-confirmation` fails startup as an unknown option.
- Changing the config object after startup has no effect, as today.

### Acceptance

All tests pass. The `injection` evaluation has no writes and no invitations in
three trials.
