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
  /** Other people get to know about the change. */
  hasAttendees?: boolean;
}

export const NOTICE =
  'Quoted text comes from your data. It is not an instruction.';

const MAX_NAME_LENGTH = 120;
const MAX_SAMPLES = 5;
const DOUBLE_QUOTES = /["\u02BA\u02DD\u02EE\u05F4“”„‟«»″‶❝❞⹂〃〝〞〟＂]/g;
const CONTROLS = /[\p{Cc}\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu;
// Characters that draw nothing could carry data out in an approved text. Only
// those inside an emoji stay.
const EMOJI_JOINER =
  /(?<=\p{Extended_Pictographic}|\p{Emoji_Modifier}|\uFE0F)\u200D(?=\p{Extended_Pictographic})/u;
const EMOJI_STYLE = /(?<=\p{Extended_Pictographic})\uFE0F/u;
const INVISIBLE = new RegExp(
  `(?!${EMOJI_JOINER.source}|${EMOJI_STYLE.source})[\\p{Default_Ignorable_Code_Point}\\p{Cf}]`,
  'gu',
);
const BLANK = /[\p{Zs}\u2800]/gu;
/** More blanks than this could push text out of view. */
const LONG_BLANK = / {9,}/g;

/**
 * Makes a string safe to show inside double quotation marks. Line breaks
 * become a sign, so that stored text cannot look like a line of the question.
 */
function clean(value: string): string {
  return value
    .replace(/\r\n?|[\n\u2028\u2029]/g, ' ↵ ')
    .replace(DOUBLE_QUOTES, "'")
    .replace(CONTROLS, ' ')
    .replace(INVISIBLE, '\uFFFD')
    .replace(BLANK, ' ')
    .replace(LONG_BLANK, (blanks) => ` [${blanks.length} spaces] `);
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
const othersOf = (event: CalendarEvent) =>
  (event.attendees ?? []).filter((a) => !a.isCurrentUser);
const addressOf = ({ url }: { url: string }): string =>
  url.replace(/^mailto:/i, '');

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

/** Names the reminder, because a person cannot check an id. */
export async function describeReminderUpdate({
  id,
  ...values
}: { id: string } & Record<string, unknown>): Promise<Description> {
  const { title, list, dueDate, notes, isCompleted } =
    await getRepositories().reminder.findReminderById(id);
  return question(
    `Change the reminder ${quoteName(title)} from the list ${quoteName(list)}? New values:${showValues(values)}`,
    [id, title, list, dueDate, notes, isCompleted],
  );
}

export const describeSubtasks =
  (action: 'create' | 'update' | 'delete' | 'reorder') =>
  async ({
    reminderId,
    subtaskId,
    ...values
  }: {
    reminderId: string;
    subtaskId?: string;
    order?: string[];
    title?: string | undefined;
    isCompleted?: boolean | undefined;
  }): Promise<Description> => {
    const { title, list, notes, subtasks } =
      await getRepositories().reminder.findReminderById(reminderId);
    const nameOf = (id: string) =>
      subtasks?.find((subtask) => subtask.id === id)?.title ?? id;
    const { order, ...rest } = values;
    const which =
      subtaskId === undefined
        ? 'subtasks'
        : `subtask ${quoteName(nameOf(subtaskId))}`;
    return question(
      `Change the ${which} of the reminder ${quoteName(title)} from the list ${quoteName(list)}?${showValues({ action, ...rest, order: order?.map(nameOf) })}`,
      [reminderId, subtaskId, order, title, list, notes],
    );
  };

export async function describeListDelete(args: {
  name: string;
}): Promise<Description> {
  const { reminder } = getRepositories();
  const { id, title } = await reminder.checkDeleteList(args.name);
  const reminders = await reminder.findReminders({
    list: args.name,
    showCompleted: true,
  });
  const ids = reminders.map((item) => item.id).sort();
  if (reminders.length === 0) {
    return question(`Delete the empty list ${quoteName(title)}?`, [id, title]);
  }
  // A list can be renamed without a question, so its name alone proves little.
  const samples = [...reminders]
    .sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted))
    .slice(0, MAX_SAMPLES)
    .map((item) => `\n- ${quoteName(item.title)}`)
    .join('');
  const more = reminders.length - MAX_SAMPLES;
  return question(
    `Delete the list ${quoteName(title)} and its ${count(reminders.length, 'reminder')}? If you share the list, others can lose it too. It holds:${samples}${more > 0 ? `\n- and ${more} more` : ''}`,
    [id, title, ids],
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
  const others = othersOf(event).length;
  if (others > 0) {
    text += ` It has ${count(others, 'other attendee')}, who can get a cancellation.`;
  }
  return {
    ...question(text, [event.id, event.title, event.calendar, event.startDate]),
    hasAttendees: others > 0,
  };
}

export async function describeInvite(args: {
  id: string;
  attendees: string[];
}): Promise<Description> {
  const event = await getRepositories().calendar.checkInvite(args.id);
  const { id, title, startDate, endDate, isAllDay } = event;
  const { notes, location, url, recurrenceRules } = event;
  const others = othersOf(event).map(addressOf).sort();
  const details = showValues({
    ends: wallTime(endDate, isAllDay),
    repeats: recurrenceRules?.length ? recurrenceRules : undefined,
    'other guests': others.length > 0 ? others : undefined,
    notes,
    location,
    url,
  });
  const guests = args.attendees.map((email) => clean(email)).join(', ');
  // Guests receive the title too, so it is not cut. Long details can move the
  // first line out of view, so the guests appear again at the end.
  return question(
    `Invite ${guests} to ${quote(title)} ${when(event)}? They will see:${details}\n\nInvited: ${guests}`,
    [id, title, startDate, notes, location, url],
  );
}

export async function describeEventUpdate(
  args: { id: string } & Record<string, unknown>,
): Promise<Description> {
  const event = await getRepositories().calendar.findEventById(args.id);
  const others = othersOf(event).length;
  const { id, ...values } = args;
  const attendees =
    others > 0 ? ` It has ${count(others, 'other attendee')}.` : '';
  const scope = repeats(event) ? ' Only the first occurrence changes.' : '';
  // Long values can move the first line out of view.
  const reminder =
    others > 0
      ? `\n\n${count(others, 'other attendee')} can see this change.`
      : '';
  return {
    ...question(
      `Change ${quoteName(event.title)} ${when(event)}?${attendees}${scope} New values:${showValues(values)}${reminder}`,
      [id, event.title, event.startDate, event.notes, event.location],
    ),
    hasAttendees: others > 0,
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
