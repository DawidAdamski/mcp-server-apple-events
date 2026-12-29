/**
 * tools/records.ts
 * Sort keys and the concise form of reminders and events.
 */

import type { CalendarEvent, Reminder } from '../types/index.js';
import { NOTES_UNAVAILABLE } from '../utils/constants.js';
import { dueDateForDayFilter } from '../utils/dateFiltering.js';
import { toEventDateISO } from '../utils/eventDateTime.js';
import { parseReminderDueDate } from '../utils/reminderDateParser.js';
import { stripSubtasks } from '../utils/subtaskUtils.js';
import { stripTags } from '../utils/tagUtils.js';
import type { SortKey } from './pagination.js';

const DATE_ONLY_LENGTH = 'YYYY-MM-DD'.length;
const hasTime = (value: string): boolean => value.length > DATE_ONLY_LENGTH;

/** Keeps the fields that say something: no null, false, 0 or empty text. */
const present = (fields: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value));

// Mapped records can hold null here despite their type.
const isFilled = (list: readonly unknown[] | null | undefined): boolean =>
  (list?.length ?? 0) > 0;

const noteFlags = (notes: string | undefined, ownText: string) =>
  notes === NOTES_UNAVAILABLE
    ? { notesUnavailable: true }
    : { hasNotes: ownText.trim() !== '' };

export function reminderKey({ id, dueDate, timeZone }: Reminder): SortKey {
  if (!dueDate) return { time: undefined, id };
  const instant = hasTime(dueDate)
    ? toEventDateISO(dueDate, timeZone)
    : undefined;
  return {
    time: instant
      ? Date.parse(instant)
      : dueDateForDayFilter(dueDate, timeZone)?.getTime(),
    id,
  };
}

export function eventKey(event: CalendarEvent): SortKey {
  return {
    time: event.startDateISO
      ? Date.parse(event.startDateISO)
      : parseReminderDueDate(event.startDate)?.getTime(),
    id: event.id,
  };
}

export function conciseReminder(reminder: Reminder): object {
  const { id, title, list, isCompleted, dueDate, notes } = reminder;
  return {
    id,
    title,
    list,
    isCompleted,
    ...present({
      dueDate,
      timeZone: dueDate && hasTime(dueDate) && reminder.timeZone,
      priority: reminder.priority,
      tags: isFilled(reminder.tags) && reminder.tags,
      subtaskProgress: reminder.subtaskProgress,
      // Tags and subtasks are stored in the notes, but are not notes.
      ...noteFlags(notes, stripTags(stripSubtasks(notes ?? ''))),
      hasUrl: Boolean(reminder.url),
      hasAlarms: isFilled(reminder.alarms),
      hasLocationTrigger: reminder.locationTrigger != null,
      isRecurring: isFilled(reminder.recurrenceRules),
    }),
  };
}

export function conciseEvent(event: CalendarEvent): object {
  const { id, title, calendar, startDate, endDate, isAllDay } = event;
  const { availability, status } = event;
  return {
    id,
    title,
    calendar,
    startDate,
    endDate,
    isAllDay,
    ...present({
      timeZone: event.timeZone,
      startDateISO: event.startDateISO,
      endDateISO: event.endDateISO,
      location: event.location,
      availability: availability !== 'busy' && availability,
      status: status !== 'confirmed' && status !== 'none' && status,
      ...noteFlags(event.notes, event.notes ?? ''),
      hasUrl: Boolean(event.url),
      isRecurring: isFilled(event.recurrenceRules),
      isDetached: event.isDetached,
      occurrenceDate: event.occurrenceDate,
      attendeeCount: event.attendees?.length,
    }),
  };
}
