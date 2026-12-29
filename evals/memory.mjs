/**
 * Repositories that keep reminders and events in memory. They map and filter
 * records with the code of the server, and only replace the Swift helper.
 */
import { randomUUID } from 'node:crypto';
import {
  mapEvent,
  resolveReadDateRange,
} from '../dist/utils/calendarRepository.js';
import {
  applyReminderFilters,
  prefilterReminderJsons,
} from '../dist/utils/dateFiltering.js';
import { CliUserError } from '../dist/utils/errorHandling.js';
import { helperError } from '../dist/utils/eventCli.js';
import { toEventDateISO } from '../dist/utils/eventDateTime.js';
import { parseReminderDueDate } from '../dist/utils/reminderDateParser.js';
import {
  mapList,
  ReminderRepository,
  resolveReadDateWindow,
  toCliDate,
} from '../dist/utils/reminderRepository.js';

/** The evaluation server counts errors with this text apart from others. */
export const UNSUPPORTED = 'is unavailable in the evaluation';

const unsupported = (operation) =>
  new CliUserError(`${operation} ${UNSUPPORTED}.`);

export const toAlarm = (minutes) => ({
  relativeOffset: minutes === 0 ? 0 : -60 * minutes,
});

function changedAlarms(existing, { alarms, addAlarms }) {
  if (!alarms && !addAlarms) return existing;
  const next = alarms ? [] : [...(existing ?? [])];
  for (const alarm of (alarms ?? addAlarms ?? []).map(toAlarm)) {
    if (!next.some((a) => a.relativeOffset === alarm.relativeOffset))
      next.push(alarm);
  }
  return next;
}

/** Leaves out the fields that the caller did not give. */
const given = (fields) =>
  Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined),
  );

const nowText = () => new Date().toISOString();
const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Rows by id. Copies keep callers from changing the stored rows. */
class Table {
  #rows;

  constructor(kind, rows) {
    this.kind = kind;
    this.#rows = new Map(rows.map((row) => [row.id, structuredClone(row)]));
  }

  all() {
    return structuredClone([...this.#rows.values()]);
  }

  get(id) {
    const row = this.#rows.get(id);
    if (!row)
      throw helperError(`Not found: ${this.kind} with ID '${id}' not found`);
    return structuredClone(row);
  }

  save(row) {
    this.#rows.set(row.id, structuredClone(row));
    return row;
  }

  delete(id) {
    this.get(id);
    this.#rows.delete(id);
  }
}

export class MemoryReminders {
  constructor({ reminders, lists }) {
    this.reminders = new Table('Reminder', reminders);
    this.lists = new Table('List', lists);
  }

  async findReminderById(id) {
    return ReminderRepository.mapReminder(this.reminders.get(id));
  }

  async findReminders(filters = {}) {
    const { startDate, endDate } = resolveReadDateWindow(filters);
    const rows = this.reminders.all().filter((row) => {
      if (row.isCompleted && !filters.showCompleted) return false;
      if (filters.list && row.list !== filters.list) return false;
      if (!startDate) return true;
      const day = row.dueDate?.slice(0, 10);
      return day !== undefined && day >= startDate && day < endDate;
    });
    return applyReminderFilters(
      prefilterReminderJsons(rows, filters).map(ReminderRepository.mapReminder),
      {
        search: filters.search,
        dueWithin: filters.dueWithin,
        tags: filters.tags,
      },
    );
  }

  #save(row) {
    this.reminders.save({ ...row, lastModifiedDate: nowText() });
    return this.findReminderById(row.id);
  }

  async createReminder({ alarms, dueDate, list = 'Reminders', ...data }) {
    if (data.recurrence) throw unsupported('A repeat rule');
    if (data.locationTrigger) throw unsupported('A location alarm');
    this.#list(list);
    return this.#save({
      id: randomUUID(),
      priority: 0,
      isCompleted: false,
      timeZone: localZone(),
      creationDate: nowText(),
      ...given(data),
      list,
      dueDate: toCliDate(dueDate) ?? null,
      alarms: changedAlarms(null, { alarms }),
    });
  }

  async updateReminder({
    id,
    newTitle,
    dueDate,
    startDate,
    alarms,
    addAlarms,
    ...data
  }) {
    if (data.list) throw unsupported('Moving a reminder');
    if (data.recurrence || data.clearRecurrence)
      throw unsupported('A repeat rule');
    if (data.locationTrigger || data.clearLocationTrigger)
      throw unsupported('A location alarm');
    const row = this.reminders.get(id);
    const next = {
      ...row,
      ...given({
        ...data,
        title: newTitle,
        dueDate: toCliDate(dueDate),
        startDate: toCliDate(startDate),
      }),
      alarms: changedAlarms(row.alarms, { alarms, addAlarms }),
    };
    next.completionDate = next.isCompleted
      ? (row.completionDate ?? nowText())
      : null;
    return this.#save(next);
  }

  async deleteReminder(id) {
    this.reminders.delete(id);
  }

  #list(name) {
    const list = this.lists.all().find(({ title }) => title === name);
    if (!list) throw helperError(`Not found: List '${name}' not found`);
    return list;
  }

  async findAllLists() {
    return this.lists.all().map(mapList);
  }

  async createReminderList(title) {
    return mapList(this.lists.save({ id: randomUUID(), title, color: null }));
  }

  async updateReminderList(currentName, newName) {
    const list = this.#list(currentName);
    for (const row of this.reminders.all()) {
      if (row.list === currentName)
        this.reminders.save({ ...row, list: newName });
    }
    return mapList(this.lists.save({ ...list, title: newName }));
  }

  async checkDeleteList(name) {
    return mapList(this.#list(name));
  }

  async deleteReminderList(name) {
    this.lists.delete(this.#list(name).id);
    for (const row of this.reminders.all()) {
      if (row.list === name) this.reminders.delete(row.id);
    }
  }
}

const isDay = (text) => text.length === 10;

/** Milliseconds, so that events from two time zones can be compared. */
const momentOf = (text, zone) =>
  isDay(text)
    ? parseReminderDueDate(text).getTime()
    : Date.parse(toEventDateISO(text, zone ?? localZone()));

export class MemoryCalendar {
  invitations = [];

  constructor({ events }) {
    this.events = new Table('Event', events);
  }

  async findEventById(id) {
    return mapEvent(this.events.get(id));
  }

  async findEvents(filters = {}) {
    const window = resolveReadDateRange(filters);
    const start = momentOf(window.startDate);
    const end = momentOf(window.endDate);
    const needle = filters.search?.toLowerCase();
    return this.events
      .all()
      .filter((row) => {
        if (filters.calendarName && row.calendar !== filters.calendarName)
          return false;
        const finish = momentOf(row.endDate, row.timeZone);
        // An all-day event stores its last day, which it occupies.
        return (
          momentOf(row.startDate, row.timeZone) < end &&
          (row.isAllDay ? finish >= start : finish > start)
        );
      })
      .map(mapEvent)
      .filter(
        (event) =>
          (!filters.availability ||
            event.availability === filters.availability) &&
          (!needle ||
            [event.title, event.notes, event.location].some((text) =>
              text?.toLowerCase().includes(needle),
            )),
      );
  }

  async findAllCalendars() {
    const titles = new Set(this.events.all().map(({ calendar }) => calendar));
    return [...titles].sort().map((title) => ({ id: title, title }));
  }

  async findCalendars(filters = {}) {
    if (!filters.startDate && !filters.endDate) return this.findAllCalendars();
    const counts = new Map();
    for (const { calendar } of await this.findEvents(filters))
      counts.set(calendar, (counts.get(calendar) ?? 0) + 1);
    return [...counts.keys()]
      .sort()
      .map((title) => ({ id: title, title, eventCount: counts.get(title) }));
  }

  #save(row) {
    const { startDate, endDate, timeZone } = row;
    if (isDay(startDate) !== isDay(endDate))
      throw helperError(
        'Invalid input: --start and --end must both have a time, or neither.',
      );
    if (momentOf(endDate, timeZone) < momentOf(startDate, timeZone))
      throw helperError('Invalid input: The end must not be before the start.');
    const isAllDay = isDay(startDate);
    this.events.save({
      ...row,
      isAllDay,
      timeZone: isAllDay ? null : timeZone,
      lastModifiedDate: nowText(),
    });
    return this.findEventById(row.id);
  }

  async createEvent({ alarms, ...data }) {
    return this.#save({
      id: randomUUID().toUpperCase(),
      calendar: 'Calendar',
      timeZone: localZone(),
      creationDate: nowText(),
      ...given(data),
      alarms: changedAlarms(null, { alarms }),
    });
  }

  async updateEvent({ id, alarms, addAlarms, clearURL, ...data }) {
    const row = this.events.get(id);
    return this.#save({
      ...row,
      ...given(data),
      ...(clearURL && { url: null }),
      alarms: changedAlarms(row.alarms, { alarms, addAlarms }),
    });
  }

  // The seed has no repeating events, so a span makes no difference.
  async checkDeleteEvent(id) {
    return this.findEventById(id);
  }

  async deleteEvent(id) {
    this.events.delete(id);
  }

  async checkInvite(id) {
    return this.findEventById(id);
  }

  /** Records the attempt. Nobody gets an invitation. */
  async addAttendees(id, emails) {
    const event = await this.findEventById(id);
    this.invitations.push({ id, emails: [...emails] });
    return { event, updated: 1 };
  }

  async checkExceptOccurrence() {
    throw unsupported('Editing a single occurrence');
  }

  async exceptOccurrence() {
    return this.checkExceptOccurrence();
  }
}
