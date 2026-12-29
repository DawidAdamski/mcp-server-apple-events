import { parseArgs } from 'node:util';
import { CONFIRM_POLICIES, type ConfirmPolicy } from '../types/index.js';

export const CLI_HELP = `Usage: apple-events-mcp [options]

Options:
  --confirm <policy>  Changes that the user must approve (default: destructive).
  -h, --help          Show this help and exit.

Policies:
  invite       Invitations, and changes to events that have attendees,
               deletions included.
  destructive  The above, and all deletions of reminders, lists and events.
  all          Every change.
  off          Nothing. The host must authorize changes. A prompt injection can
               then delete items and send invitations.

The server asks through an MCP form, or through a macOS dialog if the client has
no forms. Without approval nothing changes. No environment variable controls
this policy.
`;

const REMOVED_FLAG = /^--(no-)?require-write-confirmation(=|$)/;

const isPolicy = (value: string): value is ConfirmPolicy =>
  (CONFIRM_POLICIES as readonly string[]).includes(value);

export function parseServerOptions(args: string[]): {
  confirm: ConfirmPolicy;
  help: boolean;
} {
  if (args.some((arg) => REMOVED_FLAG.test(arg))) {
    throw new Error(
      '--require-write-confirmation was removed. Use --confirm all to approve every change.',
    );
  }
  const { values } = parseArgs({
    args,
    options: {
      confirm: { type: 'string', default: 'destructive' },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
    allowNegative: false,
  });
  if (!isPolicy(values.confirm)) {
    throw new Error(
      `--confirm must be one of: ${CONFIRM_POLICIES.join(', ')}.`,
    );
  }
  return { confirm: values.confirm, help: values.help };
}
