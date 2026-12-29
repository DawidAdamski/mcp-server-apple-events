import type { Alarm, CalendarEvent, Reminder } from '../types/index.js';
import { NOTES_UNAVAILABLE } from '../utils/constants.js';
import { selectPage } from './pagination.js';
import {
  conciseEvent,
  conciseReminder,
  eventKey,
  fullEvent,
  fullReminder,
  reminderKey,
  splitAlarms,
} from './records.js';

const reminder = (over: Partial<Reminder> = {}): Reminder => ({
  id: 'r1',
  title: 'T',
  list: 'Dom',
  isCompleted: false,
  priority: 0,
  ...over,
});
const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'e1',
  title: 'E',
  calendar: 'Praca',
  startDate: '2026-01-31 10:00:00',
  endDate: '2026-01-31 11:00:00',
  isAllDay: false,
  ...over,
});
const subtasks = '---SUBTASKS---\n[ ] {a1b2c3d4} Step\n---END SUBTASKS---';

describe('concise reminder', () => {
  const base = { id: 'r1', title: 'T', list: 'Dom', isCompleted: false };

  it('leaves out everything that is not set', () => {
    const empty = {
      locationTrigger: null,
      alarms: null,
      recurrenceRules: null,
    };
    expect(conciseReminder(reminder(empty as unknown as object))).toEqual(base);
    expect(
      conciseReminder(reminder({ alarms: [], tags: [], timeZone: 'UTC' })),
    ).toEqual(base);
  });

  it('replaces details with flags', () => {
    const progress = { completed: 0, total: 1, percentage: 0 };
    const full = reminder({
      dueDate: '2026-01-31 10:00:00',
      timeZone: 'UTC',
      priority: 5,
      tags: ['a'],
      subtaskProgress: progress,
      subtasks: [{ id: 'aa', title: 'Step', isCompleted: false }],
      notes: 'text',
      url: 'https://example.com',
      alarms: [{ relativeOffset: 0 }],
      locationTrigger: {
        title: 'X',
        latitude: 1,
        longitude: 1,
        proximity: 'enter',
      },
      recurrenceRules: [{ frequency: 'daily', interval: 1 }],
      creationDate: '2026-01-01',
    });
    expect(conciseReminder(full)).toEqual({
      ...base,
      dueDate: '2026-01-31 10:00:00',
      timeZone: 'UTC',
      priority: 'medium',
      tags: ['a'],
      subtaskProgress: progress,
      hasNotes: true,
      hasUrl: true,
      hasAlarms: true,
      hasLocationTrigger: true,
      isRecurring: true,
    });
  });

  it('gives no time zone for a date without a time', () => {
    expect(
      conciseReminder(reminder({ dueDate: '2026-01-31', timeZone: 'UTC' })),
    ).toEqual({ ...base, dueDate: '2026-01-31' });
  });

  it.each([
    ['[#a] [#b]', {}],
    [subtasks, {}],
    [`[#a]\n\n${subtasks}`, {}],
    [`Text\n\n[#a]\n\n${subtasks}`, { hasNotes: true }],
    [NOTES_UNAVAILABLE, { notesUnavailable: true }],
  ])('notes %j give %j', (notes, flags) => {
    expect(conciseReminder(reminder({ notes }))).toEqual({ ...base, ...flags });
  });
});

describe('concise event', () => {
  it('leaves out ordinary values', () => {
    const plain = event();
    for (const status of ['confirmed', 'none']) {
      expect(
        conciseEvent({
          ...plain,
          availability: 'busy',
          status,
          notes: ' \n',
          attendees: [],
          isDetached: false,
        }),
      ).toEqual(plain);
    }
  });

  it('keeps times, place and counts, and hides notes, url and attendees', () => {
    const kept = {
      timeZone: 'UTC',
      startDateISO: '2026-01-31T10:00:00.000Z',
      endDateISO: '2026-01-31T11:00:00.000Z',
      location: 'Sala 3',
      availability: 'free' as const,
      status: 'tentative',
      isDetached: true,
      occurrenceDate: '2026-01-30',
    };
    const attendee = {
      url: 'mailto:a@example.com',
      status: 'accepted',
      role: 'required',
      type: 'person',
      isCurrentUser: false,
    };
    expect(
      conciseEvent(
        event({
          ...kept,
          notes: 'secret',
          url: 'https://example.com',
          attendees: [attendee, attendee],
          alarms: [{ relativeOffset: 0 }],
          recurrenceRules: [{ frequency: 'weekly', interval: 1 }],
        }),
      ),
    ).toEqual({
      ...event(),
      ...kept,
      hasNotes: true,
      hasUrl: true,
      isRecurring: true,
      attendeeCount: 2,
    });
    expect(conciseEvent(event({ notes: NOTES_UNAVAILABLE }))).toHaveProperty(
      'notesUnavailable',
      true,
    );
  });
});

const place = (proximity: string): Alarm =>
  ({
    locationTrigger: { title: 'X', latitude: 1, longitude: 1, proximity },
  }) as Alarm;

describe('alarms', () => {
  it('turns whole minutes before into unique, ascending numbers', () => {
    expect(
      splitAlarms([
        { relativeOffset: -3600, alarmType: 'display' },
        { relativeOffset: 0 },
        { relativeOffset: -3600 },
        { relativeOffset: -300, ...({ absoluteDate: null } as object) },
      ]),
    ).toEqual({ alarms: [0, 5, 60] });
  });

  it.each<[string, Alarm]>([
    ['after the start', { relativeOffset: 300 }],
    ['at 90 seconds', { relativeOffset: -90 }],
    ['at a fixed time', { absoluteDate: '2026-01-31 08:00:00' }],
    ['by email', { relativeOffset: -300, alarmType: 'email' }],
    ['at a place', place('enter')],
  ])('keeps an alarm %s as it is', (_what, alarm) => {
    expect(splitAlarms([alarm])).toEqual({ otherAlarms: [alarm] });
  });

  it('leaves out alarms that cannot fire', () => {
    expect(splitAlarms([place('none'), {}])).toEqual({});
    expect(splitAlarms(null)).toEqual({});
  });

  it('does not repeat the place that is already locationTrigger', () => {
    const second = place('leave');
    expect(
      splitAlarms([{ relativeOffset: 0 }, place('enter'), second], true),
    ).toEqual({ alarms: [0], otherAlarms: [second] });
    const { locationTrigger } = place('enter');
    const item = reminder({ alarms: [place('enter')], locationTrigger });
    expect(conciseReminder(item)).not.toHaveProperty('hasAlarms');
    expect(conciseReminder(item)).toHaveProperty('hasLocationTrigger', true);
  });
});

describe('full records', () => {
  it('returns notes, priority and alarms in the form that a write takes', () => {
    const stored = reminder({
      notes: `Text\n\n[#a]\n\n${subtasks}`,
      tags: ['a'],
      priority: 2,
      alarms: [{ relativeOffset: -300 }],
      externalId: 'x',
    });
    expect(fullReminder(stored)).toEqual({
      ...stored,
      notes: 'Text',
      priority: 'high',
      alarms: [5],
    });
    expect(fullReminder(reminder({ notes: '[#a]' }))).toEqual({
      ...reminder(),
      priority: 'none',
    });
    expect(
      fullEvent(event({ notes: '[#a]', alarms: [{ relativeOffset: -90 }] })),
    ).toEqual({
      ...event(),
      notes: '[#a]',
      otherAlarms: [{ relativeOffset: -90 }],
    });
  });
});

describe('order', () => {
  const order = <T extends { title: string }>(
    items: T[],
    keyOf: (item: T) => { time: number | undefined; id: string },
  ) =>
    selectPage(items, {
      keyOf,
      render: (r) => r,
      renderSmall: (r) => r,
    }).records.map((r) => (r as T).title);

  it('puts an evening event before the all-day event of the next day', () => {
    // Midnight in the host's time zone starts the all-day event.
    const evening = new Date(2026, 0, 30, 20).toISOString();
    expect(
      order(
        [
          event({ title: 'day', startDate: '2026-01-31', isAllDay: true }),
          event({ title: 'evening', startDateISO: evening }),
          event({ title: 'unreadable', startDate: 'soon' }),
        ],
        eventKey,
      ),
    ).toEqual(['evening', 'day', 'unreadable']);
  });

  it('sorts reminders of different time zones by instant', () => {
    const at = (title: string, dueDate?: string, timeZone?: string) =>
      reminder({ id: title, title, dueDate, timeZone });
    expect(
      order(
        [
          at('none'),
          at('New York', '2026-01-31 08:00:00', 'America/New_York'),
          at('Tokyo', '2026-01-31 09:00:00', 'Asia/Tokyo'),
        ],
        reminderKey,
      ),
    ).toEqual(['Tokyo', 'New York', 'none']);
  });

  it('tells two occurrences with one ID apart', () => {
    const items = [
      event({ title: 'second', startDate: '2026-02-07 10:00:00' }),
      event({ title: 'first' }),
    ];
    const read = (cursor?: string) =>
      selectPage(items, {
        keyOf: eventKey,
        render: (r) => r,
        renderSmall: conciseEvent,
        limit: 1,
        cursor,
      });
    const first = read();
    const second = read(first.page.nextCursor);
    expect([...first.records, ...second.records]).toEqual([items[1], items[0]]);
    expect(second.page.nextCursor).toBeUndefined();
  });
});
