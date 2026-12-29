/**
 * tools/registry.ts
 * One entry per tool: its definition, its effect and how to run it. The
 * read-only hint and the confirmation decision both derive from `effect`.
 */

import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { z } from 'zod/v3';
import type { ToolArguments } from '../types/index.js';
import type { ToolName } from '../utils/constants.js';
import * as schemas from '../validation/schemas.js';
import { DEFINITIONS } from './definitions.js';
import * as questions from './describe.js';
import * as handlers from './handlers/index.js';

export type Effect = 'read' | 'write' | 'delete' | 'invite';

export interface ToolOperation {
  schema: z.ZodTypeAny;
  handle: (args: ToolArguments) => Promise<CallToolResult>;
  /** Checks that the call is possible and returns the question to ask. */
  describe?: (args: unknown) => Promise<questions.Description>;
  /** Changes an event, so its attendees can get to know about it. */
  reachesAttendees?: boolean;
}

export type ToolEntry = {
  definition: Tool;
  effect: Effect;
} & (
  | { operation: ToolOperation }
  | { actions: Readonly<Record<string, ToolOperation>> }
);

interface Hints {
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

const op = <S extends z.ZodTypeAny>(
  schema: S,
  handle: ToolOperation['handle'],
  describe?: (args: z.output<S>) => Promise<questions.Description>,
): ToolOperation => ({
  schema,
  handle,
  ...(describe && { describe: (args) => describe(schema.parse(args)) }),
});

const entry = (
  name: ToolName,
  effect: Effect,
  hints: Hints,
  run:
    | { operation: ToolOperation }
    | { actions: Record<string, ToolOperation> },
): [ToolName, ToolEntry] => [
  name,
  {
    definition: {
      ...DEFINITIONS[name],
      annotations: { readOnlyHint: effect === 'read', ...hints },
    },
    effect,
    ...run,
  },
];

const READ: Hints = {
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};
// An update overwrites values, so MCP counts it as destructive.
const LOCAL_CHANGE: Hints = {
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};
// Changes to an event can notify its attendees.
const SHARED_CHANGE: Hints = { ...LOCAL_CHANGE, openWorldHint: true };

export const REGISTRY: ReadonlyMap<string, ToolEntry> = new Map([
  entry('reminders_read', 'read', READ, {
    operation: op(schemas.ReadRemindersSchema, handlers.handleReadReminders),
  }),
  entry('reminders_lists_read', 'read', READ, {
    operation: op(
      schemas.ReadReminderListsSchema,
      handlers.handleReadReminderLists,
    ),
  }),
  entry('reminders_write', 'write', LOCAL_CHANGE, {
    actions: {
      create: op(schemas.CreateReminderSchema, handlers.handleCreateReminder),
      update: op(
        schemas.UpdateReminderSchema,
        handlers.handleUpdateReminder,
        questions.describeReminderUpdate,
      ),
    },
  }),
  entry('reminders_lists_write', 'write', LOCAL_CHANGE, {
    actions: {
      create: op(
        schemas.CreateReminderListSchema,
        handlers.handleCreateReminderList,
      ),
      update: op(
        schemas.UpdateReminderListSchema,
        handlers.handleUpdateReminderList,
      ),
    },
  }),
  entry('reminders_subtasks_write', 'write', LOCAL_CHANGE, {
    actions: {
      create: op(
        schemas.CreateSubtaskSchema,
        handlers.handleCreateSubtask,
        questions.describeSubtasks('create'),
      ),
      update: op(
        schemas.UpdateSubtaskSchema,
        handlers.handleUpdateSubtask,
        questions.describeSubtasks('update'),
      ),
      delete: op(
        schemas.DeleteSubtaskSchema,
        handlers.handleDeleteSubtask,
        questions.describeSubtasks('delete'),
      ),
      reorder: op(
        schemas.ReorderSubtasksSchema,
        handlers.handleReorderSubtasks,
        questions.describeSubtasks('reorder'),
      ),
    },
  }),
  entry(
    'reminders_delete',
    'delete',
    { ...LOCAL_CHANGE, idempotentHint: true },
    {
      operation: op(
        schemas.DeleteReminderSchema,
        handlers.handleDeleteReminder,
        questions.describeReminderDelete,
      ),
    },
  ),
  entry('reminders_lists_delete', 'delete', LOCAL_CHANGE, {
    operation: op(
      schemas.DeleteReminderListSchema,
      handlers.handleDeleteReminderList,
      questions.describeListDelete,
    ),
  }),
  entry('calendar_read', 'read', READ, {
    operation: op(
      schemas.ReadCalendarEventsSchema,
      handlers.handleReadCalendarEvents,
    ),
  }),
  entry('calendar_calendars_read', 'read', READ, {
    operation: op(schemas.ReadCalendarsSchema, handlers.handleReadCalendars),
  }),
  entry('calendar_write', 'write', SHARED_CHANGE, {
    actions: {
      create: op(
        schemas.CreateCalendarEventSchema,
        handlers.handleCreateCalendarEvent,
      ),
      update: {
        ...op(
          schemas.UpdateCalendarEventSchema,
          handlers.handleUpdateCalendarEvent,
          questions.describeEventUpdate,
        ),
        reachesAttendees: true,
      },
    },
  }),
  entry('calendar_delete', 'delete', SHARED_CHANGE, {
    operation: {
      ...op(
        schemas.DeleteCalendarEventSchema,
        handlers.handleDeleteCalendarEvent,
        questions.describeEventDelete,
      ),
      reachesAttendees: true,
    },
  }),
  // Appends only, but a sent invitation cannot be recalled.
  entry('calendar_invite', 'invite', SHARED_CHANGE, {
    operation: op(
      schemas.InviteCalendarAttendeesSchema,
      handlers.handleInviteCalendarAttendees,
      questions.describeInvite,
    ),
  }),
]);

export const TOOLS: Tool[] = [...REGISTRY.values()].map((e) => e.definition);
