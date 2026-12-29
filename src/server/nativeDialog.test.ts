import { execFile } from 'node:child_process';
import { askWithDialog, MAX_DIALOG_LENGTH } from './nativeDialog.js';

jest.mock('node:child_process', () => ({ execFile: jest.fn() }));

const mockExecFile = jest.mocked(execFile);
const answer = (error: Error | null, stdout: string, stderr = '') =>
  mockExecFile.mockImplementation(((
    _file: string,
    _args: string[],
    _options: object,
    done: (error: Error | null, stdout: string, stderr: string) => void,
  ) => done(error, stdout, stderr)) as unknown as typeof execFile);
const { signal } = new AbortController();
const ask = (text = 'Delete?') =>
  askWithDialog(text, { signal, timeoutMs: 170_000 });

beforeEach(() => jest.clearAllMocks());

it.each([
  [null, 'button returned:Approve, gave up:false\n', '', 'approved'],
  [null, 'button returned:, gave up:true\n', '', 'timeout'],
  [null, 'button returned:Other, gave up:false\n', '', 'declined'],
  [
    new Error('exit 1'),
    '',
    'execution error: User canceled. (-128)',
    'declined',
  ],
  [
    new Error('exit 1'),
    '',
    'No user interaction allowed. (-1713)',
    'unavailable',
  ],
])('maps case %#', async (error, stdout, stderr, outcome) => {
  answer(error, stdout, stderr);
  expect(await ask()).toBe(outcome);
});

it('passes the text as an argument, outside the script', async () => {
  answer(null, '');
  const text = '" & (do shell script "id") & "';
  await ask(text);
  const [file, args, options] = mockExecFile.mock.calls[0] as unknown as [
    string,
    string[],
    object,
  ];
  expect(file).toBe('/usr/bin/osascript');
  expect(args[1]).not.toContain(text);
  expect(args[1]).toContain('default button "Cancel"');
  expect(args.slice(2)).toEqual([text, '170']);
  expect(options).toEqual({ signal });
});

it('refuses a text that is too long without a dialog', async () => {
  expect(await ask('x'.repeat(MAX_DIALOG_LENGTH + 1))).toBe('too-long');
  expect(mockExecFile).not.toHaveBeenCalled();
});
