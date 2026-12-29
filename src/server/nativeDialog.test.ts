import { runAppleScript } from '../utils/osascript.js';
import { askWithDialog, MAX_DIALOG_LENGTH } from './nativeDialog.js';

jest.mock('../utils/osascript.js', () => ({ runAppleScript: jest.fn() }));

const mockRun = jest.mocked(runAppleScript);
const { signal } = new AbortController();
const ask = (text = 'Delete?') =>
  askWithDialog(text, { signal, timeoutMs: 170_000 });

beforeEach(() => jest.clearAllMocks());

it.each([
  [null, 'button returned:Approve, gave up:false', '', 'approved'],
  [null, 'button returned:, gave up:true', '', 'timeout'],
  [null, 'button returned:Other, gave up:false', '', 'declined'],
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
  mockRun.mockResolvedValue({ error, stdout, stderr });
  expect(await ask()).toBe(outcome);
});

it('passes the text as a value, outside the script', async () => {
  mockRun.mockResolvedValue({ error: null, stdout: '', stderr: '' });
  const text = '" & (do shell script "id") & "';
  await ask(text);
  expect(mockRun).toHaveBeenCalledWith(
    expect.stringContaining('default button "Cancel"'),
    [text, 170],
    { signal },
  );
  expect(mockRun.mock.calls[0]?.[0]).not.toContain(text);
});

it('refuses a text that is too long without a dialog', async () => {
  expect(await ask('x'.repeat(MAX_DIALOG_LENGTH + 1))).toBe('too-long');
  expect(mockRun).not.toHaveBeenCalled();
});
