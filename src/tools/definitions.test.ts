/**
 * Tests for the published tool definitions. registry.test.ts pins the fields.
 */

import type { z } from 'zod/v3';
import { objectSchemaOf } from '../validation/unknownFields.js';
import { REGISTRY, TOOLS } from './registry.js';

interface PublishedObject {
  properties?: Record<string, object>;
  additionalProperties?: boolean;
}
const fieldsOf = (schema?: z.ZodTypeAny) =>
  Object.keys(objectSchemaOf(schema)?.shape ?? {}).sort();

describe('Tools Definitions', () => {
  describe('parity with validation', () => {
    it.each([
      ...REGISTRY,
    ])('%s publishes the fields that it accepts', (_name, entry) => {
      const { inputSchema } = entry.definition;
      const accepted =
        'actions' in entry
          ? [
              'action',
              ...Object.values(entry.actions).flatMap((o) =>
                fieldsOf(o.schema),
              ),
            ]
          : fieldsOf(entry.operation.schema);
      expect(Object.keys(inputSchema.properties ?? {}).sort()).toEqual(
        [...new Set(accepted)].sort(),
      );
      expect(inputSchema.additionalProperties).toBe(false);
    });

    it.each([
      'recurrence',
      'locationTrigger',
    ])('%s publishes the fields that it accepts', (field) => {
      const entry = REGISTRY.get('reminders_write');
      if (!entry || !('actions' in entry)) throw new Error('no actions');
      const published = entry.definition.inputSchema.properties?.[
        field
      ] as PublishedObject;
      for (const { schema } of Object.values(entry.actions)) {
        expect(Object.keys(published.properties ?? {}).sort()).toEqual(
          fieldsOf(objectSchemaOf(schema)?.shape[field]),
        );
      }
      expect(published.additionalProperties).toBe(false);
    });
  });

  describe('texts', () => {
    interface Described {
      description?: string;
      properties?: Record<string, Described>;
      items?: Described;
    }
    const fieldTexts = (schema: Described): string[] => [
      ...Object.values(schema.properties ?? {}).flatMap((field) => [
        ...(field.description === undefined ? [] : [field.description]),
        ...fieldTexts(field),
      ]),
      ...(schema.items ? fieldTexts(schema.items) : []),
    ];

    it.each(
      TOOLS,
    )('$name is short and free of implementation detail', (tool) => {
      const fields = fieldTexts(tool.inputSchema as Described);
      expect(tool.description?.length).toBeLessThanOrEqual(500);
      for (const text of fields) expect(text.length).toBeLessThanOrEqual(200);
      for (const text of [tool.description ?? '', ...fields]) {
        expect(text).not.toMatch(
          /\b(CLI|TS|EventKit|fetch|stdout|Shortcut)\b|--/,
        );
      }
    });

    it('names only registered tools', () => {
      const names = new Set(TOOLS.map((tool) => tool.name));
      const mentioned = JSON.stringify(TOOLS).match(
        /\b(?:reminders|calendar)_[a-z_]+\b/g,
      );
      expect(mentioned?.filter((name) => !names.has(name))).toEqual([]);
    });

    it('takes no more room than the five tools of 1.x', () => {
      const published = TOOLS.map(({ outputSchema: _, ...tool }) => tool);
      expect(JSON.stringify(published).length).toBeLessThanOrEqual(15_810);
    });
  });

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

    it('publishes case-insensitive recurrence frequency validation', () => {
      const properties = TOOLS.find((tool) => tool.name === 'reminders_write')
        ?.inputSchema.properties;
      const recurrence = properties?.recurrence as {
        properties: { frequency: { pattern: string } };
      };
      const frequency = recurrence.properties.frequency;
      expect(new RegExp(frequency.pattern).test('WeEkLy')).toBe(true);
      expect(new RegExp(frequency.pattern).test('hourly')).toBe(false);
    });

    it('should enforce tool name pattern compliance', () => {
      const pattern = /^[a-zA-Z0-9_-]+$/;
      const invalidTool = TOOLS.find((tool) => !pattern.test(tool.name));
      expect(invalidTool).toBeUndefined();
    });
  });
});
