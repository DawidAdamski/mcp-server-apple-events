/**
 * server/approval.ts
 * Asks a person to approve a change: through an MCP form, or through a macOS
 * dialog when the app cannot show forms.
 */

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ErrorCode,
  McpError,
  type RequestId,
} from '@modelcontextprotocol/sdk/types.js';
import type { Outcome } from '../tools/index.js';
import { askWithDialog } from './nativeDialog.js';

/** Claude Desktop cancels a tool call after 180 seconds. */
export const APPROVAL_TIMEOUT_MS = 170_000;
/** Longer questions are refused, because a cut could hide private text. */
export const MAX_FORM_LENGTH = 4000;
const APPROVE = 'Approve';

interface ToolRequest {
  requestId: RequestId;
  signal: AbortSignal;
}

export async function askForApproval(
  server: Server,
  text: string,
  request: ToolRequest,
): Promise<Outcome> {
  if (server.getClientCapabilities()?.elicitation?.form) {
    return askWithForm(server, text, request);
  }
  // In network mode the server can run where nobody sees its screen.
  if (
    process.platform !== 'darwin' ||
    process.env.EVENT_BACKEND_MODE === 'network'
  ) {
    return 'unavailable';
  }
  return askWithDialog(text, {
    signal: request.signal,
    timeoutMs: APPROVAL_TIMEOUT_MS,
  });
}

async function askWithForm(
  server: Server,
  text: string,
  request: ToolRequest,
): Promise<Outcome> {
  if (text.length > MAX_FORM_LENGTH) return 'too-long';
  try {
    const { action, content } = await server.elicitInput(
      {
        mode: 'form',
        message: text,
        requestedSchema: {
          type: 'object',
          properties: {
            // A checkbox is easy to miss: people submit it unticked and
            // believe that they approved. A choice has no silent default.
            decision: {
              type: 'string',
              title: 'Your decision',
              enum: [APPROVE, 'Do not approve'],
            },
          },
          required: ['decision'],
        },
      },
      {
        relatedRequestId: request.requestId,
        signal: request.signal,
        timeout: APPROVAL_TIMEOUT_MS,
      },
    );
    return action === 'accept' && content?.decision === APPROVE
      ? 'approved'
      : 'declined';
  } catch (error) {
    const code = error instanceof McpError ? error.code : undefined;
    // The SDK reports an answer that does not match the form this way.
    if (code === ErrorCode.InvalidParams) return 'declined';
    if (code === ErrorCode.RequestTimeout) return 'timeout';
    return 'unavailable';
  }
}
