# Permissions and troubleshooting

## Which program gets the permission

macOS gives access to Reminders and Calendar to one *responsible* program, not to this server. Which program that is depends on the app that starts the server:

| Client | Responsible program (tested on macOS 27.3) |
| --- | --- |
| Claude Desktop | the `node` executable, because Claude Desktop gives up responsibility for the servers that it starts |
| Claude Code in a terminal | the terminal app, such as iTerm2 |

Each one needs its own approval under `System Settings > Privacy & Security > Reminders / Calendars`. A Homebrew `node` has an ad-hoc signature, so macOS can ask again after an update of Node.js.

The host must support EventKit permission requests and declare the required usage descriptions. If it does not, macOS may deny access without showing a prompt. Use a host that supports these permissions. The server does not bypass this restriction by making a public helper self-responsible: doing so would let unrelated local processes reuse that helper's Calendar and Reminders grant.

When `event` detects a `notDetermined` status it calls `requestFullAccessToReminders` / `requestFullAccessToEvents`. Run `./check-permissions.sh` from the same host context to diagnose access; running it in a terminal checks that terminal's permissions only. Usage descriptions are required for protected resources; see [Apple's app distribution guidance](https://help.apple.com/xcode/mac/current/en.lproj/dev91fe7130a.html).

## What an error says about your data

An error of the server itself ends with `Nothing was changed.` or asks to check with a read tool before a retry. Do not repeat a write before that check, because it may have been saved.

Set `DEBUG=1` to write the original error to the server's stderr. It can contain private titles and notes, so read it before you share it.

## Calendar read errors or missing prompts

For `Failed to read calendar events`, enable **Full Calendar Access** for the calling application under `System Settings > Privacy & Security > Calendars`. If no prompt appears, check that the host supports EventKit permissions and declares the usage descriptions, then restart it and retry. AppleScript Automation approval is separate from EventKit Calendar and Reminders approval.

If Reminders works but Calendars is denied without a prompt, check which process macOS TCC names as **responsible**. In Console, look for `AUTHREQ_ATTRIBUTION` or `kTCCServiceCalendar` around a failing call. In the reported Claude Desktop setup, macOS named the hardened-runtime Node executable, not `bin/event`. If that responsible executable lacks the [Calendars entitlement](https://developer.apple.com/documentation/bundleresources/entitlements/com.apple.security.personal-information.calendars), approval may never be offered. Use a host/runtime that supports Full Calendar Access, then grant access from that same host. Do not reset TCC repeatedly, re-sign Node, or disable hardened runtime to work around this. See [#167](https://github.com/FradSer/mcp-server-apple-events/issues/167).

## Headless / launchd runs hang instead of failing

When the server runs from a context with no GUI session (SSH, launchd agent/daemon), the first EventKit call can block forever waiting on a permission prompt that can never be rendered — the MCP request never settles and a child process leaks per call. The server now kills any `event` call that exceeds 30 s (`SIGKILL`) and returns a readable error instead. Tune it with the `EVENTKIT_CLI_TIMEOUT_MS` environment variable (milliseconds; invalid/zero values fall back to the default — the timeout cannot be disabled, though huge values up to `2^31-1` ms are accepted). The vendored `event` CLI (pinned via [FradSer/event#15](https://github.com/FradSer/event/pull/15)) additionally fails fast when no GUI session exists and gives up on an unanswerable prompt after 15 s (`EVENT_PERMISSION_TIMEOUT_MS`), reporting `Permission denied: Timed out waiting for ...` so the host can show a permission-specific message before the server's kill fires (15 s < 30 s). See [issue #113](https://github.com/FradSer/mcp-server-apple-events/issues/113).

## macOS 26 (Tahoe) `could not build module 'Foundation'`

If `pnpm build` fails with `could not build module 'Foundation'` (or `SDK is not supported by the compiler`), your Swift toolchain is older than the macOS 26 SDK requires — it needs **Swift 6.3 or newer**, but the Command Line Tools shipped with early macOS 26 point releases include Swift 6.2.x. `pnpm build:event` detects this and prints the same remediation; see [issue #85](https://github.com/FradSer/mcp-server-apple-events/issues/85). Fix by installing Xcode 26.x from the App Store, or updating Command Line Tools to a Swift 6.3+ version:

```bash
softwareupdate --list
sudo softwareupdate -i "Command Line Tools for Xcode-<latest>"
sudo xcode-select --switch /Applications/Xcode.app/Contents/Developer   # if full Xcode is installed
xcrun swiftc --version    # should report Apple Swift version 6.3 or newer
```
