/**
 * tools/outputSchemas.ts
 * Published result schemas. They are open and list few required keys, because
 * a client rejects a result that does not match, even after the write happened.
 */

import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import type { ToolName } from '../utils/constants.js';
import { TOOL_RESULT_PROVENANCE } from './handlers/shared.js';

type Schema = Record<string, unknown>;
type Fields = Record<string, Schema>;

const text: Schema = { type: 'string' };
const number: Schema = { type: 'number' };
const integer: Schema = { type: 'integer' };
const flag: Schema = { type: 'boolean' };
const list = (items: Schema): Schema => ({ type: 'array', items });
const object = (properties: Fields, ...required: string[]): Schema => ({
  type: 'object',
  properties,
  ...(required.length > 0 && { required }),
});

const NOTE_FLAGS: Fields = {
  hasNotes: flag,
  notesUnavailable: flag,
  hasUrl: flag,
  detailOmitted: flag,
};
const PLACE: Fields = {
  title: text,
  latitude: number,
  longitude: number,
  radius: number,
};
const LOCATION_TRIGGER = object({ ...PLACE, proximity: text });
const ALARMS: Fields = {
  alarms: list(integer),
  otherAlarms: list(
    object({
      relativeOffset: number,
      absoluteDate: text,
      alarmType: text,
      locationTrigger: LOCATION_TRIGGER,
    }),
  ),
};
const RECURRENCE_RULES = list(
  object({
    frequency: text,
    interval: integer,
    endDate: text,
    occurrenceCount: integer,
    daysOfWeek: list(text),
    daysOfMonth: list(integer),
    monthsOfYear: list(integer),
  }),
);
const HISTORY: Fields = {
  creationDate: text,
  lastModifiedDate: text,
  externalId: text,
};

const REMINDER = object(
  {
    id: text,
    title: text,
    list: text,
    isCompleted: flag,
    dueDate: text,
    startDate: text,
    completionDate: text,
    timeZone: text,
    priority: text,
    notes: text,
    url: text,
    location: text,
    tags: list(text),
    subtasks: list(object({ id: text, title: text, isCompleted: flag })),
    subtaskProgress: object({
      completed: integer,
      total: integer,
      percentage: number,
    }),
    ...ALARMS,
    locationTrigger: LOCATION_TRIGGER,
    recurrenceRules: RECURRENCE_RULES,
    ...HISTORY,
    ...NOTE_FLAGS,
    hasAlarms: flag,
    hasLocationTrigger: flag,
    isRecurring: flag,
  },
  'id',
  'title',
  'list',
  'isCompleted',
);

const EVENT = object(
  {
    id: text,
    title: text,
    calendar: text,
    startDate: text,
    endDate: text,
    isAllDay: flag,
    startDateISO: text,
    endDateISO: text,
    timeZone: text,
    notes: text,
    url: text,
    location: text,
    structuredLocation: object(PLACE),
    availability: text,
    status: text,
    ...ALARMS,
    recurrenceRules: RECURRENCE_RULES,
    organizer: object({ name: text, url: text }),
    attendees: list(
      object({
        name: text,
        url: text,
        status: text,
        role: text,
        type: text,
        isCurrentUser: flag,
      }),
    ),
    attendeeCount: integer,
    isDetached: flag,
    occurrenceDate: text,
    ...HISTORY,
    ...NOTE_FLAGS,
    isRecurring: flag,
  },
  'id',
  'title',
  'calendar',
  'startDate',
  'endDate',
  'isAllDay',
);

const LIST = object({ id: text, title: text, color: text }, 'id', 'title');

const PAGE = object(
  { total: integer, returned: integer, nextCursor: text },
  'total',
  'returned',
);

const result = (record: Schema, extra: Fields = {}): Tool['outputSchema'] => ({
  type: 'object',
  properties: {
    provenance: object(
      {
        source: { const: TOOL_RESULT_PROVENANCE.source },
        trust: { const: TOOL_RESULT_PROVENANCE.trust },
      },
      'source',
      'trust',
    ),
    records: list(record),
    ...extra,
  },
  required: ['provenance', 'records'],
});

export const OUTPUT_SCHEMAS: Record<ToolName, Tool['outputSchema']> = {
  reminders_read: result(REMINDER, { page: PAGE }),
  reminders_write: result(REMINDER),
  reminders_delete: result(object({ id: text }, 'id')),
  reminders_lists_read: result(LIST),
  reminders_lists_write: result(LIST),
  reminders_lists_delete: result(object({ name: text }, 'name')),
  reminders_subtasks_write: result(
    object(
      {
        reminderId: text,
        subtaskId: text,
        title: text,
        isCompleted: flag,
        order: list(text),
      },
      'reminderId',
    ),
  ),
  calendar_read: result(EVENT, { page: PAGE }),
  calendar_calendars_read: result(
    object(
      {
        id: text,
        title: text,
        source: text,
        sourceType: text,
        allowsContentModifications: flag,
        isImmutable: flag,
        color: text,
        eventCount: integer,
      },
      'id',
      'title',
    ),
  ),
  calendar_write: result(EVENT),
  calendar_delete: result(object({ id: text, occurrenceDate: text }, 'id')),
  calendar_invite: result(
    object(
      { id: text, title: text, invited: list(text) },
      'id',
      'title',
      'invited',
    ),
  ),
};
