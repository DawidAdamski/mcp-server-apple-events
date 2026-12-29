/**
 * An error may say "Nothing was changed." after a failed read only because
 * every action makes at most one changing call, and makes it last.
 */

import { execFile } from 'node:child_process';
import { request } from '../utils/caldavClient.js';
import { handleToolCall } from './index.js';

jest.mock('node:child_process');
jest.mock('../utils/caldavClient.js');
jest.mock('../utils/caldavOccurrence.js', () => ({
  ...jest.requireActual('../utils/caldavOccurrence.js'),
  exceptOccurrenceViaCalDav: jest.fn(async () => {
    calls.push('caldav change');
    return { excepted: '20260921' };
  }),
}));
jest.mock('../utils/caldavCredentials.js', () => ({
  resolveCalDavCredentials: jest.fn(async () => ({
    appleId: 'x',
    password: 'x',
  })),
}));
jest.mock('../utils/projectUtils.js', () => ({
  findProjectRoot: () => '/project',
}));
jest.mock('../utils/binaryValidator.js', () => ({
  findSecureBinaryPath: () => ({ path: '/project/bin/event' }),
  getEnvironmentBinaryConfig: () => ({}),
}));

const REMINDER = {
  id: 'r1',
  title: 'Task',
  isCompleted: false,
  list: 'Work',
  priority: 0,
  notes:
    '---SUBTASKS---\n[ ] {a1b2c3d4} One\n[ ] {b1b2c3d4} Two\n---END SUBTASKS---',
};
const EVENT = {
  id: 'cal:e1',
  title: 'Meeting',
  calendar: 'Work',
  startDate: '2026-09-21 10:00:00',
  endDate: '2026-09-21 11:00:00',
  isAllDay: false,
  recurrenceRules: [{ frequency: 'weekly', interval: 1 }],
};
const LIST = { id: 'l1', title: 'Work' };

const calls: string[] = [];
let failure: Error | undefined;

const answer = (command: string, words: string): string => {
  if (command === '/usr/bin/osascript') return 'OK';
  if (words.startsWith('reminders lists')) {
    return JSON.stringify(words.includes('list ') ? [LIST] : LIST);
  }
  if (words.startsWith('calendar list')) return JSON.stringify([EVENT]);
  return JSON.stringify(words.startsWith('reminders') ? REMINDER : EVENT);
};

beforeEach(() => {
  calls.length = 0;
  failure = undefined;
  jest.mocked(execFile).mockImplementation(((
    command: string,
    args: string[],
    ...rest: unknown[]
  ) => {
    const words = `${args.join(' ')} `;
    const changes =
      command === '/usr/bin/osascript' ||
      /\b(create|update|delete)\b/.test(words);
    calls.push(changes ? 'change' : 'read');
    const callback = rest[rest.length - 1] as (...result: unknown[]) => void;
    callback(failure ?? null, answer(command, words), '');
  }) as unknown as typeof execFile);
});

const ACTIONS: [string, Record<string, unknown>][] = [
  ['reminders_write', { action: 'create', title: 'A' }],
  ['reminders_write', { action: 'update', id: 'r1', title: 'A' }],
  ['reminders_write', { action: 'update', id: 'r1', addTags: ['a'] }],
  ['reminders_delete', { id: 'r1' }],
  [
    'reminders_subtasks_write',
    { action: 'create', reminderId: 'r1', title: 'A' },
  ],
  [
    'reminders_subtasks_write',
    {
      action: 'update',
      reminderId: 'r1',
      subtaskId: 'a1b2c3d4',
      title: 'A',
    },
  ],
  [
    'reminders_subtasks_write',
    { action: 'delete', reminderId: 'r1', subtaskId: 'a1b2c3d4' },
  ],
  [
    'reminders_subtasks_write',
    {
      action: 'reorder',
      reminderId: 'r1',
      order: ['b1b2c3d4', 'a1b2c3d4'],
    },
  ],
  ['reminders_lists_write', { action: 'create', name: 'A' }],
  ['reminders_lists_write', { action: 'update', name: 'Work', newName: 'A' }],
  ['reminders_lists_delete', { name: 'Work' }],
  [
    'calendar_write',
    {
      action: 'create',
      title: 'A',
      startDate: '2026-09-21 10:00:00',
      endDate: '2026-09-21 11:00:00',
    },
  ],
  ['calendar_write', { action: 'update', id: 'cal:e1', title: 'A' }],
  ['calendar_invite', { id: 'cal:e1', attendees: ['a@example.com'] }],
  ['calendar_delete', { id: 'cal:e1' }],
  ['calendar_delete', { id: 'cal:e1', occurrenceDate: '2026-09-21 10:00:00' }],
];

const call = (name: string, args: Record<string, unknown>) =>
  handleToolCall(name, args, { policy: 'off' } as never);

it.each(
  ACTIONS,
)('%s %j changes data once, as its last step', async (name, args) => {
  const result = await call(name, args);
  expect(result).toMatchObject({ isError: false });
  expect(calls.filter((made) => made.endsWith('change'))).toHaveLength(1);
  expect(calls[calls.length - 1]).toMatch(/change$/);
  expect(request).not.toHaveBeenCalled();
});

it('says that nothing was changed when the read before a write fails', async () => {
  failure = Object.assign(new Error('secret access denied'), { code: 1 });
  const { content } = await call('reminders_subtasks_write', {
    action: 'delete',
    reminderId: 'r1',
    subtaskId: 'a1b2c3d4',
  });
  expect(calls).toEqual(['read']);
  expect(content).toEqual([
    {
      type: 'text',
      text: 'Failed to delete subtask: the helper did not return a usable answer. Nothing was changed.',
    },
  ]);
});
