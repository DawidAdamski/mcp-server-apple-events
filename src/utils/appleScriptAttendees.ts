/**
 * appleScriptAttendees.ts
 * Adds attendees to an existing event through the Calendar app, which makes
 * the calendar server send the invitations. EventKit cannot do this:
 * `EKCalendarItem.attendees` is read-only.
 *
 * It needs a logged-in session and the macOS Automation permission. In return
 * it needs no password, and Calendar keeps the attendees that exist already.
 */

import { execFile } from 'node:child_process';
import { VALIDATION } from './constants.js';
import { CliUserError, outcomeText } from './errorHandling.js';

/** Extends CliUserError, because the caller can act on each of these. */
export class AppleScriptAttendeeError extends CliUserError {}
export class EventNotFoundError extends AppleScriptAttendeeError {}
export class AmbiguousEventError extends AppleScriptAttendeeError {}

export interface AddAttendeesInput {
  calendarName: string;
  /** The iCalendar UID. A title and a day could name another event. */
  uid: string;
  /** Checked again in Calendar before anyone is invited. */
  title: string;
  emails: string[];
}

// Every value is an argument and never a part of the script. Two calendars can
// share a name, so the script looks in all of them and accepts one match only.
const SCRIPT = `on run argv
  set calendarName to item 1 of argv
  set eventUid to item 2 of argv
  set eventTitle to item 3 of argv
  set matches to {}
  tell application "Calendar"
    repeat with candidate in (every calendar whose name is calendarName)
      try
        set found to event id eventUid of candidate
        if summary of found is eventTitle then set end of matches to found
      on error number -1728
        -- This calendar does not have the event.
      end try
    end repeat
    if (count of matches) is 0 then return "NOTFOUND"
    if (count of matches) is greater than 1 then return "AMBIGUOUS"
    set target to item 1 of matches
    repeat with i from 4 to count of argv
      set address to item i of argv
      tell target to make new attendee at end of attendees with properties {email:address, display name:address}
    end repeat
  end tell
  return "OK"
end run`;

const runScript = (values: string[]): Promise<string> =>
  new Promise((resolve, reject) => {
    execFile(
      '/usr/bin/osascript',
      // After "--" a value that starts with "-" is not an option.
      ['-e', SCRIPT, '--', ...values],
      (error, stdout) => {
        if (error) reject(error);
        else resolve(String(stdout ?? '').trim());
      },
    );
  });

const unconfirmed = () =>
  new AppleScriptAttendeeError(
    'Calendar did not confirm the invitation. Automation access may be missing ' +
      '(System Settings → Privacy & Security → Automation). The invitation may ' +
      'have been sent. Check attendees with calendar_read before you retry.',
  );

export const addAttendeesToEvent = async ({
  calendarName,
  uid,
  title,
  emails,
}: AddAttendeesInput): Promise<void> => {
  if (emails.length === 0) {
    throw new AppleScriptAttendeeError('Provide at least one attendee to add.');
  }
  for (const email of emails) {
    if (!VALIDATION.ATTENDEE_EMAIL_PATTERN.test(email)) {
      throw new AppleScriptAttendeeError(
        `"${email}" is not a valid email address.`,
      );
    }
  }

  // Errors carry neither process output nor stored names, because both can
  // hold text that a stranger wrote.
  const answer = await runScript([calendarName, uid, title, ...emails]).catch(
    () => {
      throw unconfirmed();
    },
  );
  if (answer === 'NOTFOUND') {
    throw new EventNotFoundError(
      `Calendar found no matching event. ${outcomeText(false)} The user can invite people in the Calendar app.`,
    );
  }
  if (answer === 'AMBIGUOUS') {
    throw new AmbiguousEventError(
      `Several calendars with the same name hold this event. ${outcomeText(false)} The user can invite people in the Calendar app.`,
    );
  }
  if (answer !== 'OK') throw unconfirmed();
};
