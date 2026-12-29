/**
 * handlers/index.ts
 * Unified exports for all tool handlers
 */

export {
  handleCreateCalendarEvent,
  handleDeleteCalendarEvent,
  handleInviteCalendarAttendees,
  handleReadCalendarEvents,
  handleReadCalendars,
  handleUpdateCalendarEvent,
} from './calendarHandlers.js';

export {
  handleCreateReminderList,
  handleDeleteReminderList,
  handleReadReminderLists,
  handleUpdateReminderList,
} from './listHandlers.js';
export {
  handleCreateReminder,
  handleDeleteReminder,
  handleReadReminders,
  handleUpdateReminder,
} from './reminderHandlers.js';

export {
  handleCreateSubtask,
  handleDeleteSubtask,
  handleReorderSubtasks,
  handleUpdateSubtask,
} from './subtaskHandlers.js';
