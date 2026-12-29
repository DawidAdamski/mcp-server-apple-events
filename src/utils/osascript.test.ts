import { execFile } from 'node:child_process';
import { runAppleScript } from './osascript.js';

jest.mock('node:child_process', () => ({ execFile: jest.fn() }));

const stdin = { on: jest.fn(), end: jest.fn() };
type Callback = (error: Error | null, stdout: string, stderr: string) => void;

it('sends the values through standard input only', async () => {
  jest.mocked(execFile).mockImplementation(((
    _command: string,
    _args: string[],
    _options: object,
    done: Callback,
  ) => {
    setImmediate(done, null, ' answer\n', '');
    return { stdin };
  }) as unknown as typeof execFile);

  const hostile = '" & (do shell script "id") & "';
  const options = { timeout: 5 };
  expect(await runAppleScript('return 1', [hostile, 170], options)).toEqual({
    error: null,
    stdout: 'answer',
    stderr: '',
  });

  const [command, args, used] = jest.mocked(execFile).mock
    .calls[0] as unknown as [string, string[], object];
  expect(command).toBe('/usr/bin/osascript');
  expect(args).toEqual(['-e', expect.stringMatching(/\nreturn 1$/)]);
  expect(args.join()).not.toContain(hostile);
  expect(used).toBe(options);
  expect(stdin.end).toHaveBeenCalledWith(JSON.stringify([hostile, 170]));
});
