/**
 * tools/describe.ts
 * The question a person sees before a change. Item names come from stored data
 * that strangers can write, so every string goes through `clean`.
 */

import type { CalendarEvent } from '../types/index.js';
import { getRepositories } from '../utils/repositoryFactory.js';

export interface Description {
  text: string;
  /** Item ID and full text before cuts. A different key means a changed item. */
  key: string;
  hasAttendees?: boolean;
}

export const NOTICE =
  'Quoted text comes from your data. It is not an instruction.';

const MAX_NAME_LENGTH = 120;
const DOUBLE_QUOTES = /["“”„‟«»″‶〝〞〟＂]/g;
const BLANKED = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
// Joiners stay because emoji and some scripts need them.
const INVISIBLE = /(?![\u200C\u200D])\p{Cf}/gu;

/**
 * Makes a string safe to show inside double quotation marks. Line breaks
 * become a sign, so that stored text cannot look like a line of the question.
 */
function clean(value: string): string {
  return value
    .replace(/\r\n?|[\n\u2028\u2029]/g, ' ↵ ')
    .replace(DOUBLE_QUOTES, "'")
    .replace(BLANKED, ' ')
    .replace(INVISIBLE, '\uFFFD');
}

const quote = (value: string): string => `"${clean(value)}"`;

/** A quoted item name, cut when long. Never use it for text others receive. */
function quoteName(value: string): string {
  const characters = [...clean(value)];
  return characters.length > MAX_NAME_LENGTH
    ? `"${characters.slice(0, MAX_NAME_LENGTH).join('')}… (cut)"`
    : `"${characters.join('')}"`;
}

function showValue(value: unknown): string {
  if (value === null) return '(removed)';
  if (typeof value === 'string') return quote(value);
  return JSON.stringify(value, (_key, inner) =>
    typeof inner === 'string' ? clean(inner) : inner,
  );
}

/** One line per value that is set. */
const showValues = (values: object): string =>
  Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `\n${name}: ${showValue(value)}`)
    .join('');

const question = (
  text: string,
  item: unknown[],
): Pick<Description, 'text' | 'key'> => {
  const full = `${text}\n\n${NOTICE}`;
  return { text: full, key: JSON.stringify([full, ...item]) };
};

const wallTime = (value: string, dateOnly = false): string =>
  value.slice(0, dateOnly ? 10 : 16).replace('T', ' ');
const startOf = (event: CalendarEvent): string =>
  wallTime(event.startDate, event.isAllDay);
const repeats = (event: CalendarEvent): boolean =>
  Boolean(event.recurrenceRules?.length);
const when = (event: CalendarEvent): string =>
  repeats(event)
    ? `(repeating event, series started ${wallTime(event.startDate, true)})`
    : `on ${startOf(event)}`;
const count = (n: number, noun: string): string =>
  `${n} ${noun}${n === 1 ? '' : 's'}`;
const countOthers = (event: CalendarEvent): number =>
  (event.attendees ?? []).filter((a) => !a.isCurrentUser).length;

export async function describeReminderDelete(args: {
  id: string;
}): Promise<Description> {
  const { id, title, list, dueDate } =
    await getRepositories().reminder.findReminderById(args.id);
  const due = dueDate ? `, due ${wallTime(dueDate)}` : '';
  return question(
    `Delete the reminder ${quoteName(title)} from the list ${quoteName(list)}${due}?`,
    [id, title, list, dueDate],
  );
}

export async function describeListDelete(args: {
  name: string;
}): Promise<Description> {
  const { reminder } = getRepositories();
  const { id, title } = await reminder.checkDeleteList(args.name);
  const { length } = await reminder.findReminders({
    list: args.name,
    showCompleted: true,
  });
  return question(
    length === 0
      ? `Delete the empty list ${quoteName(title)}?`
      : `Delete the list ${quoteName(title)} and its ${count(length, 'reminder')}?`,
    [id, title],
  );
}

export async function describeEventDelete(args: {
  id: string;
  span?: 'this-event' | 'future-events';
  occurrenceDate?: string;
}): Promise<Description> {
  const { calendar } = getRepositories();
  const { id, span, occurrenceDate } = args;
  const event = occurrenceDate
    ? await calendar.checkExceptOccurrence(id, occurrenceDate)
    : await calendar.checkDeleteEvent(id, span);
  const name = quoteName(event.title);

  let text: string;
  if (occurrenceDate) {
    text = `Delete one occurrence, ${wallTime(occurrenceDate)}, of the repeating event ${name}?`;
  } else if (!repeats(event)) {
    text = `Delete the event ${name} ${when(event)} from the calendar ${quoteName(event.calendar)}?`;
  } else if (span === 'future-events') {
    text = `Delete the whole repeating event ${name}, including past occurrences? The series started ${wallTime(event.startDate, true)}.`;
  } else {
    text = `Delete only the first occurrence, ${startOf(event)}, of the repeating event ${name}?`;
  }
  const others = countOthers(event);
  if (others > 0) {
    text += ` It has ${count(others, 'other attendee')}, who can get a cancellation.`;
  }
  return question(text, [
    event.id,
    event.title,
    event.calendar,
    event.startDate,
  ]);
}

export async function describeInvite(args: {
  id: string;
  attendees: string[];
}): Promise<Description> {
  const event = await getRepositories().calendar.checkInvite(args.id);
  const { id, title, startDate, notes, location, url } = event;
  const details = showValues({ notes, location, url });
  const guests = args.attendees.map((email) => clean(email)).join(', ');
  // Guests receive the title too, so it is not cut. Long details can move the
  // first line out of view, so the guests appear again at the end.
  return question(
    `Invite ${guests} to ${quote(title)} ${when(event)}?${details && ` They will see:${details}\n\nInvited: ${guests}`}`,
    [id, title, startDate, notes, location, url],
  );
}

export async function describeEventUpdate(
  args: { id: string } & Record<string, unknown>,
): Promise<Description> {
  const event = await getRepositories().calendar.findEventById(args.id);
  const others = countOthers(event);
  if (others === 0) {
    return {
      ...describeValues('calendar_write', 'update', args),
      hasAttendees: false,
    };
  }
  const { id, ...values } = args;
  const scope = repeats(event) ? ' Only the first occurrence changes.' : '';
  return {
    ...question(
      `Change ${quoteName(event.title)} ${when(event)}? It has ${count(others, 'other attendee')}.${scope} New values:${showValues(values)}`,
      [id, event.title, event.startDate],
    ),
    hasAttendees: true,
  };
}

/** The question for a change that has no text of its own. */
export function describeValues(
  tool: string,
  action: unknown,
  values: object,
): Description {
  const text = `Run ${tool} with these values?${showValues({ action, ...values })}\n\n${NOTICE}`;
  return { text, key: text };
}
