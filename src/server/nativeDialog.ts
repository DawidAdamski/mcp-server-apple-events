/**
 * server/nativeDialog.ts
 * Asks a person through a macOS dialog, for apps that cannot show MCP forms.
 */

import type { Outcome } from '../tools/index.js';
import { runAppleScript } from '../utils/osascript.js';

/** A longer text does not fit on a screen. */
export const MAX_DIALOG_LENGTH = 1000;

const SCRIPT = `display dialog (item 1 of argv) with title "Calendar and Reminders" buttons {"Cancel", "Approve"} default button "Cancel" cancel button "Cancel" with icon caution giving up after (item 2 of argv)`;
const USER_CANCELED = '(-128)';

export async function askWithDialog(
  text: string,
  { signal, timeoutMs }: { signal: AbortSignal; timeoutMs: number },
): Promise<Outcome> {
  if (text.length > MAX_DIALOG_LENGTH) return 'too-long';
  // An abort ends osascript, which closes the dialog.
  const { error, stdout, stderr } = await runAppleScript(
    SCRIPT,
    [text, timeoutMs / 1000],
    { signal },
  );
  if (error) {
    return stderr.includes(USER_CANCELED) ? 'declined' : 'unavailable';
  }
  if (stdout === 'button returned:Approve, gave up:false') return 'approved';
  return stdout.includes('gave up:true') ? 'timeout' : 'declined';
}
