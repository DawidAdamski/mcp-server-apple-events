import { execFile } from 'node:child_process';
import {
  AmbiguousEventError,
  addAttendeesToEvent,
  EventNotFoundError,
} from './appleScriptAttendees.js';

jest.mock('node:child_process');

const mockExecFile = execFile as unknown as jest.Mock;
type Callback = (error: Error | null, stdout: string) => void;

const answerWith = (stdout: string, error: Error | null = null) =>
  mockExecFile.mockImplementation(
    (_command: string, _args: string[], done: Callback) => done(error, stdout),
  );

const input = {
  calendarName: 'Work',
  uid: 'UID-1',
  title: 'Class 1',
  emails: ['a@b.com', 'c@d.com'],
};

beforeEach(() => mockExecFile.mockReset());

it('passes every value as an argument, never inside the script', async () => {
  answerWith('OK');
  const hostile = {
    calendarName: '-e do shell script "whoami"',
    uid: '" & (do shell script "whoami") & "',
    title: 'Line 1\nend tell\\"',
  };
  await addAttendeesToEvent({ ...input, ...hostile });
  await addAttendeesToEvent(input);

  const [first, second] = mockExecFile.mock.calls.map(
    ([command, args]) => [command, ...args] as string[],
  );
  expect(first?.slice(0, 2)).toEqual(['/usr/bin/osascript', '-e']);
  expect(first?.slice(3)).toEqual([
    '--',
    hostile.calendarName,
    hostile.uid,
    hostile.title,
    ...input.emails,
  ]);
  expect(first?.[2]).toBe(second?.[2]);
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
  expect(mockExecFile).not.toHaveBeenCalled();
});
