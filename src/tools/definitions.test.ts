/**
 * Tests for the published tool definitions. registry.test.ts pins the fields.
 */

import { TOOLS } from './registry.js';

describe('Tools Definitions', () => {
  describe('TOOLS export', () => {
    it('should have correct dueWithin options enum', () => {
      const remindersTool = TOOLS.find(
        (tool) => tool.name === 'reminders_read',
      );
      const dueWithinEnum = (
        remindersTool?.inputSchema.properties?.dueWithin as
          | { enum?: readonly string[] }
          | undefined
      )?.enum;
      expect(dueWithinEnum).toEqual([
        'today',
        'tomorrow',
        'this-week',
        'overdue',
        'no-date',
      ]);
    });

    it('advertises case-insensitive recurrence frequency validation', () => {
      const properties = TOOLS.find((tool) => tool.name === 'reminders_write')
        ?.inputSchema.properties;
      const recurrence = properties?.recurrence as {
        properties: { frequency: { pattern: string; description: string } };
      };
      const frequency = recurrence.properties.frequency;
      expect(new RegExp(frequency.pattern).test('WeEkLy')).toBe(true);
      expect(new RegExp(frequency.pattern).test('hourly')).toBe(false);
      expect(frequency.description).toMatch(/case-insensitive/i);
    });

    it('advertises writable reminder alarms and list moves', () => {
      const tool = TOOLS.find((t) => t.name === 'reminders_write');
      const properties = tool?.inputSchema.properties as Record<
        string,
        { description: string }
      >;
      expect(tool?.description).toMatch(/stays silent unless alarms is set/);
      expect(properties).toHaveProperty('alarms');
      expect(properties).toHaveProperty('addAlarms');
      expect(properties).toHaveProperty('clearAlarms');
      expect(properties.targetList?.description).toMatch(/returned id/i);
    });

    it('names only registered tools in descriptions', () => {
      const names = new Set(TOOLS.map((tool) => tool.name));
      const mentioned = JSON.stringify(TOOLS).match(
        /\b(?:reminders|calendar)_[a-z_]+\b/g,
      );
      expect(mentioned?.filter((name) => !names.has(name))).toEqual([]);
    });

    it('should enforce tool name pattern compliance', () => {
      const pattern = /^[a-zA-Z0-9_-]+$/;
      const invalidTool = TOOLS.find((tool) => !pattern.test(tool.name));
      expect(invalidTool).toBeUndefined();
    });

    it('should document default read date window behavior for calendar events', () => {
      const calendarEventsTool = TOOLS.find(
        (tool) => tool.name === 'calendar_read',
      );
      const startDateDescription = (
        calendarEventsTool?.inputSchema.properties?.startDate as
          | { description?: string }
          | undefined
      )?.description;
      const endDateDescription = (
        calendarEventsTool?.inputSchema.properties?.endDate as
          | { description?: string }
          | undefined
      )?.description;

      expect(startDateDescription).toContain('defaults to today');
      expect(startDateDescription).toContain('truncated to the date prefix');
      expect(endDateDescription).toContain('defaults to today + 14 days');
      expect(endDateDescription).toContain(
        'a midnight end is an exclusive boundary',
      );
    });
  });
});
