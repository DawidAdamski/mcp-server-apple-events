/**
 * osascript.ts
 * Runs an AppleScript with values from outside. They go through standard
 * input: a script or command line that held them could run them or show them to
 * other users of the Mac.
 */

import { execFile } from 'node:child_process';

const READ_VALUES = `use framework "Foundation"
use scripting additions
set input to current application's NSFileHandle's fileHandleWithStandardInput()'s readDataToEndOfFile()
set argv to (current application's NSJSONSerialization's JSONObjectWithData:input options:0 |error|:(missing value)) as list
`;

export interface ScriptAnswer {
  error: Error | null;
  stdout: string;
  stderr: string;
}

/** The script finds the values in the list `argv`. */
export function runAppleScript(
  script: string,
  values: (string | number)[],
  options: { signal?: AbortSignal; timeout?: number } = {},
): Promise<ScriptAnswer> {
  return new Promise((resolve) => {
    const child = execFile(
      '/usr/bin/osascript',
      ['-e', READ_VALUES + script],
      options,
      (error, stdout, stderr) =>
        resolve({ error, stdout: stdout.trim(), stderr }),
    );
    // A script that ends early closes its input. The callback reports that.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(JSON.stringify(values));
  });
}
