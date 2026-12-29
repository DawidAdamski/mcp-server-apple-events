/**
 * server/nativeDialog.ts
 * Asks a person through a macOS dialog, for apps that cannot show MCP forms.
 */

import { execFile } from 'node:child_process';
import type { Outcome } from '../tools/index.js';

/** A longer text does not fit on a screen. */
export const MAX_DIALOG_LENGTH = 1000;

// The text is an argument, never a part of the script.
const SCRIPT = `on run argv
display dialog (item 1 of argv) with title "Calendar and Reminders" buttons {"Cancel", "Approve"} default button "Cancel" cancel button "Cancel" with icon caution giving up after ((item 2 of argv) as integer)
end run`;
const USER_CANCELED = '(-128)';

export function askWithDialog(
  text: string,
  { signal, timeoutMs }: { signal: AbortSignal; timeoutMs: number },
): Promise<Outcome> {
  if (text.length > MAX_DIALOG_LENGTH) return Promise.resolve('too-long');
  return new Promise((resolve) => {
    // An abort ends osascript, which closes the dialog.
    execFile(
      '/usr/bin/osascript',
      ['-e', SCRIPT, text, String(timeoutMs / 1000)],
      { signal },
      (error, stdout, stderr) => {
        if (error) {
          resolve(stderr.includes(USER_CANCELED) ? 'declined' : 'unavailable');
        } else if (stdout.trim() === 'button returned:Approve, gave up:false') {
          resolve('approved');
        } else {
          resolve(stdout.includes('gave up:true') ? 'timeout' : 'declined');
        }
      },
    );
  });
}
