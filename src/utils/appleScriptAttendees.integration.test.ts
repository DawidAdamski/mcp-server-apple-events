/**
 * Drives the real Calendar app, so it needs a logged-in session and the macOS
 * Automation permission. It runs with APPLESCRIPT_E2E=1 only, and it names an
 * event that does not exist, so nobody gets an invitation.
 */

import {
  addAttendeesToEvent,
  EventNotFoundError,
} from './appleScriptAttendees.js';

const live = process.env.APPLESCRIPT_E2E === '1' ? it : it.skip;

live(
  'reports an event that Calendar does not have',
  async () => {
    await expect(
      addAttendeesToEvent({
        calendarName: process.env.APPLESCRIPT_E2E_CALENDAR ?? 'Calendar',
        uid: 'MCP-TEST-NO-SUCH-UID',
        title: 'MCP test',
        emails: ['nobody@example.com'],
      }),
    ).rejects.toBeInstanceOf(EventNotFoundError);
  },
  30000,
);
