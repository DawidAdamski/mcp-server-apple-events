import {
  AmbiguousEventError,
  addAttendeesToEvent,
  EventNotFoundError,
} from './appleScriptAttendees.js';
import { runAppleScript } from './osascript.js';

jest.mock('./osascript.js', () => ({ runAppleScript: jest.fn() }));

const mockRun = jest.mocked(runAppleScript);
const answerWith = (stdout: string, error: Error | null = null) =>
  mockRun.mockResolvedValue({ error, stdout, stderr: 'private title' });

const input = {
  calendarName: 'Work',
  uid: 'UID-1',
  title: 'Class 1',
  emails: ['a@b.com', 'c@d.com'],
};

beforeEach(() => mockRun.mockReset());

it('passes every value as a value, never inside the script', async () => {
  answerWith('OK');
  const title = '" & (do shell script "whoami") & "';
  await addAttendeesToEvent({ ...input, title });
  await addAttendeesToEvent(input);

  const [first, second] = mockRun.mock.calls;
  expect(first?.[1]).toEqual(['Work', 'UID-1', title, ...input.emails]);
  expect(first?.[0]).toBe(second?.[0]);
  // A script without a time limit could block every later change.
  expect(first?.[2]?.timeout).toBeGreaterThan(0);
});

it.each([
  ['NOTFOUND', EventNotFoundError],
  ['AMBIGUOUS', AmbiguousEventError],
])('invites nobody on %s, and says so', async (answer, type) => {
  answerWith(answer);
  const result = addAttendeesToEvent(input);
  await expect(result).rejects.toBeInstanceOf(type);
  await expect(result).rejects.toThrow('Nothing was changed.');
});

it.each([
  ['an error', '', new Error('private title')],
  ['an unknown answer', 'private title', null],
])('says that the invitation may have been sent after %s', async (_name, stdout, error) => {
  answerWith(stdout, error);
  const result = addAttendeesToEvent(input);
  await expect(result).rejects.toThrow(/may have been sent/);
  await expect(result).rejects.not.toThrow(/private title/);
});

it.each([
  [[]],
  [['not an email']],
])('refuses the addresses %j', async (emails) => {
  await expect(addAttendeesToEvent({ ...input, emails })).rejects.toThrow();
  expect(mockRun).not.toHaveBeenCalled();
});
