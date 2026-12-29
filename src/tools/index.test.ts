import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import * as handlers from './handlers/index.js';
import { handleToolCall, TOOLS } from './index.js';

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
      targetList: 'Work',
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
    { action: 'update', reminderId: '1', subtaskId: 'aa', completed: true },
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

describe('handleToolCall', () => {
  const confirm = jest.fn<Promise<boolean>, [string, object]>();

  beforeEach(() => {
    jest.clearAllMocks();
    confirm.mockResolvedValue(true);
    for (const handler of mocks) handler.mockResolvedValue(success);
  });

  const expectNothingRan = () => {
    for (const handler of mocks) expect(handler).not.toHaveBeenCalled();
  };

  it('has a case for every tool', () => {
    const covered = new Set([...READS, ...CHANGES].map(([name]) => name));
    expect([...covered].sort()).toEqual(TOOLS.map((tool) => tool.name).sort());
  });

  it.each(READS)('%s runs without asking', async (name, args, handler) => {
    expect(await handleToolCall(name, args, confirm)).toBe(success);
    expect(handler).toHaveBeenCalledWith(args);
    expect(confirm).not.toHaveBeenCalled();
  });

  it.each(
    CHANGES,
  )('%s %j asks once, then runs', async (name, args, handler) => {
    expect(await handleToolCall(name, args, confirm)).toBe(success);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledWith(name, args);
    expect(handler).toHaveBeenCalledWith(args);
  });

  it.each(
    CHANGES,
  )('%s %j does nothing without approval', async (name, args) => {
    confirm.mockResolvedValueOnce(false);
    expect((await handleToolCall(name, args, confirm)).isError).toBe(true);
    confirm.mockRejectedValueOnce(new Error('no form'));
    expect((await handleToolCall(name, args, confirm)).isError).toBe(true);
    expect((await handleToolCall(name, args)).isError).toBe(true);
    expectNothingRan();
  });

  it('runs the reviewed snapshot when the caller changes the arguments', async () => {
    const args = { id: 'reviewed' };
    await handleToolCall('reminders_delete', args, async (_name, reviewed) => {
      expect(reviewed).toEqual({ id: 'reviewed' });
      args.id = 'unreviewed';
      return true;
    });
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
    expect(await handleToolCall(name, {}, confirm)).toEqual(
      failure(`Unknown tool: ${name}`),
    );
  });

  it.each([
    [undefined, 'undefined'],
    [{ action: 'read' }, 'read'],
    [{ action: 'toString' }, 'toString'],
    [{ action: 1 }, '1'],
  ])('rejects the unknown action in %j', async (args, action) => {
    expect(await handleToolCall('reminders_write', args, confirm)).toEqual(
      failure(`Unknown reminders_write action: ${action}`),
    );
    expect(confirm).not.toHaveBeenCalled();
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
      'Use calendar_invite to add attendees.',
    ],
    [
      'calendar_write',
      { action: 'update', id: '1', attendees: ['a@example.com'] },
      'Use calendar_invite to add attendees.',
    ],
    [
      'calendar_write',
      { action: 'update', id: '1', targetCalendar: 'Work' },
      'another calendar is not supported',
    ],
    [
      'calendar_delete',
      { id: '1', span: 'this-event', occurrenceDate: '2026-09-21 09:00:00' },
      'either span or occurrenceDate',
    ],
    [
      'reminders_write',
      { action: 'create', title: 'x', targetList: '  ' },
      'nonblank targetList',
    ],
  ])('%s %j fails before asking', async (name, args, text) => {
    const result = await handleToolCall(name, args, confirm);
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/^Input validation failed: /);
    expect(textOf(result)).toContain(text);
    expect(confirm).not.toHaveBeenCalled();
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
