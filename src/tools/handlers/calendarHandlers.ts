/**
 * handlers/calendarHandlers.ts
 * Handlers for calendar event operations
 */

import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { ToolArguments } from '../../types/index.js';
import { handleAsyncOperation } from '../../utils/errorHandling.js';
import { getRepositories } from '../../utils/repositoryFactory.js';
import {
  CreateCalendarEventSchema,
  DeleteCalendarEventSchema,
  InviteCalendarAttendeesSchema,
  ReadCalendarEventsSchema,
  ReadCalendarsSchema,
  UpdateCalendarEventSchema,
} from '../../validation/schemas.js';
import { selectPage } from '../pagination.js';
import { conciseEvent, eventKey, fullEvent } from '../records.js';
import {
  createStructuredToolResult,
  extractAndValidateArgs,
} from './shared.js';

export const handleCreateCalendarEvent = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(
      args,
      CreateCalendarEventSchema,
    );
    const event = await getRepositories().calendar.createEvent({
      title: validatedArgs.title,
      startDate: validatedArgs.startDate,
      endDate: validatedArgs.endDate,
      calendar: validatedArgs.calendar,
      notes: validatedArgs.notes,
      location: validatedArgs.location,
      timeZone: validatedArgs.timeZone,
      url: validatedArgs.url,
      alarms: validatedArgs.alarms,
      availability: validatedArgs.availability,
    });
    return createStructuredToolResult('Created calendar event.', [
      fullEvent(event),
    ]);
  }, 'create calendar event');
};

export const handleUpdateCalendarEvent = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(
      args,
      UpdateCalendarEventSchema,
    );
    const event = await getRepositories().calendar.updateEvent({
      id: validatedArgs.id,
      title: validatedArgs.title,
      startDate: validatedArgs.startDate,
      endDate: validatedArgs.endDate,
      notes: validatedArgs.notes,
      location: validatedArgs.location,
      timeZone: validatedArgs.timeZone,
      url: validatedArgs.url ?? undefined,
      clearURL: validatedArgs.url === null,
      alarms: validatedArgs.alarms,
      addAlarms: validatedArgs.addAlarms,
      availability: validatedArgs.availability,
    });
    return createStructuredToolResult('Updated calendar event.', [
      fullEvent(event),
    ]);
  }, 'update calendar event');
};

export const handleInviteCalendarAttendees = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const { id, attendees } = extractAndValidateArgs(
      args,
      InviteCalendarAttendeesSchema,
    );
    const { event } = await getRepositories().calendar.addAttendees(
      id,
      attendees,
    );
    return createStructuredToolResult('Invited calendar attendees.', [
      { id, title: event.title, invited: attendees },
    ]);
  }, 'invite calendar attendees');
};

export const handleDeleteCalendarEvent = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(
      args,
      DeleteCalendarEventSchema,
    );
    // A this-event delete resolves to the series master, so without an
    // explicit occurrence it can only ever except the series start — and
    // silently no-ops on any later one. Naming the occurrence routes the write
    // over CalDAV, which can address it.
    if (validatedArgs.occurrenceDate) {
      await getRepositories().calendar.exceptOccurrence(
        validatedArgs.id,
        validatedArgs.occurrenceDate,
      );
      return createStructuredToolResult('Excepted calendar occurrence.', [
        { id: validatedArgs.id, occurrenceDate: validatedArgs.occurrenceDate },
      ]);
    }

    await getRepositories().calendar.deleteEvent(
      validatedArgs.id,
      validatedArgs.span,
    );
    return createStructuredToolResult('Deleted calendar event.', [
      { id: validatedArgs.id },
    ]);
  }, 'delete calendar event');
};

export const handleReadCalendarEvents = async (
  args: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(
      args,
      ReadCalendarEventsSchema,
    );

    if (validatedArgs.id) {
      const event = await getRepositories().calendar.findEventById(
        validatedArgs.id,
      );
      return createStructuredToolResult('Read calendar events.', [
        fullEvent(event),
      ]);
    }

    const events = await getRepositories().calendar.findEvents({
      startDate: validatedArgs.startDate,
      endDate: validatedArgs.endDate,
      calendarName: validatedArgs.calendar,
      search: validatedArgs.search,
      availability: validatedArgs.availability,
    });

    const { records, page } = selectPage(events, {
      keyOf: eventKey,
      render: validatedArgs.detail === 'full' ? fullEvent : conciseEvent,
      renderSmall: conciseEvent,
      limit: validatedArgs.limit,
      cursor: validatedArgs.cursor,
    });
    return createStructuredToolResult('Read calendar events', records, page);
  }, 'read calendar events');
};

export const handleReadCalendars = async (
  args?: ToolArguments,
): Promise<CallToolResult> => {
  return handleAsyncOperation(async () => {
    const validatedArgs = extractAndValidateArgs(args, ReadCalendarsSchema);
    const calendars = await getRepositories().calendar.findCalendars({
      startDate: validatedArgs.startDate,
      endDate: validatedArgs.endDate,
    });
    return createStructuredToolResult('Read calendars.', calendars);
  }, 'read calendars');
};
