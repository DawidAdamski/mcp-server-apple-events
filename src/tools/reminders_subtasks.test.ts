/**
 * reminders_subtasks.test.ts
 *
 * Exercises the `reminders_subtasks_write` tool end-to-end through `handleToolCall`,
 * with only the repository (CLI boundary) mocked. The previous version of
 * this file mocked every handler — including all subtask handlers — and so
 * the actual handler functions in `handlers/subtaskHandlers.ts` were never
 * executed, leaving them at 0% function/branch coverage even though the
 * suite was green.
 */

import type { ToolArguments } from '../types/index.js';
import { reminderRepository } from '../utils/reminderRepository.js';
import { handleToolCall } from './index.js';

// `projectUtils.ts` reaches for `import.meta.url`, which Jest's CommonJS
// transformer cannot represent. Stub it out so the import chain that pulls
// `tools/index.ts → handlers → eventCli → projectUtils` stays parseable.
jest.mock('../utils/projectUtils.js', () => ({
  findProjectRoot: jest.fn(() => '/test/project'),
}));

jest.mock('../utils/reminderRepository.js', () => ({
  reminderRepository: {
    findReminderById: jest.fn(),
    updateReminder: jest.fn(),
  },
}));

const mockRepo = reminderRepository as unknown as {
  findReminderById: jest.Mock;
  updateReminder: jest.Mock;
};

const callSubtaskTool = (args?: ToolArguments) =>
  handleToolCall('reminders_subtasks_write', args, { policy: 'off' });

const reminderWithoutSubtasks = {
  id: 'reminder-123',
  title: 'Parent reminder',
  list: 'Default',
  isCompleted: false,
  priority: 0,
  notes: 'Some user notes',
};

const reminderWithTwoSubtasks = {
  ...reminderWithoutSubtasks,
  notes:
    'Some user notes\n\n---SUBTASKS---\n[ ] {aabbccdd} First subtask\n[x] {eeff0011} Second subtask\n---END SUBTASKS---',
};

const textOf = (result: Awaited<ReturnType<typeof handleToolCall>>): string => {
  const textContent = result.content?.find(
    (item) => item.type === 'text' && 'text' in item,
  );
  return textContent && 'text' in textContent
    ? (textContent.text as string)
    : '';
};

const jsonMirrorOf = (
  result: Awaited<ReturnType<typeof handleToolCall>>,
): unknown => {
  const jsonContent = result.content?.find((item) => {
    if (item.type !== 'text' || !('text' in item)) return false;
    try {
      JSON.parse(item.text as string);
      return true;
    } catch {
      return false;
    }
  });
  if (!jsonContent || !('text' in jsonContent)) {
    throw new Error('Expected JSON mirror content');
  }
  return JSON.parse(jsonContent.text as string);
};

describe('reminders_subtasks_write tool', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('create', () => {
    it('appends a new subtask to existing notes and saves the updated notes', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithoutSubtasks);
      mockRepo.updateReminder.mockResolvedValue(undefined);

      const result = await callSubtaskTool({
        action: 'create',
        reminderId: 'reminder-123',
        title: 'New subtask',
      });

      expect(mockRepo.updateReminder).toHaveBeenCalledTimes(1);
      const update = mockRepo.updateReminder.mock.calls[0][0];
      expect(update.id).toBe('reminder-123');
      expect(update.notes).toContain('---SUBTASKS---');
      expect(update.notes).toContain('New subtask');
      expect(textOf(result)).toBe('Created subtask.');
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          provenance: {
            source: 'apple-calendar-reminders',
            trust: 'untrusted',
          },
          records: [expect.objectContaining({ title: 'New subtask' })],
        }),
      );
      expect(jsonMirrorOf(result)).toEqual(result.structuredContent);
    });

    it('rejects subtask titles that contain newlines (forging defense)', async () => {
      const result = await callSubtaskTool({
        action: 'create',
        reminderId: 'reminder-123',
        title: 'Real\n[x] {ffffffff} Pwned',
      });

      expect(result.isError).toBe(true);
      expect(mockRepo.updateReminder).not.toHaveBeenCalled();
    });
  });

  describe('update', () => {
    it('updates an existing subtask title and persists the notes', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);
      mockRepo.updateReminder.mockResolvedValue(undefined);

      const result = await callSubtaskTool({
        action: 'update',
        reminderId: 'reminder-123',
        subtaskId: 'aabbccdd',
        title: 'Renamed first subtask',
      });

      expect(mockRepo.updateReminder).toHaveBeenCalledTimes(1);
      const update = mockRepo.updateReminder.mock.calls[0][0];
      expect(update.notes).toContain('Renamed first subtask');
      expect(textOf(result)).toBe('Updated subtask.');
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          records: [
            {
              reminderId: 'reminder-123',
              subtaskId: 'aabbccdd',
              title: 'Renamed first subtask',
              isCompleted: false,
            },
          ],
        }),
      );
    });

    it.each([
      [{ isCompleted: true }, 'First subtask', true],
      [{ title: '  Trimmed title  ' }, 'Trimmed title', false],
    ])('returns the persisted state for %j', async (changes, title, isCompleted) => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);
      mockRepo.updateReminder.mockResolvedValue(undefined);
      const result = await callSubtaskTool({
        action: 'update',
        reminderId: 'reminder-123',
        subtaskId: 'aabbccdd',
        ...changes,
      });
      expect(result.isError).toBe(false);
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          records: [
            {
              reminderId: 'reminder-123',
              subtaskId: 'aabbccdd',
              title,
              isCompleted,
            },
          ],
        }),
      );
      const persistedNotes = mockRepo.updateReminder.mock.calls[0][0].notes;
      expect(persistedNotes).toContain(
        `${isCompleted ? '[x]' : '[ ]'} {aabbccdd} ${title}`,
      );
      expect(jsonMirrorOf(result)).toEqual(result.structuredContent);
    });

    it('returns an error when the subtask ID does not exist', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);

      const result = await callSubtaskTool({
        action: 'update',
        reminderId: 'reminder-123',
        subtaskId: 'deadbeef',
        title: 'Whatever',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toContain("Subtask with ID 'deadbeef' not found");
    });
  });

  describe('delete', () => {
    it('removes the subtask and saves the trimmed notes', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);
      mockRepo.updateReminder.mockResolvedValue(undefined);

      const result = await callSubtaskTool({
        action: 'delete',
        reminderId: 'reminder-123',
        subtaskId: 'aabbccdd',
      });

      const update = mockRepo.updateReminder.mock.calls[0][0];
      expect(update.notes).not.toContain('First subtask');
      expect(update.notes).toContain('Second subtask');
      expect(textOf(result)).toBe('Deleted subtask.');
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          records: [{ reminderId: 'reminder-123', subtaskId: 'aabbccdd' }],
        }),
      );
      expect(jsonMirrorOf(result)).toEqual(result.structuredContent);
    });
  });

  describe('reorder', () => {
    it('reorders subtasks to match the supplied order', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);
      mockRepo.updateReminder.mockResolvedValue(undefined);

      const result = await callSubtaskTool({
        action: 'reorder',
        reminderId: 'reminder-123',
        order: ['eeff0011', 'aabbccdd'],
      });

      const update = mockRepo.updateReminder.mock.calls[0][0];
      const text = update.notes as string;
      const idxSecond = text.indexOf('Second subtask');
      const idxFirst = text.indexOf('First subtask');
      expect(idxSecond).toBeLessThan(idxFirst);
      expect(textOf(result)).toBe('Reordered subtasks.');
      expect(result.structuredContent).toEqual(
        expect.objectContaining({
          records: [
            { reminderId: 'reminder-123', order: ['eeff0011', 'aabbccdd'] },
          ],
        }),
      );
      expect(jsonMirrorOf(result)).toEqual(result.structuredContent);
    });

    it('rejects a reorder list that omits an existing subtask ID', async () => {
      mockRepo.findReminderById.mockResolvedValue(reminderWithTwoSubtasks);

      const result = await callSubtaskTool({
        action: 'reorder',
        reminderId: 'reminder-123',
        order: ['aabbccdd'],
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'order must list every subtask id once. Call reminders_read with the reminder id for current subtask ids. Nothing was changed.',
      );
    });
  });

  describe('routing and validation', () => {
    it('returns an error for an unknown subtasks action', async () => {
      const result = await callSubtaskTool({
        action: 'unknown',
        reminderId: 'reminder-123',
      });

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'Unknown reminders_subtasks_write action: unknown',
      );
    });

    it('returns an error when no arguments are supplied', async () => {
      const result = await callSubtaskTool(undefined);

      expect(result.isError).toBe(true);
      expect(textOf(result)).toBe(
        'Unknown reminders_subtasks_write action: undefined',
      );
    });

    it('rejects an empty reminderId at the validation layer', async () => {
      const result = await callSubtaskTool({
        action: 'create',
        title: 'x',
        reminderId: '',
      });

      expect(result.isError).toBe(true);
      expect(mockRepo.findReminderById).not.toHaveBeenCalled();
    });
  });
});
