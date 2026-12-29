import type { CalendarEvent, Reminder } from '../types/index.js';
import { getRepositories } from '../utils/repositoryFactory.js';
import {
  describeEventDelete,
  describeEventUpdate,
  describeInvite,
  describeListDelete,
  describeReminderDelete,
  describeReminderUpdate,
  describeSubtasks,
  describeValues,
  NOTICE,
} from './describe.js';

jest.mock('../utils/repositoryFactory.js', () => ({
  getRepositories: jest.fn(),
}));

const calendar = {
  findEventById: jest.fn(),
  checkInvite: jest.fn(),
  checkDeleteEvent: jest.fn(),
  checkExceptOccurrence: jest.fn(),
};
const reminder = {
  findReminderById: jest.fn(),
  findReminders: jest.fn(),
  checkDeleteList: jest.fn(),
};

const event = (over: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: 'e1',
  title: 'Dentysta',
  calendar: 'Prywatne',
  startDate: '2026-01-31 10:00:00',
  endDate: '2026-01-31 11:00:00',
  isAllDay: false,
  ...over,
});
const series = (over: Partial<CalendarEvent> = {}) =>
  event({
    title: 'Joga',
    startDate: '2024-09-02 10:00:00',
    recurrenceRules: [{ frequency: 'weekly', interval: 1 }],
    ...over,
  });
const attendee = (isCurrentUser = false) => ({
  url: 'mailto:a@example.com',
  status: 'accepted',
  role: 'required',
  type: 'person',
  isCurrentUser,
});
const ask = (text: string) => `${text}\n\n${NOTICE}`;

beforeEach(() => {
  jest.resetAllMocks();
  jest
    .mocked(getRepositories)
    .mockReturnValue({ calendar, reminder } as unknown as ReturnType<
      typeof getRepositories
    >);
});

describe('reminders', () => {
  const item = (over: Partial<Reminder> = {}) =>
    reminder.findReminderById.mockResolvedValue({
      id: 'r1',
      title: 'Raport',
      list: 'Dom',
      isCompleted: false,
      priority: 0,
      ...over,
    });

  it.each([
    [{}, 'Delete the reminder "Raport" from the list "Dom"?'],
    [
      { dueDate: '2026-01-31' },
      'Delete the reminder "Raport" from the list "Dom", due 2026-01-31?',
    ],
    [
      { dueDate: '2026-01-31 08:30:00' },
      'Delete the reminder "Raport" from the list "Dom", due 2026-01-31 08:30?',
    ],
  ])('names the reminder %j', async (over, text) => {
    item(over);
    expect((await describeReminderDelete({ id: 'r1' })).text).toBe(ask(text));
  });

  it('cleans quotes, line breaks and hidden characters in a title', async () => {
    item({ title: 'A" from the list “B”\r\nC\u202ED\u200BE' });
    expect((await describeReminderDelete({ id: 'r1' })).text).toBe(
      ask(
        'Delete the reminder "A\' from the list \'B\' ↵ C D\uFFFDE" from the list "Dom"?',
      ),
    );
  });

  it('cuts a long title, and the key still tells the full titles apart', async () => {
    item({ title: `${'x'.repeat(500)}1` });
    const one = await describeReminderDelete({ id: 'r1' });
    item({ title: `${'x'.repeat(500)}2` });
    const two = await describeReminderDelete({ id: 'r1' });
    expect(one.text).toContain(`"${'x'.repeat(120)}… (cut)"`);
    expect(two.text).toBe(one.text);
    expect(two.key).not.toBe(one.key);
  });

  it.each([
    [0, 'Delete the empty list "Dom"?'],
    [
      1,
      'Delete the list "Dom" and its 1 reminder? If you share the list, others can lose it too. It holds:\n- "R0"',
    ],
    [
      34,
      'Delete the list "Dom" and its 34 reminders? If you share the list, others can lose it too. It holds:\n- "R0"\n- "R1"\n- "R2"\n- "R3"\n- "R4"\n- and 29 more',
    ],
  ])('counts %i reminders, completed ones included', async (count, text) => {
    reminder.checkDeleteList.mockResolvedValue({ id: 'l1', title: 'Dom' });
    reminder.findReminders.mockResolvedValue(
      Array.from({ length: count }, (_, i) => ({
        id: `r${i}`,
        title: `R${i}`,
      })),
    );
    expect((await describeListDelete({ name: 'Dom' })).text).toBe(ask(text));
    expect(reminder.findReminders).toHaveBeenCalledWith({
      list: 'Dom',
      showCompleted: true,
    });
  });
});

it('notices that a list holds other reminders than the approved ones', async () => {
  reminder.checkDeleteList.mockResolvedValue({ id: 'l1', title: 'Dom' });
  const holding = (id: string) =>
    reminder.findReminders.mockResolvedValue([{ id, title: 'Same' }]);
  holding('a');
  const one = await describeListDelete({ name: 'Dom' });
  holding('b');
  const two = await describeListDelete({ name: 'Dom' });
  expect(two.text).toBe(one.text);
  expect(two.key).not.toBe(one.key);
});

describe('changes that name their item', () => {
  beforeEach(() =>
    reminder.findReminderById.mockResolvedValue({
      id: 'r1',
      title: 'Paszport',
      list: 'Dom',
      subtasks: [
        { id: 'a1', title: 'Zdjęcie', isCompleted: false },
        { id: 'b1', title: 'Wniosek', isCompleted: false },
      ],
    }),
  );

  it('shows the title of a reminder', async () => {
    const { text } = await describeReminderUpdate({
      id: 'r1',
      isCompleted: true,
    });
    expect(text).toBe(
      ask(
        'Change the reminder "Paszport" from the list "Dom"? New values:\nisCompleted: true',
      ),
    );
  });

  it.each([
    [
      'delete' as const,
      { subtaskId: 'a1' },
      'Change the subtask "Zdjęcie" of the reminder "Paszport" from the list "Dom"?\naction: "delete"',
    ],
    [
      'create' as const,
      { title: 'Opłata' },
      'Change the subtasks of the reminder "Paszport" from the list "Dom"?\naction: "create"\ntitle: "Opłata"',
    ],
    [
      'reorder' as const,
      { order: ['b1', 'a1'] },
      'Change the subtasks of the reminder "Paszport" from the list "Dom"?\naction: "reorder"\norder: ["Wniosek","Zdjęcie"]',
    ],
  ])('shows the titles of subtasks on %s', async (action, args, text) => {
    const describeChange = describeSubtasks(action);
    expect((await describeChange({ reminderId: 'r1', ...args })).text).toBe(
      ask(text),
    );
  });
});

describe('text that could mislead', () => {
  const shown = async (notes: string) => {
    calendar.checkInvite.mockResolvedValue(event({ notes }));
    const { text } = await describeInvite({ id: 'e1', attendees: ['a@b.com'] });
    return /\nnotes: "(.*)"\n/.exec(text)?.[1];
  };

  it.each([
    [
      'variation selectors',
      'Hi\u{E0100}\u{E01EF}\uFE0F',
      'Hi\uFFFD\uFFFD\uFFFD',
    ],
    ['joiners', 'Hi\u200C\u200D\u200Dx', 'Hi\uFFFD\uFFFD\uFFFDx'],
    ['Hangul fillers', 'Hi\u3164\u115F\uFFA0', 'Hi\uFFFD\uFFFD\uFFFD'],
    ['tag characters', 'Hi\u{E0041}', 'Hi\uFFFD'],
    ['a run of selectors after an emoji', '❤️\uFE0F\uFE0F', '❤️\uFFFD\uFFFD'],
  ])('shows %s', async (_name, notes, text) => {
    expect(await shown(notes)).toBe(text);
  });

  it('keeps emoji whole', async () => {
    const emoji = '👨‍👩‍👧 ❤️ 👩🏽‍💻 🏳️‍🌈';
    expect(await shown(emoji)).toBe(emoji);
  });

  it.each([
    'ʺ',
    '״',
    '❞',
    '⹂',
    '”',
  ])('replaces the quotation mark %s', async (mark) => {
    expect(await shown(`a${mark}b`)).toBe("a'b");
  });

  it('counts long runs of blanks', async () => {
    expect(await shown(`a${'\u3000'.repeat(50)}b`)).toBe('a [50 spaces] b');
    expect(await shown('a  b')).toBe('a  b');
  });
});

describe('event deletion', () => {
  it.each([
    [
      event(),
      {},
      'Delete the event "Dentysta" on 2026-01-31 10:00 from the calendar "Prywatne"?',
    ],
    [
      event({ isAllDay: true, startDate: '2026-01-31 00:00:00' }),
      { span: 'future-events' as const },
      'Delete the event "Dentysta" on 2026-01-31 from the calendar "Prywatne"?',
    ],
    [
      series(),
      {},
      'Delete only the first occurrence, 2024-09-02 10:00, of the repeating event "Joga"?',
    ],
    [
      series(),
      { span: 'this-event' as const },
      'Delete only the first occurrence, 2024-09-02 10:00, of the repeating event "Joga"?',
    ],
    [
      series(),
      { span: 'future-events' as const },
      'Delete the whole repeating event "Joga", including past occurrences? The series started 2024-09-02.',
    ],
  ])('case %#', async (found, args, text) => {
    calendar.checkDeleteEvent.mockResolvedValue(found);
    expect((await describeEventDelete({ id: 'e1', ...args })).text).toBe(
      ask(text),
    );
    expect(calendar.checkDeleteEvent).toHaveBeenCalledWith(
      'e1',
      'span' in args ? args.span : undefined,
    );
  });

  it('shows the wall time of one occurrence', async () => {
    calendar.checkExceptOccurrence.mockResolvedValue(series());
    const { text } = await describeEventDelete({
      id: 'e1',
      occurrenceDate: '2026-02-07T10:00:00+01:00',
    });
    expect(text).toBe(
      ask(
        'Delete one occurrence, 2026-02-07 10:00, of the repeating event "Joga"?',
      ),
    );
    expect(calendar.checkDeleteEvent).not.toHaveBeenCalled();
  });
});

it('says that others can get a cancellation', async () => {
  calendar.checkDeleteEvent.mockResolvedValue(
    event({ attendees: [attendee(true), attendee()] }),
  );
  expect((await describeEventDelete({ id: 'e1' })).text).toBe(
    ask(
      'Delete the event "Dentysta" on 2026-01-31 10:00 from the calendar "Prywatne"? It has 1 other attendee, who can get a cancellation.',
    ),
  );
});

describe('invitations', () => {
  const args = { id: 'e1', attendees: ['anna@example.com', 'jan@example.com'] };

  it('shows everything the guests will see', async () => {
    calendar.checkInvite.mockResolvedValue(
      event({
        title: 'Warsztat',
        notes: 'Line 1\nLine "2"',
        location: 'Sala 3',
        url: 'https://example.com',
        attendees: [
          attendee(true),
          { ...attendee(), url: 'mailto:ola@example.com' },
        ],
      }),
    );
    expect((await describeInvite(args)).text).toBe(
      ask(
        'Invite anna@example.com, jan@example.com to "Warsztat" on 2026-01-31 10:00? They will see:\nends: "2026-01-31 11:00"\nother guests: ["ola@example.com"]\nnotes: "Line 1 ↵ Line \'2\'"\nlocation: "Sala 3"\nurl: "https://example.com"\n\nInvited: anna@example.com, jan@example.com',
      ),
    );
  });

  it('never cuts what other people receive', async () => {
    const secret = 'PRIVATE';
    calendar.checkInvite.mockResolvedValue(
      event({
        title: `${'t'.repeat(300)}${secret}`,
        notes: `${'n'.repeat(500)}${secret}`,
      }),
    );
    const { text } = await describeInvite(args);
    expect(text.split(secret)).toHaveLength(3);
    expect(text).not.toContain('(cut)');
  });

  it('says when the event repeats', async () => {
    calendar.checkInvite.mockResolvedValue(series());
    expect((await describeInvite(args)).text).toBe(
      ask(
        'Invite anna@example.com, jan@example.com to "Joga" (repeating event, series started 2024-09-02)? They will see:\nends: "2026-01-31 11:00"\nrepeats: [{"frequency":"weekly","interval":1}]\n\nInvited: anna@example.com, jan@example.com',
      ),
    );
  });

  it('changes its key when the notes change', async () => {
    calendar.checkInvite.mockResolvedValueOnce(event({ notes: 'a' }));
    const one = await describeInvite(args);
    calendar.checkInvite.mockResolvedValueOnce(event({ notes: 'b' }));
    expect((await describeInvite(args)).key).not.toBe(one.key);
  });
});

describe('event updates', () => {
  const args = { id: 'e1', notes: 'x\ny', url: null, alarms: [5, 10] };

  it('counts attendees other than the user and shows the new values', async () => {
    calendar.findEventById.mockResolvedValue(
      event({ attendees: [attendee(true), attendee(), attendee()] }),
    );
    const result = await describeEventUpdate(args);
    expect(result.hasAttendees).toBe(true);
    expect(result.text).toBe(
      ask(
        'Change "Dentysta" on 2026-01-31 10:00? It has 2 other attendees. New values:\nnotes: "x ↵ y"\nurl: (removed)\nalarms: [5,10]\n\n2 other attendees can see this change.',
      ),
    );
  });

  it('says that only the first occurrence changes', async () => {
    calendar.findEventById.mockResolvedValue(
      series({ attendees: [attendee()] }),
    );
    expect((await describeEventUpdate({ id: 'e1', title: 'N' })).text).toBe(
      ask(
        'Change "Joga" (repeating event, series started 2024-09-02)? It has 1 other attendee. Only the first occurrence changes. New values:\ntitle: "N"\n\n1 other attendee can see this change.',
      ),
    );
  });

  it.each([
    [undefined],
    [[attendee(true)]],
  ])('names an event without other attendees too', async (attendees) => {
    calendar.findEventById.mockResolvedValue(event({ attendees }));
    const { text, hasAttendees } = await describeEventUpdate(args);
    expect(hasAttendees).toBe(false);
    expect(text).toBe(
      ask(
        'Change "Dentysta" on 2026-01-31 10:00? New values:\nnotes: "x ↵ y"\nurl: (removed)\nalarms: [5,10]',
      ),
    );
  });
});

describe('any other write', () => {
  it('shows every value, cleaned and uncut', () => {
    const { text, key } = describeValues('reminders_write', 'create', {
      title: `a"\nid: "b${'x'.repeat(200)}`,
      notes: undefined,
      isCompleted: true,
      locationTrigger: { title: 'Dom”', latitude: 1 },
      tags: ['a\u202Eb'],
    });
    expect(text).toBe(
      ask(
        `Run reminders_write with these values?\naction: "create"\ntitle: "a' ↵ id: 'b${'x'.repeat(200)}"\nisCompleted: true\nlocationTrigger: {"title":"Dom'","latitude":1}\ntags: ["a b"]`,
      ),
    );
    expect(key).toBe(text);
  });
});
