/**
 * handlers/reminderHandlers.ts
 * Handlers for reminder task operations
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ToolArguments } from '../../types/index.js';
import { handleAsyncOperation } from '../../utils/errorHandling.js';
import { toPriorityNumber } from '../../utils/priority.js';
import { getRepositories } from '../../utils/repositoryFactory.js';
import {
  combineSubtasksAndNotes,
  createSubtasksFromTitles,
  parseSubtasks,
  stripSubtasks,
} from '../../utils/subtaskUtils.js';
import {
  addTagsToNotes,
  combineTagsAndNotes,
  extractTags,
  removeTagsFromNotes,
  stripTags,
} from '../../utils/tagUtils.js';
import {
  CreateReminderSchema,
  DeleteReminderSchema,
  ReadRemindersSchema,
  UpdateReminderSchema,
} from '../../validation/schemas.js';
import { selectPage } from '../pagination.js';
import { conciseReminder, fullReminder, reminderKey } from '../records.js';
import {
  createStructuredToolResult,
  extractAndValidateArgs,
} from './shared.js';

/**
 * Rebuilds notes for update operation, handling tags and subtasks
 * @param currentNotes - Existing notes from the reminder
 * @param newNote - New note content (if provided)
 * @param tags - Complete tag replacement (if provided)
 * @param addTags - Tags to add
 * @param removeTags - Tags to remove
 * @returns Rebuilt notes with tags and subtasks preserved
 */
function rebuildNotesForUpdate(
  currentNotes: string | undefined,
  newNote: string | undefined,
  tags: string[] | undefined,
  addTags: string[] | undefined,
  removeTags: string[] | undefined,
): string {
  const existingNotes = currentNotes ?? '';
  const existingSubtasks = parseSubtasks(existingNotes);
  const notesWithoutSubtasks = stripSubtasks(existingNotes);

  let notesWithTags = notesWithoutSubtasks;

  // Add tags
  if (addTags && addTags.length > 0) {
    notesWithTags = addTagsToNotes(addTags, notesWithTags);
  }

  // Remove tags
  if (removeTags && removeTags.length > 0) {
    notesWithTags = removeTagsFromNotes(removeTags, notesWithTags);
  }

  // Replace all tags
  if (tags) {
    const baseNote =
      newNote !== undefined
        ? stripSubtasks(stripTags(newNote))
        : stripTags(notesWithoutSubtasks);
    notesWithTags = combineTagsAndNotes(tags, baseNote);
  } else if (newNote !== undefined) {
    // Update note content while preserving existing tags
    const cleanNewNote = stripSubtasks(stripTags(newNote));
    const tagsFromExisting = extractTags(notesWithTags);
    notesWithTags = combineTagsAndNotes(tagsFromExisting, cleanNewNote);
  }

  // Recombine with subtasks
  return combineSubtasksAndNotes(existingSubtasks, notesWithTags);
}

export const handleCreateReminder = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, CreateReminderSchema);

    // Combine tags with notes if tags are provided
    let notesWithMetadata = validatedArgs.tags
      ? combineTagsAndNotes(validatedArgs.tags, validatedArgs.notes)
      : validatedArgs.notes;

    // Also after tags alone: removing one from the text can form a marker.
    if (validatedArgs.tags || validatedArgs.subtasks?.length) {
      const subtasks = createSubtasksFromTitles(validatedArgs.subtasks ?? []);
      notesWithMetadata = combineSubtasksAndNotes(subtasks, notesWithMetadata);
    }

    const reminder = await getRepositories().reminder.createReminder({
      title: validatedArgs.title,
      notes: notesWithMetadata,
      url: validatedArgs.url,
      list: validatedArgs.list,
      dueDate: validatedArgs.dueDate,
      priority:
        validatedArgs.priority && toPriorityNumber(validatedArgs.priority),
      ...(validatedArgs.recurrence !== undefined && {
        recurrence: validatedArgs.recurrence,
      }),
      alarms: validatedArgs.alarms,
      locationTrigger: validatedArgs.locationTrigger,
    });
    return createStructuredToolResult('Created reminder.', [
      fullReminder(reminder),
    ]);
  }, 'create reminder');
};

export const handleUpdateReminder = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const reminderRepository = getRepositories().reminder;
    const validatedArgs = extractAndValidateArgs(args, UpdateReminderSchema);

    // Empty `addTags`/`removeTags` arrays are no-ops; only fetch the current
    // reminder when there's a real change to apply.
    const shouldRebuildNotes =
      validatedArgs.notes !== undefined ||
      validatedArgs.tags !== undefined ||
      (validatedArgs.addTags?.length ?? 0) > 0 ||
      (validatedArgs.removeTags?.length ?? 0) > 0;

    let notesToSend = validatedArgs.notes;
    if (shouldRebuildNotes) {
      const currentReminder = await reminderRepository.findReminderById(
        validatedArgs.id,
      );
      notesToSend = rebuildNotesForUpdate(
        currentReminder.notes,
        validatedArgs.notes,
        validatedArgs.tags,
        validatedArgs.addTags,
        validatedArgs.removeTags,
      );
    }

    const reminder = await reminderRepository.updateReminder({
      id: validatedArgs.id,
      newTitle: validatedArgs.title,
      list: validatedArgs.list,
      notes: notesToSend,
      url: validatedArgs.url,
      isCompleted: validatedArgs.isCompleted,
      startDate: validatedArgs.startDate,
      dueDate: validatedArgs.dueDate,
      priority:
        validatedArgs.priority && toPriorityNumber(validatedArgs.priority),
      ...(validatedArgs.recurrence !== undefined && {
        recurrence: validatedArgs.recurrence,
      }),
      ...(validatedArgs.clearRecurrence !== undefined && {
        clearRecurrence: validatedArgs.clearRecurrence,
      }),
      alarms: validatedArgs.alarms,
      addAlarms: validatedArgs.addAlarms,
      locationTrigger: validatedArgs.locationTrigger,
      clearLocationTrigger: validatedArgs.clearLocationTrigger,
    });
    return createStructuredToolResult('Updated reminder.', [
      fullReminder(reminder),
    ]);
  }, 'update reminder');
};

export const handleDeleteReminder = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, DeleteReminderSchema);
    await getRepositories().reminder.deleteReminder(validatedArgs.id);
    return createStructuredToolResult('Deleted reminder.', [
      { id: validatedArgs.id },
    ]);
  }, 'delete reminder');
};

export const handleReadReminders = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, ReadRemindersSchema);

    if (validatedArgs.id) {
      const reminder = await getRepositories().reminder.findReminderById(
        validatedArgs.id,
      );
      return createStructuredToolResult('Read reminders.', [
        fullReminder(reminder),
      ]);
    }
    const reminders = await getRepositories().reminder.findReminders({
      list: validatedArgs.list,
      showCompleted: validatedArgs.showCompleted ?? false,
      search: validatedArgs.search,
      dueWithin: validatedArgs.dueWithin,
      priority: validatedArgs.priority,
      recurring: validatedArgs.isRecurring,
      locationBased: validatedArgs.hasLocationTrigger,
      tags: validatedArgs.tags,
      startDate: validatedArgs.startDate,
      endDate: validatedArgs.endDate,
    });

    const { records, page } = selectPage(reminders, {
      keyOf: reminderKey,
      render: validatedArgs.detail === 'full' ? fullReminder : conciseReminder,
      renderSmall: conciseReminder,
      limit: validatedArgs.limit,
      cursor: validatedArgs.cursor,
    });
    return createStructuredToolResult('Read reminders', records, page);
  }, 'read reminders');
};
