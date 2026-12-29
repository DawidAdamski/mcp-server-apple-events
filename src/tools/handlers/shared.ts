/**
 * handlers/shared.ts
 * Shared helper functions for all handlers
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ZodSchema } from 'zod/v3';
import type { ToolArguments } from '../../types/index.js';
import { dropNulls } from '../../utils/helpers.js';
import { validateInput } from '../../validation/schemas.js';
import { type Page, summarizePage } from '../pagination.js';

/**
 * Provenance attached to every result that contains Calendar or Reminders
 * values. The values in `records` may be copied from a user's local store and
 * must stay separate from the trusted operation summary.
 */
export const TOOL_RESULT_PROVENANCE = {
  source: 'apple-calendar-reminders',
  trust: 'untrusted',
} as const;

export type StructuredToolContent<T> = {
  provenance: typeof TOOL_RESULT_PROVENANCE;
  records: T[];
  /** Present on a list, absent on a read by id and on a write. */
  page?: Page;
} & Record<string, unknown>;

/**
 * Returns a result with a static summary and a JSON mirror of the structured
 * records. Dynamic Calendar/Reminders values are emitted only in the
 * explicitly untrusted record envelope. With a page, the summary also states
 * the counts and how to continue.
 */
export const createStructuredToolResult = <T>(
  operation: string,
  records: readonly T[],
  page?: Page,
): CallToolResult => {
  const structuredContent: StructuredToolContent<T> = {
    provenance: TOOL_RESULT_PROVENANCE,
    records: dropNulls(records) as T[],
    ...(page && { page }),
  };

  return {
    content: [
      {
        type: 'text',
        text: page ? summarizePage(operation, page) : operation,
      },
      { type: 'text', text: JSON.stringify(structuredContent) },
    ],
    structuredContent,
    isError: false,
  };
};

/**
 * Extracts and validates arguments by removing action and validating the rest
 */
export const extractAndValidateArgs = <T>(
  args: ToolArguments | undefined,
  schema: ZodSchema<T>,
): T => {
  const { action: _, ...rest } = args ?? {};
  return validateInput(schema, rest);
};
