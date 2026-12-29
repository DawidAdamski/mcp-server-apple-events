# Apple Events MCP Server

![Version 2.0.0-alpha.0](https://img.shields.io/badge/version-2.0.0--alpha.0-blue) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

English | [简体中文](README.zh-CN.md)

Lets Claude and other MCP clients read and change your **Apple Reminders** and **Calendar** on macOS. You ask in plain language, for example:

```text
Remind me tomorrow at 5 PM to buy groceries, with an alert one hour before.
Show my overdue reminders in the "Work" list.
Add milk, eggs and bread as a checklist to "Grocery shopping".
What is on my calendar next week?
Invite alex@example.com to "Team standup".
```

- **Reminders:** alarms, places, repeat rules, priorities, tags, checklists and lists.
- **Calendar:** events, alarms, availability and invitations, in every account that your Mac syncs.
- **Safe by default:** the server asks you before it deletes something or sends an invitation.
- **Local:** it uses Apple's EventKit on your Mac. What the assistant reads becomes part of your conversation with it.

## Install

You need macOS 14 or later and Node.js 20 or later.

### From a release

```bash
npm install -g https://github.com/DawidAdamski/mcp-server-apple-events/releases/download/v2.0.0-alpha.0/apple-events-mcp.tgz
```

[Other versions](https://github.com/DawidAdamski/mcp-server-apple-events/releases). The package contains a built helper with an ad-hoc signature, not an Apple Developer ID. `SOURCES.txt` in the release names the exact commits it was built from.

### From source

This also needs pnpm and the Xcode Command Line Tools with Swift 6.3 or later.

```bash
git clone --recurse-submodules https://github.com/DawidAdamski/mcp-server-apple-events.git
cd mcp-server-apple-events
pnpm install && pnpm build
```

## Connect a client

Use the full path to `node` and to `dist/index.js`. For a release, `npm root -g` shows the folder that contains `apple-events-mcp/dist/index.js`.

**Claude Code**

```bash
claude mcp add apple-reminders -s user -- node /absolute/path/to/dist/index.js
```

**Claude Desktop** (Settings → Developer → Edit Config), **Cursor** and most other clients:

```json
{
  "mcpServers": {
    "apple-reminders": {
      "command": "/opt/homebrew/bin/node",
      "args": ["/absolute/path/to/dist/index.js"]
    }
  }
}
```

Then quit the app completely and open it again.

At the first use macOS asks for access to Reminders and Calendar. If it does not ask, or access fails, see [Permissions and troubleshooting](docs/troubleshooting.md).

## Approve changes

**By default the server asks you to approve deletions, invitations, and changes to events that have attendees.** Other changes run without a question. Set the policy with `--confirm`:

| Policy | Asks before |
| --- | --- |
| `invite` | an invitation; a change to an event that has attendees |
| `destructive` (default) | the above, and deletion of a reminder, list or event |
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

The question names the item and shows what other people will receive. It appears as an [MCP form](https://modelcontextprotocol.io/specification/2025-11-25/client/elicitation), or as a macOS dialog if the client has no forms. In network mode there is no dialog, so a client without forms cannot make these changes.

| Client (tested December 2026) | Question | Longest tool call |
| --- | --- | --- |
| Claude Code 2.1 | form in the terminal | over 180 seconds |
| Claude Desktop | macOS dialog | 180 seconds |

The change runs only if you approve within 170 seconds. It does not run if the item changed in the meantime, or if the question is longer than 4,000 characters in a form or 1,000 in a dialog.

Reminders and events can contain text written by other people. The server marks it as untrusted, but that alone does not stop a model from following it. Keep the questions on.

## Tools

| Tool | What it does |
| --- | --- |
| `reminders_read`, `reminders_lists_read` | Find reminders; show lists |
| `reminders_write`, `reminders_subtasks_write`, `reminders_lists_write` | Create and change reminders, checklists and lists |
| `reminders_delete`, `reminders_lists_delete` | Delete a reminder, or a list with its reminders |
| `calendar_read`, `calendar_calendars_read` | Find events; show calendars |
| `calendar_write` | Create and change events |
| `calendar_invite` | Invite people to an event |
| `calendar_delete` | Delete an event, one occurrence or a series |

You can safely allow the `_read` tools in your client. Keep the client's own question for `_delete` and `calendar_invite`.

### Limits

- Tags and checklists are stored as text in the reminder's notes. They are not the tags and subtasks of the Reminders app.
- The server cannot create repeating events or move an event to another calendar.
- Deleting one later occurrence of a series works only for iCloud calendars and [needs an app-specific password](docs/tools.md#attendees-and-single-occurrences).

## More documentation

- [Tool reference](docs/tools.md): fields, examples, results and prompts
- [Permissions and troubleshooting](docs/troubleshooting.md)
- [Upgrading from 1.x](docs/upgrading-to-2.md): tool and field names changed
- [Network mode](docs/network-mode.md) (experimental): read a synchronized copy on Linux or another Mac
- [Development](docs/development.md) and [design documents](docs/designs/README.md)

## License

[MIT](LICENSE). This is an independent continuation of [mcp-server-apple-events](https://github.com/FradSer/mcp-server-apple-events) by Frad LEE, and it uses the [`event`](https://github.com/FradSer/event) command-line tool from the same author.
