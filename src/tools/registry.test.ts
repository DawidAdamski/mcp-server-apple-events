import { REGISTRY, TOOLS } from './registry.js';

// Tools with actions list them; [read-only, destructive, idempotent, open-world]
const EXPECTED = [
  ['reminders_read', 'read', [true, false, true, false]],
  ['reminders_lists_read', 'read', [true, false, true, false]],
  ['reminders_write', 'write', [false, true, false, false]],
  ['reminders_lists_write', 'write', [false, true, false, false]],
  ['reminders_subtasks_write', 'write', [false, true, false, false]],
  ['reminders_delete', 'delete', [false, true, true, false]],
  ['reminders_lists_delete', 'delete', [false, true, false, false]],
  ['calendar_read', 'read', [true, false, true, false]],
  ['calendar_calendars_read', 'read', [true, false, true, false]],
  ['calendar_write', 'write', [false, true, false, true]],
  ['calendar_delete', 'delete', [false, true, false, true]],
  ['calendar_invite', 'invite', [false, true, false, true]],
] as const;

const PROPERTIES: Record<string, string> = {
  reminders_read:
    'id list showCompleted search dueWithin startDate endDate priority isRecurring hasLocationTrigger tags limit cursor detail',
  reminders_lists_read: '',
  reminders_write:
    'action id title startDate dueDate notes url isCompleted priority list tags addTags removeTags subtasks recurrence clearRecurrence alarms addAlarms locationTrigger clearLocationTrigger',
  reminders_lists_write: 'action name newName',
  reminders_subtasks_write:
    'action reminderId subtaskId title isCompleted order',
  reminders_delete: 'id',
  reminders_lists_delete: 'name',
  calendar_read:
    'id startDate endDate calendar search availability limit cursor detail',
  calendar_calendars_read: 'startDate endDate',
  calendar_write:
    'action id title startDate endDate notes location timeZone url alarms addAlarms availability calendar',
  calendar_delete: 'id span occurrenceDate',
  calendar_invite: 'id attendees',
};

const REQUIRED: Record<string, string[]> = {
  reminders_write: ['action'],
  reminders_lists_write: ['action', 'name'],
  reminders_subtasks_write: ['action', 'reminderId'],
  reminders_delete: ['id'],
  reminders_lists_delete: ['name'],
  calendar_write: ['action'],
  calendar_delete: ['id'],
  calendar_invite: ['id', 'attendees'],
};

describe('tool registry', () => {
  it('has the documented tools, effects and annotations', () => {
    const actual = [...REGISTRY].map(([name, { effect, definition }]) => {
      const hints = definition.annotations;
      return [
        name,
        effect,
        [
          hints?.readOnlyHint,
          hints?.destructiveHint,
          hints?.idempotentHint,
          hints?.openWorldHint,
        ],
      ];
    });
    expect(actual).toEqual(EXPECTED);
  });

  it.each(TOOLS)('$name publishes the documented inputs', (tool) => {
    expect(REGISTRY.get(tool.name)?.definition).toBe(tool);
    expect(Object.keys(tool.inputSchema.properties ?? {}).join(' ')).toBe(
      PROPERTIES[tool.name],
    );
    expect(tool.inputSchema.required).toEqual(REQUIRED[tool.name]);
  });

  it('publishes exactly the actions that it can run', () => {
    for (const entry of REGISTRY.values()) {
      const action = entry.definition.inputSchema.properties?.action as
        | { enum: string[] }
        | undefined;
      expect(action?.enum).toEqual(
        'actions' in entry ? Object.keys(entry.actions) : undefined,
      );
    }
  });
});
