/**
 * tools/index.ts
 * Runs a tool call: find the tool, validate, confirm, handle.
 */

import {
  type CallToolResult,
  ErrorCode,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import type { ConfirmPolicy, ToolArguments } from '../types/index.js';
import { MESSAGES } from '../utils/constants.js';
import { handleAsyncOperation } from '../utils/errorHandling.js';
import { ValidationError, validateInput } from '../validation/schemas.js';
import { type Description, describeValues } from './describe.js';
import { type Effect, REGISTRY, TOOLS, type ToolEntry } from './registry.js';

export type Outcome =
  | 'approved'
  | 'declined'
  | 'timeout'
  | 'unavailable'
  | 'too-long';

export interface CallOptions {
  policy?: ConfirmPolicy;
  /** Shows the question to a person. It must not be answerable by a model. */
  approve?: (text: string) => Promise<Outcome>;
  signal?: AbortSignal;
}

const IN_THE_APP =
  'Nothing was changed. The user can do it in the Calendar or Reminders app.';
const REFUSALS: Record<Exclude<Outcome, 'approved'>, string> = {
  declined:
    'The user did not approve this action. Nothing was changed. Do not retry unless the user asks.',
  timeout: 'No answer to the approval request. Nothing was changed.',
  unavailable: `This action needs the user's approval, and this app cannot ask for it. ${IN_THE_APP}`,
  'too-long': `The text is too long to show for approval. ${IN_THE_APP}`,
};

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

/** Lets an error say which other action has a field. */
const otherActionSchemas = (entry: ToolEntry, action: unknown) =>
  Object.fromEntries(
    Object.entries('actions' in entry ? entry.actions : {})
      .filter(([name]) => name !== action)
      .map(([name, { schema }]) => [name, schema]),
  );

/** Whether to ask. `if-attendees` depends on the event, so it needs a lookup. */
function approvalRule(
  policy: ConfirmPolicy,
  effect: Effect,
): 'always' | 'if-attendees' | 'never' {
  if (effect === 'read' || policy === 'off') return 'never';
  if (policy === 'all' || effect === 'invite') return 'always';
  return effect === 'delete' && policy === 'destructive'
    ? 'always'
    : 'if-attendees';
}

let lastChange: Promise<unknown> = Promise.resolve();

/**
 * Runs changes one after another. Otherwise a second call could change the item
 * while a person reads the question about it, or just after they approve.
 */
function oneAtATime<T>(change: () => Promise<T>): Promise<T> {
  const result = lastChange.then(change);
  lastChange = result.catch(() => undefined);
  return result;
}

interface Question extends Required<Pick<CallOptions, 'approve'>> {
  name: string;
  rule: 'always' | 'if-attendees';
  describe: () => Promise<Description>;
  signal: AbortSignal | undefined;
}

/** Returns the refusal, or undefined when nothing stops the call. */
async function askPerson({
  name,
  rule,
  describe,
  approve,
  signal,
}: Question): Promise<CallToolResult | undefined> {
  // An empty text means that nothing stops the call.
  const answer = await handleAsyncOperation(async () => {
    const { text, key, hasAttendees } = await describe();
    if (rule === 'if-attendees' && !hasAttendees) return '';
    if (signal?.aborted) return '';

    const outcome = await approve(text);
    if (signal?.aborted) return '';
    if (outcome !== 'approved') return createErrorResponse(REFUSALS[outcome]);

    // The person approved this text, so the item must still match it.
    const now = await describe().catch(() => undefined);
    return now?.key === key
      ? ''
      : createErrorResponse(
          'The item changed while waiting for approval. Nothing was changed. Read it again.',
        );
  }, `check ${name}`);
  return answer.isError ? answer : undefined;
}

/** Finds the operation and validates its input, or throws ValidationError. */
function prepareCall(entry: ToolEntry, name: string, args?: ToolArguments) {
  // Bind approval to a snapshot so caller changes during confirmation cannot
  // change the operation that the user reviewed.
  const snapshot = structuredClone(args ?? {});
  const { action, ...withoutAction } = snapshot;
  // Without actions, an "action" field is an unknown field like any other.
  const fields = 'actions' in entry ? withoutAction : snapshot;
  const operation = selectOperation(entry, action);
  if (!operation) {
    throw new ValidationError(
      MESSAGES.ERROR.UNKNOWN_ACTION(name, String(action)),
    );
  }
  const values: object = validateInput(
    operation.schema,
    fields,
    otherActionSchemas(entry, action),
  );
  return { operation, snapshot, action, fields, values };
}

// Without options every change is refused.
export async function handleToolCall(
  name: string,
  args?: ToolArguments,
  {
    policy = 'all',
    approve = async () => 'unavailable',
    signal,
  }: CallOptions = {},
): Promise<CallToolResult> {
  const entry = REGISTRY.get(name);
  if (!entry) {
    // MCP makes this a protocol error, not a tool result.
    throw new McpError(
      ErrorCode.InvalidParams,
      MESSAGES.ERROR.UNKNOWN_TOOL(name),
    );
  }

  let call: ReturnType<typeof prepareCall>;
  try {
    // Never ask the user to approve a call that cannot run.
    call = prepareCall(entry, name, args);
  } catch (error) {
    if (!(error instanceof ValidationError)) throw error;
    return createErrorResponse(error.message);
  }
  const { operation, snapshot, action, fields, values } = call;

  const rule = approvalRule(policy, entry.effect);
  const run = async () =>
    signal?.aborted
      ? createErrorResponse('The call was canceled. Nothing was changed.')
      : operation.handle(snapshot);
  if (entry.effect === 'read') return run();
  return oneAtATime(async () => {
    if (
      rule === 'never' ||
      (rule === 'if-attendees' && !operation.reachesAttendees)
    ) {
      return run();
    }
    const refusal = await askPerson({
      name,
      rule,
      describe: async () =>
        operation.describe?.(fields) ?? describeValues(name, action, values),
      approve,
      signal,
    });
    return refusal ?? run();
  });
}

export { TOOLS };
