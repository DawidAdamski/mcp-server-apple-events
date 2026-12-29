/**
 * handlers/subtaskHandlers.ts
 * Handlers for subtask operations within reminders
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { Subtask, ToolArguments } from '../../types/index.js';
import { handleAsyncOperation } from '../../utils/errorHandling.js';
import { getRepositories } from '../../utils/repositoryFactory.js';
import {
  addSubtask,
  parseSubtasks,
  removeSubtask,
  reorderSubtasks,
  updateSubtask,
} from '../../utils/subtaskUtils.js';
import {
  CreateSubtaskSchema,
  DeleteSubtaskSchema,
  ReorderSubtasksSchema,
  UpdateSubtaskSchema,
} from '../../validation/schemas.js';
import {
  createStructuredToolResult,
  extractAndValidateArgs,
} from './shared.js';

/** Named like the inputs, so the result can be sent back. */
const toRecord = (reminderId: string, { id, title, isCompleted }: Subtask) => ({
  reminderId,
  subtaskId: id,
  title,
  isCompleted,
});

export const handleCreateSubtask = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, CreateSubtaskSchema);

    const reminder = await getRepositories().reminder.findReminderById(
      validatedArgs.reminderId,
    );

    const { notes: updatedNotes, subtask } = addSubtask(
      validatedArgs.title,
      reminder.notes,
    );

    await getRepositories().reminder.updateReminder({
      id: validatedArgs.reminderId,
      notes: updatedNotes,
    });

    return createStructuredToolResult('Created subtask.', [
      toRecord(validatedArgs.reminderId, subtask),
    ]);
  }, 'create subtask');
};

export const handleUpdateSubtask = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, UpdateSubtaskSchema);

    const reminder = await getRepositories().reminder.findReminderById(
      validatedArgs.reminderId,
    );

    const updatedNotes = updateSubtask(
      validatedArgs.subtaskId,
      {
        title: validatedArgs.title,
        isCompleted: validatedArgs.isCompleted,
      },
      reminder.notes,
    );

    await getRepositories().reminder.updateReminder({
      id: validatedArgs.reminderId,
      notes: updatedNotes,
    });

    return createStructuredToolResult(
      'Updated subtask.',
      parseSubtasks(updatedNotes)
        .filter((subtask) => subtask.id === validatedArgs.subtaskId)
        .map((subtask) => toRecord(validatedArgs.reminderId, subtask)),
    );
  }, 'update subtask');
};

export const handleDeleteSubtask = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, DeleteSubtaskSchema);

    const reminder = await getRepositories().reminder.findReminderById(
      validatedArgs.reminderId,
    );

    const updatedNotes = removeSubtask(validatedArgs.subtaskId, reminder.notes);

    await getRepositories().reminder.updateReminder({
      id: validatedArgs.reminderId,
      notes: updatedNotes,
    });

    return createStructuredToolResult('Deleted subtask.', [
      {
        reminderId: validatedArgs.reminderId,
        subtaskId: validatedArgs.subtaskId,
      },
    ]);
  }, 'delete subtask');
};

export const handleReorderSubtasks = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, ReorderSubtasksSchema);

    const reminder = await getRepositories().reminder.findReminderById(
      validatedArgs.reminderId,
    );

    const updatedNotes = reorderSubtasks(validatedArgs.order, reminder.notes);

    await getRepositories().reminder.updateReminder({
      id: validatedArgs.reminderId,
      notes: updatedNotes,
    });

    return createStructuredToolResult('Reordered subtasks.', [
      {
        reminderId: validatedArgs.reminderId,
        order: validatedArgs.order,
      },
    ]);
  }, 'reorder subtasks');
};
