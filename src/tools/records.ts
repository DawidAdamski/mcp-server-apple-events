/**
 * tools/records.ts
 * What a tool returns for a reminder or an event, and the sort keys. Names and
 * formats match the inputs, so a value that was read can be sent back.
 */

import type { Alarm, CalendarEvent, Reminder } from '../types/index.js';
import { NOTES_UNAVAILABLE } from '../utils/constants.js';
import { dueDateForDayFilter } from '../utils/dateFiltering.js';
import { toEventDateISO } from '../utils/eventDateTime.js';
import { toPriorityName } from '../utils/priority.js';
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

const firesAtPlace = ({ locationTrigger }: Alarm): boolean =>
  locationTrigger != null &&
  // Raw events can hold "none": a place without a trigger.
  (locationTrigger.proximity as string) !== 'none';

/** Minutes before the due or start time, if that says all about the alarm. */
function minutesBefore(alarm: Alarm): number | undefined {
  const { relativeOffset, absoluteDate, alarmType } = alarm;
  const isPlain =
    (alarmType == null || alarmType === 'display') &&
    absoluteDate == null &&
    !firesAtPlace(alarm);
  return isPlain &&
    relativeOffset != null &&
    relativeOffset <= 0 &&
    Number.isInteger(relativeOffset / 60)
    ? Math.abs(relativeOffset / 60)
    : undefined;
}

/**
 * Separates alarms that the `alarms` input can write from all others.
 * @param isPromoted The first alarm at a place is already `locationTrigger`.
 */
export function splitAlarms(
  source: readonly Alarm[] | null | undefined,
  isPromoted = false,
): { alarms?: number[]; otherAlarms?: Alarm[] } {
  const all = source ?? [];
  const promoted = isPromoted ? all.find(firesAtPlace) : undefined;
  const minutes = new Set<number>();
  const otherAlarms: Alarm[] = [];
  for (const alarm of all) {
    if (alarm === promoted) continue;
    const before = minutesBefore(alarm);
    if (before !== undefined) {
      minutes.add(before);
    } else if (
      alarm.relativeOffset != null ||
      alarm.absoluteDate != null ||
      firesAtPlace(alarm)
    ) {
      otherAlarms.push(alarm);
    }
  }
  return {
    ...(minutes.size > 0 && { alarms: [...minutes].sort((a, b) => a - b) }),
    ...(otherAlarms.length > 0 && { otherAlarms }),
  };
}

const reminderAlarms = ({ alarms, locationTrigger }: Reminder) =>
  splitAlarms(alarms, locationTrigger != null);

/** Tags and subtasks are stored in the notes, but are not notes. */
const ownNotes = ({ notes }: Reminder): string =>
  stripTags(stripSubtasks(notes)).trim();

export function fullReminder(reminder: Reminder): object {
  const { alarms: _alarms, notes: _notes, ...rest } = reminder;
  const notes = ownNotes(reminder);
  return {
    ...rest,
    ...(notes && { notes }),
    priority: toPriorityName(reminder.priority),
    ...reminderAlarms(reminder),
  };
}

export function fullEvent(event: CalendarEvent): object {
  const { alarms, ...rest } = event;
  return { ...rest, ...splitAlarms(alarms) };
}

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
  const priority = toPriorityName(reminder.priority);
  return {
    id,
    title,
    list,
    isCompleted,
    ...present({
      dueDate,
      timeZone: dueDate && hasTime(dueDate) && reminder.timeZone,
      priority: priority !== 'none' && priority,
      tags: isFilled(reminder.tags) && reminder.tags,
      subtaskProgress: reminder.subtaskProgress,
      ...noteFlags(notes, ownNotes(reminder)),
      hasUrl: Boolean(reminder.url),
      hasAlarms: Object.keys(reminderAlarms(reminder)).length > 0,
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
