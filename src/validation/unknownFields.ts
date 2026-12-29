/**
 * validation/unknownFields.ts
 * Explains an unknown field: where it belongs, or which fields are allowed.
 */

import { z } from 'zod/v3';

const SECTION_HINT =
  'EventKit does not expose Reminders sections. Use lists or tags instead.';
const HINTS = new Map([
  ['attendees', 'Use calendar_invite.'],
  ['section', SECTION_HINT],
  ['filterSection', SECTION_HINT],
  ['targetSection', SECTION_HINT],
]);

/** The object inside optional, nullable, default and refined schemas. */
export function objectSchemaOf(
  schema: z.ZodTypeAny | undefined,
): z.AnyZodObject | undefined {
  if (schema instanceof z.ZodObject) return schema;
  if (schema instanceof z.ZodEffects) return objectSchemaOf(schema.innerType());
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable) {
    return objectSchemaOf(schema.unwrap());
  }
  if (schema instanceof z.ZodDefault) {
    return objectSchemaOf(schema.removeDefault());
  }
  return undefined;
}

const fieldsOf = (schema: z.ZodTypeAny | undefined): string[] =>
  Object.keys(objectSchemaOf(schema)?.shape ?? {});

function schemaAtPath(
  root: z.ZodTypeAny,
  path: readonly (string | number)[],
): z.ZodTypeAny | undefined {
  return path.reduce<z.ZodTypeAny | undefined>(
    (schema, segment) => objectSchemaOf(schema)?.shape[segment],
    root,
  );
}

function allowedFields(schema: z.ZodTypeAny | undefined): string {
  const fields = fieldsOf(schema);
  return fields.length > 0
    ? `Allowed fields: ${fields.join(', ')}.`
    : 'This tool takes no fields.';
}

/**
 * @param path Where the field is; empty at the top level.
 * @param otherActions Schemas of the tool's other actions, by action name.
 */
export function describeUnknownField(
  field: string,
  path: readonly (string | number)[],
  root: z.ZodTypeAny,
  otherActions: Readonly<Record<string, z.ZodTypeAny>>,
): string {
  if (path.length > 0) {
    return `${path.join('.')}: Unknown field "${field}". ${allowedFields(schemaAtPath(root, path))}`;
  }
  const hint = HINTS.get(field);
  if (hint) return `Unknown field "${field}". ${hint}`;

  const actions = Object.entries(otherActions)
    .filter(([, schema]) => fieldsOf(schema).includes(field))
    .map(([name]) => `"${name}"`);
  if (actions.length === 0) {
    return `Unknown field "${field}". ${allowedFields(root)}`;
  }
  const text = `"${field}" is only available for action${actions.length > 1 ? 's' : ''} ${actions.join(', ')}.`;
  return field === 'subtasks'
    ? `${text} To change an existing checklist use reminders_subtasks_write.`
    : text;
}
