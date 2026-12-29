/**
 * server/approval.ts
 * Asks a person to approve a change through an MCP form.
 */

import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import {
  ErrorCode,
  McpError,
  type RequestId,
} from '@modelcontextprotocol/sdk/types.js';
import type { Outcome } from '../tools/index.js';

export const APPROVAL_TIMEOUT_MS = 300_000;
/** Longer questions are refused, because a cut could hide private text. */
export const MAX_FORM_LENGTH = 4000;

export async function askWithForm(
  server: Server,
  text: string,
  request: { requestId: RequestId; signal: AbortSignal },
): Promise<Outcome> {
  if (!server.getClientCapabilities()?.elicitation?.form) return 'unavailable';
  if (text.length > MAX_FORM_LENGTH) return 'too-long';
  try {
    const { action, content } = await server.elicitInput(
      {
        mode: 'form',
        message: text,
        requestedSchema: {
          type: 'object',
          properties: {
            confirm: { type: 'boolean', title: 'Approve', default: false },
          },
          required: ['confirm'],
        },
      },
      {
        relatedRequestId: request.requestId,
        signal: request.signal,
        timeout: APPROVAL_TIMEOUT_MS,
      },
    );
    return action === 'accept' && content?.confirm === true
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
