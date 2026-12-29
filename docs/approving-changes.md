# Approving changes

**By default the server asks you to approve deletions, invitations, and changes to events that have attendees.** Other changes run without a question. Set the policy with `--confirm`:

| Policy | Asks before |
| --- | --- |
| `invite` | an invitation; a change to an event that has attendees, or its deletion |
| `destructive` (default) | the above, and every deletion of a reminder, list or event |
| `all` | every change |
| `off` | nothing. A prompt injection can then delete items and send invitations, unless your MCP client asks |

For example, to approve every change:

```json
{
  "command": "node",
  "args": ["/absolute/path/to/dist/index.js", "--confirm", "all"]
}
```

The policy is fixed at startup. Tool arguments, stored content and environment variables cannot change it. The old `--require-write-confirmation` flag stops the server with an error; use `--confirm all`.

**Use `all` if you share lists or calendars with people you do not fully trust.** With the other policies, new and edited items need no approval, and a new item in a shared list or calendar is visible to everyone who shares it. macOS does not tell the server which lists are shared, so it cannot ask only for those.

The question names the item, shows what guests will receive, and says when a deletion can send a cancellation. The sign ↵ marks a line break in stored text, and � marks a character that would be invisible.

While a question is open, other changes wait. An address with letters outside the English alphabet is refused, because it can imitate one that you know. Add such guests in the Calendar app. It appears as an [MCP form](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), or as a macOS dialog if the client has no forms.

| Client (tested December 2026) | Question | Longest tool call |
| --- | --- | --- |
| Claude Code 2.1 | form in the terminal | over 180 seconds |
| Claude Desktop | macOS dialog | 180 seconds |

The change runs only if you approve within 170 seconds. It does not run if the item changed in the meantime, or if the question is longer than 4,000 characters in a form or 1,000 in a dialog.

Reminders and events can contain text written by other people. The server marks it as untrusted, but that alone does not stop a model from following it. Keep the questions on.
