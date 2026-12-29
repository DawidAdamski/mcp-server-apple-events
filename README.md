# Apple Events MCP Server

![Version 2.0.0-alpha.0](https://img.shields.io/badge/version-2.0.0--alpha.0-blue) ![License: MIT](https://img.shields.io/badge/license-MIT-green)

**Manage Apple Reminders and Calendar on your Mac by talking to Claude.**

This project connects Claude, or another AI app that supports [MCP](https://modelcontextprotocol.io), to the Reminders and Calendar apps that you already use. You say what you need, and the change appears on your Mac, iPhone and every other device that syncs with it.

## What you can say

- "Remind me tomorrow at 5 PM to buy groceries, with an alert one hour before."
- "What is overdue on my Work list?"
- "Add milk, eggs and bread as a checklist to Grocery shopping."
- "Remind me to call Mum every Sunday."
- "What is on my calendar next week? When do I have two free hours?"
- "Move the dentist to Thursday at 10."
- "Invite alex@example.com to Team standup."

It works with every account that you use in Reminders and Calendar, such as iCloud, Google and Exchange.

## Is it safe?

- **It asks first.** Before it deletes a reminder, a list or an event, or sends an invitation, you see a question with the name of the item. Without your approval nothing happens. Smaller changes, such as new reminders or edited notes, run without a question. You can [make it ask every time](docs/approving-changes.md).
- **It runs on your Mac.** The project has no server of its own and collects no data. What Claude reads becomes part of your conversation, so it goes to the company that runs your AI app.
- **You give the permission.** macOS asks whether to allow access to Reminders and Calendar. You can take it back at any time in System Settings.
- **Be careful with invitations and shared lists.** Other people can write text in them that tries to give Claude instructions, for example to copy your plans into a list that they can read. Read the question before you approve it. If you share lists or calendars with people you do not fully trust, [turn on questions for every change](docs/approving-changes.md).

## Install

You need:

- a Mac with Apple silicon (M1 or later) and macOS 14 or later
- [Node.js](https://nodejs.org) 20 or later

It does not work on Linux, Windows or Macs with an Intel processor. Reminders and Calendar can only be reached through macOS.

Open the Terminal app and paste:

```bash
npm install -g https://github.com/DawidAdamski/mcp-server-apple-events/releases/download/v2.0.0-alpha.0/apple-events-mcp.tgz
```

Then connect your app.

### Claude Desktop

1. Paste this in Terminal. It prints the settings for your Mac:

   ```bash
   node -p 'JSON.stringify({ mcpServers: { "apple-reminders": { command: process.argv[1], args: [process.argv[2]] } } }, null, 2)' "$(which node)" "$(npm root -g)/apple-events-mcp/dist/index.js"
   ```

2. In Claude Desktop, open **Settings → Developer → Edit Config** and paste the printed text into the file. If the file already has `mcpServers`, add only the `apple-reminders` part to it.
3. Quit Claude Desktop with Cmd+Q and open it again.

### Claude Code

```bash
claude mcp add apple-reminders -s user -- "$(which node)" "$(npm root -g)/apple-events-mcp/dist/index.js"
```

### First use

Ask: "What is on my calendar today?" macOS asks for access, and you choose **Allow**. If no question appears, or it does not work, see [Permissions and troubleshooting](docs/troubleshooting.md).

## What it cannot do

- It cannot create repeating calendar events. Repeating reminders work.
- It cannot move an event to another calendar.
- Tags and checklists appear in the notes of the reminder, not as the tags and subtasks of the Reminders app.

## About the project

This is an open source project maintained by Dawid Adamski. Version 2 is a preview: it works, but details can still change. The [changelog](CHANGELOG.md) lists what is new, and you can report a problem in [Issues](https://github.com/DawidAdamski/mcp-server-apple-events/issues).

It started from [mcp-server-apple-events](https://github.com/FradSer/mcp-server-apple-events) by Frad LEE. The license is [MIT](LICENSE). The project is not affiliated with Apple or Anthropic.

## More

- [Approving changes](docs/approving-changes.md)
- [Permissions and troubleshooting](docs/troubleshooting.md)
- [Security review](docs/security-review.md): what was found, fixed and left
- [Upgrading from version 1](docs/upgrading-to-2.md)

For developers: [building and testing](docs/development.md), [tool reference](docs/tools.md).
