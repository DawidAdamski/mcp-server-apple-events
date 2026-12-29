/**
 * errorHandling.ts
 * Centralized error handling utilities for consistent error responses
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ValidationError } from '../validation/schemas.js';

/**
 * Custom error class for user-facing CLI failures (e.g., not found, invalid
 * input). Lives in this leaf module so it's importable from both repository
 * and handler layers without circular imports.
 */
export class CliUserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliUserError';
  }
}

export type PermissionDomain = 'reminders' | 'calendars';

/** A permission failure that the `event` CLI reported. */
export class CliPermissionError extends Error {
  constructor(
    message: string,
    public readonly domain: PermissionDomain,
  ) {
    super(message);
    this.name = 'CliPermissionError';
  }
}

/**
 * A failure whose raw text may hold private data. The model sees `summary`;
 * `detail` goes to stderr in development mode only.
 *
 * The code that throws states whether a change may have happened. That holds
 * because every handler makes at most one changing call, and makes it last.
 */
export class CliInternalError extends Error {
  constructor(
    readonly summary: string,
    readonly detail: string,
  ) {
    super(summary);
    this.name = 'CliInternalError';
  }
}

/** @param mayHaveChanged Whether the failed step was itself a change. */
export const outcomeText = (mayHaveChanged: boolean): string =>
  mayHaveChanged
    ? 'The change may have been saved. Check with a read tool before you retry.'
    : 'Nothing was changed.';

/** Set NODE_ENV=development or DEBUG to get original errors on stderr. */
export function isDevelopmentMode(): boolean {
  return process.env.NODE_ENV === 'development' || !!process.env.DEBUG;
}

function logDetail(operation: string, detail: string): void {
  if (isDevelopmentMode()) {
    process.stderr.write(`Failed to ${operation}: ${detail}\n`);
  }
}

function createErrorMessage(operation: string, error: unknown): string {
  if (error instanceof ValidationError || error instanceof CliUserError) {
    return error.message;
  }
  if (error instanceof CliPermissionError) {
    return `Failed to ${operation}: ${error.message}`;
  }
  if (error instanceof CliInternalError) {
    logDetail(operation, error.detail);
    return `Failed to ${operation}: ${error.summary}`;
  }
  logDetail(
    operation,
    error instanceof Error ? (error.stack ?? error.message) : String(error),
  );
  return `Failed to ${operation}: internal error. If this was a change, check with a read tool before you retry.`;
}

/**
 * Utility for handling async operations with consistent error handling
 */
export async function handleAsyncOperation(
  operation: () => Promise<string | CallToolResult>,
  operationName: string,
): Promise<CallToolResult> {
  try {
    const result = await operation();
    if (typeof result !== 'string') {
      return result;
    }
    return {
      content: [{ type: 'text', text: result }],
      isError: false,
    };
  } catch (error) {
    return {
      content: [
        {
          type: 'text',
          text: createErrorMessage(operationName, error),
        },
      ],
      isError: true,
    };
  }
}
