# Security review, December 2026

The server was reviewed twice on 29 December 2026, before version 2.0.0-alpha.0. This page lists what was found and what happened to it. Everything marked as fixed is fixed in 2.0.0-alpha.0.

| | |
| --- | --- |
| First review | by Claude, of the code and the release process at commit `d4658fb` |
| Second review | a scan with Anthropic's Claude Security plugin: whole repository, medium effort, commit `9877c88` |
| Findings of the scan | 28: none critical, none high, 2 medium, 26 low |
| Result | 22 fixed, 3 reduced, 3 left as they are |

Both reviews were made by AI, not by an independent security company. The scan was not repeated after the fixes. They were checked with automated tests, and the invitation path with a real event.

**The main risk** is prompt injection. Other people can write text in invitations and shared lists, and that text can try to give your assistant instructions. The server therefore asks you before deletions and invitations. Most findings are about ways to make that question misleading or to avoid it.

## What remains

| Finding | What can happen | What you can do |
| --- | --- | --- |
| F2, medium | New and edited items need no approval by default. Injected text could copy private data into a list or calendar that other people can read. This is a deliberate choice, because a question for every change is tiring. | Use [`--confirm all`](approving-changes.md) if you share lists or calendars with people you do not fully trust |
| F22, low | Other programs that you run can read the iCloud app-specific password from the Keychain. Only people who delete single occurrences of iCloud events need this password. | Revoke the password when you no longer need it |
| F24, low | Somebody who puts tens of megabytes of text in a shared list or calendar can make reads of everything fail. | Read one list or calendar by name, and delete the large items |

Three findings are reduced, but not fully closed:

| Finding | Before | Now |
| --- | --- | --- |
| F8 | An event could change between your approval and the invitation | The server makes no other change in that time, and compares the event again after your approval. A change from another device in the last moment is still possible |
| F12 | Deleting one occurrence could change another iCloud event with the same identifier and calendar name | The title must match too |
| F17 | A list renamed after your approval could lead to the deletion of another list | The server makes no other change in that time. A rename on another device in the last moment is still possible |

One more limit is not in the scan: the text of a new or changed item is visible for a moment in the list of running processes, while the server starts its helper.

## Fixed after the scan

| Finding | Problem | Fix |
| --- | --- | --- |
| F1, medium | Invisible characters could carry hidden private data out in an approved invitation | The question shows them as � |
| F3, F13, F21 | Questions and guest addresses were visible in the list of running processes | They are passed through standard input |
| F4 | The question about a list showed only its name, which can be changed without a question | It shows some of the reminders in the list |
| F5 | `--confirm invite` did not ask before an event with guests was deleted | It asks |
| F6 | `NODE_ENV=test` made the server run a helper from the current folder and ignore `SWIFT_BINARY_HASH` | The helper always comes from the installed package, and the hash is always checked |
| F7 | An address with look-alike letters could imitate a known one | Addresses with letters outside the English alphabet are refused |
| F9, F11 | With `--confirm all`, some questions showed only an identifier | They show the title |
| F10 | Reminders in a list could be exchanged while the question was open | The approval is valid only for the same reminders, and other changes wait |
| F14 | More kinds of quotation marks and wide blanks could imitate the end of a quoted text | They are replaced, and long blanks are counted |
| F15 | The question about an invitation did not say that the new guest sees the other guests | It lists them |
| F16 | Deleting an occurrence that was edited did not show its own title and guests | This is refused. The occurrence is deleted by its own identifier, with its own question |
| F18 | Notes could imitate the checklist section | Leftover markers are changed into ordinary text |
| F19 | One very long title or tag could fill a whole page of results | Long values are cut |
| F20 | A move to a list name that several lists share was skipped without a message | It is refused |
| F23 | Long new values could push the remark about other guests out of view | It is repeated at the end |
| F25 | Among calendars with the same name, the only writable one was chosen, even if it belonged to somebody else | The server chooses only your default one, or refuses |
| F26 | An iCloud calendar name with special characters could match another calendar | Names are decoded before they are compared |
| F27 | Checklist lines typed by hand could be deleted by the next change | They stay in the notes |
| F28 | An error message could show part of a stored note as if the server wrote it | The message no longer contains the text |

## Fixed after the first review

- An invitation could go to another event with the same title. The event is now found by its identifier.
- A new item could go to a calendar or list that somebody else shares under the same name.
- An event identifier chosen by the organizer could point outside its iCloud calendar.
- Notes with very long runs of spaces could stop the server for minutes.
- Line breaks in stored text could look like a part of the question. They now appear as ↵.
- npm could install other versions of the dependencies than the tested ones. A release now contains them.
