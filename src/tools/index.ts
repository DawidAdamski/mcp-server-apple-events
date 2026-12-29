/**
 * tools/index.ts
 * Runs a tool call: find the tool, validate, confirm, handle.
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ToolArguments } from '../types/index.js';
import { MESSAGES } from '../utils/constants.js';
import { ValidationError, validateInput } from '../validation/schemas.js';
import { REGISTRY, TOOLS, type ToolEntry } from './registry.js';

export type ConfirmWrite = (
  name: string,
  args: ToolArguments,
) => Promise<boolean>;

/**
 * Creates an error response with the given message
 */
function createErrorResponse(message: string): CallToolResult {
  return {
    content: [{ type: 'text', text: message }],
    isError: true,
  };
}

function selectOperation(entry: ToolEntry, action: unknown) {
  if ('operation' in entry) return entry.operation;
  // Own keys only: "toString" is not an action.
  return Object.entries(entry.actions).find(([name]) => name === action)?.[1];
}

export async function handleToolCall(
  name: string,
  args?: ToolArguments,
  confirmWrite?: ConfirmWrite,
): Promise<CallToolResult> {
  const entry = REGISTRY.get(name);
  if (!entry) return createErrorResponse(MESSAGES.ERROR.UNKNOWN_TOOL(name));

  // Bind approval to a snapshot so caller changes during confirmation cannot
  // change the operation that the user reviewed.
  const snapshot = structuredClone(args ?? {});
  const { action, ...fields } = snapshot;
  const operation = selectOperation(entry, action);
  if (!operation) {
    return createErrorResponse(
      MESSAGES.ERROR.UNKNOWN_ACTION(name, String(action)),
    );
  }

  // Never ask the user to approve a call that cannot run.
  try {
    validateInput(operation.schema, fields);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return createErrorResponse(error.message);
  }

  if (entry.effect !== 'read') {
    let confirmed = false;
    try {
      confirmed = (await confirmWrite?.(name, snapshot)) === true;
    } catch {
      return createErrorResponse(
        'User confirmation is unavailable. No changes were made. Use a host that supports MCP form elicitation and try again.',
      );
    }
    if (!confirmed) {
      return createErrorResponse(
        'Explicit user confirmation is required for this write. No changes were made.',
      );
    }
  }

  return operation.handle(snapshot);
}

export { TOOLS };
