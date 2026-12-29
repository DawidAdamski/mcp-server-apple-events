import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ConfirmPolicy } from '../types/index.js';
import { CliUserError } from '../utils/errorHandling.js';
import { getRepositories } from '../utils/repositoryFactory.js';
import { describeValues } from './describe.js';
import * as handlers from './handlers/index.js';
import { handleToolCall, type Outcome, TOOLS } from './index.js';

jest.mock('../utils/repositoryFactory.js', () => ({
  getRepositories: jest.fn(),
}));

jest.mock('./handlers/index.js', () => ({
  handleReadReminders: jest.fn(),
  handleCreateReminder: jest.fn(),
  handleUpdateReminder: jest.fn(),
  handleDeleteReminder: jest.fn(),
  handleReadReminderLists: jest.fn(),
  handleCreateReminderList: jest.fn(),
  handleUpdateReminderList: jest.fn(),
  handleDeleteReminderList: jest.fn(),
  handleCreateSubtask: jest.fn(),
  handleUpdateSubtask: jest.fn(),
  handleDeleteSubtask: jest.fn(),
  handleReorderSubtasks: jest.fn(),
  handleReadCalendarEvents: jest.fn(),
  handleReadCalendars: jest.fn(),
  handleCreateCalendarEvent: jest.fn(),
  handleUpdateCalendarEvent: jest.fn(),
  handleDeleteCalendarEvent: jest.fn(),
  handleInviteCalendarAttendees: jest.fn(),
}));

const success: CallToolResult = {
  content: [{ type: 'text', text: 'Success' }],
  isError: false,
};
const failure = (text: string): CallToolResult => ({
  content: [{ type: 'text', text }],
  isError: true,
});
const textOf = (result: CallToolResult) =>
  (result.content[0] as { text: string }).text;

const times = {
  startDate: '2025-11-04 14:00:00',
  endDate: '2025-11-04 16:00:00',
};
const READS = [
  ['reminders_read', { id: '123' }, handlers.handleReadReminders],
  ['reminders_lists_read', {}, handlers.handleReadReminderLists],
  ['calendar_read', {}, handlers.handleReadCalendarEvents],
  ['calendar_calendars_read', {}, handlers.handleReadCalendars],
] as const;
const CHANGES = [
  [
    'reminders_write',
    {
      action: 'create',
      title: 'Test',
      dueDate: '2024-12-25 18:00:00',
      list: 'Work',
      url: 'https://example.com/task',
    },
    handlers.handleCreateReminder,
  ],
  [
    'reminders_write',
    { action: 'update', id: '1', title: 'New' },
    handlers.handleUpdateReminder,
  ],
  [
    'reminders_lists_write',
    { action: 'create', name: 'New' },
    handlers.handleCreateReminderList,
  ],
  [
    'reminders_lists_write',
    { action: 'update', name: 'Old', newName: 'New' },
    handlers.handleUpdateReminderList,
  ],
  [
    'reminders_subtasks_write',
    { action: 'create', reminderId: '1', title: 'Step' },
    handlers.handleCreateSubtask,
  ],
  [
    'reminders_subtasks_write',
    { action: 'update', reminderId: '1', subtaskId: 'aa', isCompleted: true },
    handlers.handleUpdateSubtask,
  ],
  [
    'reminders_subtasks_write',
    { action: 'delete', reminderId: '1', subtaskId: 'aa' },
    handlers.handleDeleteSubtask,
  ],
  [
    'reminders_subtasks_write',
    { action: 'reorder', reminderId: '1', order: ['aa'] },
    handlers.handleReorderSubtasks,
  ],
  ['reminders_delete', { id: '1' }, handlers.handleDeleteReminder],
  [
    'reminders_lists_delete',
    { name: 'Old' },
    handlers.handleDeleteReminderList,
  ],
  [
    'calendar_write',
    { action: 'create', title: 'Event', ...times },
    handlers.handleCreateCalendarEvent,
  ],
  [
    'calendar_write',
    { action: 'update', id: '1', title: 'New' },
    handlers.handleUpdateCalendarEvent,
  ],
  ['calendar_delete', { id: '1' }, handlers.handleDeleteCalendarEvent],
  [
    'calendar_invite',
    { id: '1', attendees: ['a@example.com'] },
    handlers.handleInviteCalendarAttendees,
  ],
] as const;

const mocks = Object.values(handlers).filter(jest.isMockFunction);

const other = {
  url: 'mailto:a@example.com',
  status: 'accepted',
  role: 'required',
  type: 'person',
  isCurrentUser: false,
};
const event = {
  id: '1',
  title: 'Event',
  calendar: 'Work',
  ...times,
  isAllDay: false,
};
const item = { id: '1', title: 'Raport', list: 'Dom' };

const reminder = {
  findReminderById: jest.fn(),
  findReminders: jest.fn(),
  checkDeleteList: jest.fn(),
};
const calendar = {
  findEventById: jest.fn(),
  checkInvite: jest.fn(),
  checkDeleteEvent: jest.fn(),
};

describe('handleToolCall', () => {
  const approve = jest.fn<Promise<Outcome>, [string]>();
  const ask = (policy: ConfirmPolicy = 'all', signal?: AbortSignal) => ({
    policy,
    approve,
    signal,
  });

  beforeEach(() => {
    jest.resetAllMocks();
    approve.mockResolvedValue('approved');
    for (const handler of mocks) handler.mockResolvedValue(success);
    reminder.findReminderById.mockResolvedValue(item);
    reminder.findReminders.mockResolvedValue([]);
    reminder.checkDeleteList.mockResolvedValue({ id: 'l', title: 'Old' });
    calendar.findEventById.mockResolvedValue(event);
    calendar.checkInvite.mockResolvedValue(event);
    calendar.checkDeleteEvent.mockResolvedValue(event);
    jest
      .mocked(getRepositories)
      .mockReturnValue({ reminder, calendar } as unknown as ReturnType<
        typeof getRepositories
      >);
  });

  const expectNothingRan = () => {
    for (const handler of mocks) expect(handler).not.toHaveBeenCalled();
  };

  it('has a case for every tool', () => {
    const covered = new Set([...READS, ...CHANGES].map(([name]) => name));
    expect([...covered].sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
  });

  it.each(READS)('%s runs without asking', async (name, args, handler) => {
    expect(await handleToolCall(name, args, ask())).toBe(success);
    expect(handler).toHaveBeenCalledWith(args);
    expect(approve).not.toHaveBeenCalled();
  });

  it.each(
    CHANGES,
  )('%s %j asks once under all, then runs', async (name, args, handler) => {
    expect(await handleToolCall(name, args, ask())).toBe(success);
    expect(approve).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(args);
  });

  it.each(
    CHANGES,
  )('%s %j runs under off without a lookup', async (name, args, handler) => {
    jest.mocked(getRepositories).mockImplementation(() => {
      throw new Error('lookup');
    });
    expect(await handleToolCall(name, args, ask('off'))).toBe(success);
    expect(handler).toHaveBeenCalledWith(args);
    expect(approve).not.toHaveBeenCalled();
  });

  it.each(CHANGES)('%s %j refuses without options', async (name, args) => {
    expect((await handleToolCall(name, args)).isError).toBe(true);
    expectNothingRan();
  });

  it.each<[ConfirmPolicy, string[]]>([
    ['invite', ['calendar_invite']],
    [
      'destructive',
      [
        'reminders_delete',
        'reminders_lists_delete',
        'calendar_delete',
        'calendar_invite',
      ],
    ],
  ])('%s asks only before %j', async (policy, expected) => {
    const asked: string[] = [];
    for (const [name, args] of CHANGES) {
      approve.mockClear();
      expect(await handleToolCall(name, args, ask(policy))).toBe(success);
      if (approve.mock.calls.length > 0) asked.push(name);
    }
    expect(asked).toEqual(expected);
  });

  it.each<ConfirmPolicy>([
    'invite',
    'destructive',
  ])('%s asks before an update of an event with attendees', async (policy) => {
    calendar.findEventById.mockResolvedValue({ ...event, attendees: [other] });
    const args = { action: 'update', id: '1', title: 'New' };
    await handleToolCall('calendar_write', args, ask(policy));
    expect(approve).toHaveBeenCalledWith(
      expect.stringContaining('It has 1 other attendee.'),
    );
  });

  it.each<ConfirmPolicy>([
    'invite',
    'destructive',
  ])('%s asks before the deletion of an event with attendees', async (policy) => {
    calendar.checkDeleteEvent.mockResolvedValue({
      ...event,
      attendees: [other],
    });
    await handleToolCall('calendar_delete', { id: '1' }, ask(policy));
    expect(approve).toHaveBeenCalledWith(
      expect.stringContaining(
        'It has 1 other attendee, who can get a cancellation.',
      ),
    );
  });

  it('runs no other change while a question is open, but still reads', async () => {
    let answer: (outcome: Outcome) => void = () => undefined;
    approve.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const invitation = handleToolCall(
      'calendar_invite',
      { id: '1', attendees: ['a@example.com'] },
      ask('destructive'),
    );
    const update = handleToolCall(
      'calendar_write',
      { action: 'update', id: '1', notes: 'private' },
      ask('destructive'),
    );
    await handleToolCall('calendar_read', {}, ask('destructive'));
    expect(approve).toHaveBeenCalledTimes(1);
    expect(handlers.handleUpdateCalendarEvent).not.toHaveBeenCalled();

    answer('approved');
    await Promise.all([invitation, update]);
    const [invited] = jest.mocked(handlers.handleInviteCalendarAttendees).mock
      .invocationCallOrder;
    const [updated] = jest.mocked(handlers.handleUpdateCalendarEvent).mock
      .invocationCallOrder;
    expect(invited).toBeLessThan(updated ?? 0);
  });

  it('runs the next change after one that failed', async () => {
    jest
      .mocked(handlers.handleDeleteReminder)
      .mockRejectedValueOnce(new Error('broken'));
    await expect(
      handleToolCall('reminders_delete', { id: '1' }, ask('off')),
    ).rejects.toThrow('broken');
    expect(
      await handleToolCall('reminders_delete', { id: '1' }, ask('off')),
    ).toBe(success);
  });

  it('shows the values of a change that has no question of its own', async () => {
    await handleToolCall(
      'reminders_lists_write',
      { action: 'create', name: 'New' },
      ask(),
    );
    expect(approve).toHaveBeenCalledWith(
      describeValues('reminders_lists_write', 'create', { name: 'New' }).text,
    );
  });

  it.each<[Exclude<Outcome, 'approved'>, string]>([
    [
      'declined',
      'The user did not approve this action. Nothing was changed. Do not retry unless the user asks.',
    ],
    ['timeout', 'No answer to the approval request. Nothing was changed.'],
    [
      'unavailable',
      "This action needs the user's approval, and this app cannot ask for it. Nothing was changed. The user can do it in the Calendar or Reminders app.",
    ],
    [
      'too-long',
      'The text is too long to show for approval. Nothing was changed. The user can do it in the Calendar or Reminders app.',
    ],
  ])('%s stops every change', async (outcome, text) => {
    approve.mockResolvedValue(outcome);
    for (const [name, args] of CHANGES) {
      expect(await handleToolCall(name, args, ask())).toEqual(failure(text));
    }
    expect(text).not.toContain('--confirm');
    expectNothingRan();
  });

  it.each([
    ['renamed', { ...item, title: 'Other' }],
    ['moved', { ...item, list: 'Praca' }],
  ])('refuses when the item was %s while waiting', async (_what, changed) => {
    reminder.findReminderById
      .mockResolvedValueOnce(item)
      .mockResolvedValueOnce(changed);
    const result = await handleToolCall('reminders_delete', { id: '1' }, ask());
    expect(textOf(result)).toMatch(/^The item changed while waiting/);
    expectNothingRan();
  });

  it('refuses when the item disappeared while waiting', async () => {
    reminder.findReminderById
      .mockResolvedValueOnce(item)
      .mockRejectedValueOnce(new Error('gone'));
    const result = await handleToolCall('reminders_delete', { id: '1' }, ask());
    expect(textOf(result)).toMatch(/^The item changed while waiting/);
    expectNothingRan();
  });

  it('reports a failed lookup without asking', async () => {
    reminder.findReminderById.mockRejectedValue(
      new CliUserError('Reminder not found.'),
    );
    expect(
      await handleToolCall('reminders_delete', { id: '1' }, ask()),
    ).toEqual(failure('Reminder not found.'));
    expect(approve).not.toHaveBeenCalled();
    expectNothingRan();
  });

  it('does not ask or run after a cancel during the first lookup', async () => {
    const abort = new AbortController();
    reminder.findReminderById.mockImplementation(async () => {
      abort.abort();
      return item;
    });
    await handleToolCall(
      'reminders_delete',
      { id: '1' },
      ask('all', abort.signal),
    );
    expect(approve).not.toHaveBeenCalled();
    expectNothingRan();
  });

  it('does not run after a cancel while the question is open', async () => {
    const abort = new AbortController();
    approve.mockImplementation(async () => {
      abort.abort();
      return 'approved';
    });
    await handleToolCall(
      'reminders_delete',
      { id: '1' },
      ask('all', abort.signal),
    );
    expectNothingRan();
  });

  it('does not run after a cancel during the second lookup', async () => {
    const abort = new AbortController();
    reminder.findReminderById
      .mockResolvedValueOnce(item)
      .mockImplementationOnce(async () => {
        abort.abort();
        return item;
      });
    await handleToolCall(
      'reminders_delete',
      { id: '1' },
      ask('all', abort.signal),
    );
    expect(approve).toHaveBeenCalledTimes(1);
    expectNothingRan();
  });

  it('runs the reviewed snapshot when the caller changes the arguments', async () => {
    const args = { id: 'reviewed' };
    approve.mockImplementation(async () => {
      args.id = 'unreviewed';
      return 'approved';
    });
    await handleToolCall('reminders_delete', args, ask());
    expect(handlers.handleDeleteReminder).toHaveBeenCalledWith({
      id: 'reviewed',
    });
  });

  it.each([
    'unknown_tool',
    '',
    'toString',
    'reminders_tasks',
  ])('rejects the unknown tool "%s"', async (name) => {
    await expect(handleToolCall(name, {}, ask())).rejects.toMatchObject({
      code: -32602,
      message: expect.stringContaining(`Unknown tool: ${name}`),
    });
  });

  it.each([
    [undefined, 'undefined'],
    [{ action: 'read' }, 'read'],
    [{ action: 'toString' }, 'toString'],
    [{ action: 1 }, '1'],
  ])('rejects the unknown action in %j', async (args, action) => {
    expect(await handleToolCall('reminders_write', args, ask())).toEqual(
      failure(`Unknown reminders_write action: ${action}`),
    );
    expect(approve).not.toHaveBeenCalled();
  });

  it.each([
    ['reminders_delete', undefined, 'id'],
    ['reminders_lists_write', { action: 'create' }, 'name'],
    ['reminders_lists_write', { action: 'update', name: 'Old' }, 'newName'],
    ['reminders_lists_delete', {}, 'name'],
    ['reminders_write', { action: 'create' }, 'title'],
    ['calendar_invite', { id: '1', attendees: [] }, 'at least one attendee'],
    [
      'calendar_write',
      { action: 'create', title: 'x', ...times, attendees: ['a@example.com'] },
      'Unknown field "attendees". Use calendar_invite.',
    ],
    [
      'calendar_write',
      { action: 'update', id: '1', attendees: ['a@example.com'] },
      'Unknown field "attendees". Use calendar_invite.',
    ],
    [
      'calendar_write',
      { action: 'update', id: '1', calendar: 'Work' },
      'another calendar is not supported',
    ],
    [
      'calendar_delete',
      { id: '1', span: 'this-event', occurrenceDate: '2026-09-21 09:00:00' },
      'either span or occurrenceDate',
    ],
    [
      'reminders_write',
      { action: 'create', title: 'x', list: '  ' },
      'nonblank list',
    ],
    ['reminders_read', { id: '1', limit: 5 }, 'id: Send id without other'],
    ['calendar_read', { id: '1', detail: 'full' }, 'id: Send id without other'],
    ['reminders_read', { limit: 0 }, 'limit: '],
    ['reminders_read', { limit: 101 }, 'limit: '],
    ['calendar_read', { limit: 1.5 }, 'limit: '],
    ['reminders_read', { cursor: '' }, 'cursor: Use page.nextCursor'],
    ['reminders_read', { cursor: '5' }, 'cursor: Use page.nextCursor'],
    ['reminders_read', { cursor: 'x:1' }, 'cursor: Use page.nextCursor'],
    ['reminders_read', { cursor: '5:' }, 'cursor: Use page.nextCursor'],
  ])('%s %j fails before asking', async (name, args, text) => {
    const result = await handleToolCall(name, args, ask());
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^Input validation failed: /);
    expect(textOf(result)).toContain(text);
    expect(approve).not.toHaveBeenCalled();
    expectNothingRan();
  });

  const recurrenceFields =
    'frequency, interval, endDate, occurrenceCount, daysOfWeek, daysOfMonth, monthsOfYear';
  it.each([
    [
      'reminders_lists_write',
      { action: 'create', name: 'x', foo: 1 },
      'Unknown field "foo". Allowed fields: name.',
    ],
    [
      'reminders_write',
      { action: 'create', title: 'x', addTags: ['a'] },
      '"addTags" is only available for action "update".',
    ],
    [
      'reminders_subtasks_write',
      { action: 'create', reminderId: '1', title: 'x', subtaskId: 'aa' },
      '"subtaskId" is only available for actions "update", "delete".',
    ],
    [
      'reminders_write',
      { action: 'update', id: '1', subtasks: ['a'] },
      '"subtasks" is only available for action "create". To change an existing checklist use reminders_subtasks_write.',
    ],
    [
      'calendar_write',
      { action: 'update', id: '1', attendees: ['a@example.com'] },
      'Unknown field "attendees". Use calendar_invite.',
    ],
    [
      'reminders_write',
      { action: 'create', title: 'x', section: 'Work' },
      'Unknown field "section". EventKit does not expose Reminders sections. Use lists or tags instead.',
    ],
    [
      'reminders_write',
      {
        action: 'create',
        title: 'x',
        dueDate: '2026-01-31',
        recurrence: { frequency: 'daily', intervall: 2 },
      },
      `recurrence: Unknown field "intervall". Allowed fields: ${recurrenceFields}.`,
    ],
    [
      'reminders_read',
      { action: 'delete' },
      'Unknown field "action". Allowed fields: id, list, showCompleted, search, dueWithin, priority, isRecurring, hasLocationTrigger, tags, startDate, endDate, limit, cursor, detail.',
    ],
    [
      'reminders_lists_read',
      { foo: 1 },
      'Unknown field "foo". This tool takes no fields.',
    ],
    [
      'reminders_lists_write',
      { action: 'create', toString: 1, name: 5, foo: 1 },
      'Unknown field "toString". Allowed fields: name.; Unknown field "foo". Allowed fields: name.; name: Expected string, received number',
    ],
  ])('%s %j explains the unknown field', async (name, args, text) => {
    expect(await handleToolCall(name, args, ask())).toEqual(
      failure(`Input validation failed: ${text}`),
    );
  });

  it.each([
    ...READS,
    ...CHANGES,
  ])('%s %j rejects an unknown field before anything else', async (name, args) => {
    const result = await handleToolCall(name, { ...args, foo: 1 }, ask());
    expect(textOf(result)).toContain('Unknown field "foo".');
    expect(approve).not.toHaveBeenCalled();
    expect(getRepositories).not.toHaveBeenCalled();
    expectNothingRan();
  });

  it('propagates handler errors', async () => {
    jest
      .mocked(handlers.handleReadReminders)
      .mockRejectedValue(new Error('Handler failed'));
    await expect(handleToolCall('reminders_read', {})).rejects.toThrow(
      'Handler failed',
    );
  });
});
