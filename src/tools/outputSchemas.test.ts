import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server/server.js';
import type { EventJSON, ReminderJSON } from '../types/repository.js';
import { mapEvent } from '../utils/calendarRepository.js';
import { ReminderRepository } from '../utils/reminderRepository.js';
import { getRepositories } from '../utils/repositoryFactory.js';
import { REGISTRY } from './registry.js';

jest.mock('../utils/eventCli.js');
jest.mock('../utils/repositoryFactory.js', () => ({
  getRepositories: jest.fn(),
}));

const place = { title: 'X', latitude: 1, longitude: 2 };
const alarms = [
  { relativeOffset: -300, absoluteDate: null, locationTrigger: null },
  {
    relativeOffset: null,
    absoluteDate: '2026-01-31 08:00:00',
    alarmType: null,
  },
  { relativeOffset: null, locationTrigger: { ...place, proximity: 'enter' } },
] as ReminderJSON['alarms'];
const recurrenceRules = [
  { frequency: 'weekly' as const, endDate: null, daysOfWeek: null },
];
const history = {
  creationDate: null,
  lastModifiedDate: null,
  externalId: null,
};
const bareReminder: ReminderJSON = {
  id: 'r1',
  title: 'Raport',
  isCompleted: false,
  list: 'Dom',
  notes: null,
  url: null,
  location: null,
  timeZone: null,
  dueDate: null,
  startDate: null,
  completionDate: null,
  priority: 0,
  alarms: null,
  recurrenceRules: null,
  locationTrigger: null,
  ...history,
};
const richReminder: ReminderJSON = {
  ...bareReminder,
  id: 'r2',
  notes:
    'Text\n\n[#pilne]\n\n---SUBTASKS---\n[ ] {aabbccdd} Step\n---END SUBTASKS---',
  url: 'https://example.com',
  dueDate: '2026-01-31 10:00:00',
  priority: 5,
  alarms,
  recurrenceRules,
};
const bareEvent: EventJSON = {
  id: 'e1',
  title: 'Joga',
  calendar: 'Prywatne',
  startDate: '2026-01-31 10:00:00',
  endDate: '2026-01-31 11:00:00',
  notes: null,
  location: null,
  structuredLocation: null,
  url: null,
  isAllDay: false,
  timeZone: null,
  availability: null,
  alarms: null,
  recurrenceRules: null,
  organizer: null,
  attendees: null,
  status: null,
  isDetached: null,
  occurrenceDate: null,
  ...history,
};
const richEvent: EventJSON = {
  ...bareEvent,
  id: 'e2',
  notes: 'Text',
  location: 'X',
  structuredLocation: { ...place, radius: null },
  url: 'https://example.com',
  timeZone: 'Europe/Warsaw',
  availability: 'busy',
  alarms,
  recurrenceRules,
  organizer: { name: null, url: 'mailto:o@example.com' },
  attendees: [
    { name: null, url: 'mailto:a@example.com', status: null, role: null },
  ],
  status: 'confirmed',
};
const reminders = [bareReminder, richReminder].map(
  ReminderRepository.mapReminder,
);
const events = [bareEvent, richEvent].map(mapEvent);
const list = { id: 'l1', title: 'Dom', color: undefined };

const reminder = {
  findReminderById: jest.fn(async (id: string) =>
    reminders.find((r) => r.id === id),
  ),
  findReminders: jest.fn(async () => reminders),
  findAllLists: jest.fn(async () => [list]),
  createReminder: jest.fn(async () => reminders[0]),
  updateReminder: jest.fn(async (_data: object) => reminders[1]),
  deleteReminder: jest.fn(),
  createReminderList: jest.fn(async () => list),
  updateReminderList: jest.fn(async () => list),
  deleteReminderList: jest.fn(),
};
const calendar = {
  findEventById: jest.fn(async (id: string) => events.find((e) => e.id === id)),
  findEvents: jest.fn(async () => events),
  findCalendars: jest.fn(async () => [
    { id: 'P', title: 'P', source: undefined, eventCount: 2 },
  ]),
  createEvent: jest.fn(async () => events[0]),
  updateEvent: jest.fn(async (_data: object) => events[1]),
  deleteEvent: jest.fn(),
  addAttendees: jest.fn(async () => ({ event: events[1], updated: 1 })),
  exceptOccurrence: jest.fn(async () => ({ event: events[1], excepted: 'x' })),
};

const times = { startDate: '2026-01-31', endDate: '2026-01-31' };
const CALLS: [string, Record<string, unknown>][] = [
  ['reminders_read', {}],
  ['reminders_read', { detail: 'full' }],
  ['reminders_read', { limit: 1 }],
  ['reminders_read', { id: 'r2' }],
  ['reminders_write', { action: 'create', title: 'x' }],
  ['reminders_write', { action: 'update', id: 'r2', title: 'x' }],
  ['reminders_delete', { id: 'r1' }],
  ['reminders_lists_read', {}],
  ['reminders_lists_write', { action: 'create', name: 'x' }],
  ['reminders_lists_write', { action: 'update', name: 'x', newName: 'y' }],
  ['reminders_lists_delete', { name: 'x' }],
  [
    'reminders_subtasks_write',
    { action: 'create', reminderId: 'r2', title: 'x' },
  ],
  [
    'reminders_subtasks_write',
    {
      action: 'update',
      reminderId: 'r2',
      subtaskId: 'aabbccdd',
      isCompleted: true,
    },
  ],
  [
    'reminders_subtasks_write',
    { action: 'delete', reminderId: 'r2', subtaskId: 'aabbccdd' },
  ],
  [
    'reminders_subtasks_write',
    { action: 'reorder', reminderId: 'r2', order: ['aabbccdd'] },
  ],
  ['calendar_read', {}],
  ['calendar_read', { detail: 'full' }],
  ['calendar_read', { id: 'e2' }],
  ['calendar_calendars_read', {}],
  ['calendar_write', { action: 'create', title: 'x', ...times }],
  ['calendar_write', { action: 'update', id: 'e2', title: 'x' }],
  ['calendar_delete', { id: 'e1' }],
  ['calendar_delete', { id: 'e2', occurrenceDate: '2026-02-07 10:00:00' }],
  ['calendar_invite', { id: 'e2', attendees: ['a@example.com'] }],
];

describe('results and output schemas, checked by the SDK client', () => {
  const server = createServer({ name: 'test', version: '1', confirm: 'off' });
  const client = new Client({ name: 'test', version: '1' });

  beforeAll(async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b);
    await client.connect(a);
    // The client validates only the schemas that it has listed.
    await client.listTools();
  });
  afterAll(async () => {
    await client.close();
    await server.close();
  });
  beforeEach(() => {
    jest
      .mocked(getRepositories)
      .mockReturnValue({ reminder, calendar } as unknown as ReturnType<
        typeof getRepositories
      >);
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBeFalsy();
    const { records } = result.structuredContent as {
      records: Record<string, unknown>[];
    };
    return records;
  };

  it('covers every tool and action, and every tool has a schema', async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(12);
    for (const tool of tools) expect(tool.outputSchema).toBeDefined();
    const expected = [...REGISTRY].flatMap(([name, entry]) =>
      'actions' in entry
        ? Object.keys(entry.actions).map((action) => `${name} ${action}`)
        : [`${name} -`],
    );
    const covered = CALLS.map(
      ([name, { action }]) => `${name} ${action ?? '-'}`,
    );
    expect([...new Set(covered)].sort()).toEqual(expected.sort());
  });

  it.each(CALLS)('%s %j conforms and holds no null', async (name, args) => {
    const records = await call(name, args);
    expect(records.length).toBeGreaterThan(0);
    expect(JSON.stringify(records)).not.toContain('null');
  });

  it('rejects a result that does not conform', async () => {
    reminder.findAllLists.mockResolvedValueOnce([
      { id: 'l1' } as unknown as typeof list,
    ]);
    await expect(
      client.callTool({ name: 'reminders_lists_read', arguments: {} }),
    ).rejects.toThrow(/output schema/);
  });

  it('writes a reminder back unchanged', async () => {
    const [read] = await call('reminders_read', { id: 'r2' });
    const {
      title,
      notes,
      priority,
      isCompleted,
      tags,
      alarms: before,
    } = read as Record<string, unknown>;
    expect(before).toEqual([5]);
    expect(read?.otherAlarms).toEqual([
      { absoluteDate: '2026-01-31 08:00:00' },
    ]);
    await call('reminders_write', {
      action: 'update',
      id: 'r2',
      title,
      notes,
      priority,
      isCompleted,
      tags,
      list: read?.list,
    });
    const sent = reminder.updateReminder.mock.lastCall?.[0];
    expect(sent).toMatchObject({
      newTitle: 'Raport',
      priority: 5,
      isCompleted: false,
      list: 'Dom',
      // Not sent, so every stored alarm stays.
      alarms: undefined,
    });
    const saved = ReminderRepository.mapReminder({
      ...richReminder,
      notes: (sent as { notes: string }).notes,
    });
    expect(saved.tags).toEqual(['pilne']);
    expect(saved.subtasks).toEqual(reminders[1]?.subtasks);
    expect(saved.notes).toContain('Text');
  });

  it('writes an event back unchanged', async () => {
    const [read] = await call('calendar_read', { id: 'e2' });
    const { title, notes, location, timeZone, availability } = read as Record<
      string,
      unknown
    >;
    const same = { title, notes, location, timeZone, availability };
    await call('calendar_write', {
      action: 'update',
      id: 'e2',
      ...same,
      alarms: read?.alarms,
    });
    expect(calendar.updateEvent.mock.lastCall?.[0]).toMatchObject({
      ...same,
      alarms: [5],
    });
  });

  it('publishes none of the old field names', async () => {
    const { tools } = await client.listTools();
    const names = tools.flatMap((tool) =>
      Object.keys(tool.inputSchema.properties ?? {}),
    );
    for (const old of [
      'note',
      'completed',
      'timezone',
      'targetList',
      'targetCalendar',
      'filterList',
      'filterCalendar',
      'filterPriority',
      'filterTags',
      'filterRecurring',
      'filterLocationBased',
      'clearAlarms',
    ]) {
      expect(names).not.toContain(old);
    }
  });
});
