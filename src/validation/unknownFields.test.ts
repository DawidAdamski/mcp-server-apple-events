import { z } from 'zod/v3';
import { describeUnknownField, objectSchemaOf } from './unknownFields.js';

const object = z.strictObject({ a: z.string() });

it.each([
  ['refined', object.superRefine(() => undefined)],
  ['optional', object.optional()],
  ['nullable', object.nullable()],
  ['default', object.default({ a: 'x' })],
  ['nested', object.optional().nullable().default(null)],
])('finds the object in a %s schema', (_name, schema) => {
  expect(objectSchemaOf(schema)).toBe(object);
});

it('returns nothing for a schema without fields', () => {
  expect(objectSchemaOf(z.string())).toBeUndefined();
  expect(objectSchemaOf(undefined)).toBeUndefined();
});

it('follows the path to a nested object', () => {
  const root = z.strictObject({
    outer: z.strictObject({ inner: object.optional() }).optional(),
  });
  expect(describeUnknownField('b', ['outer', 'inner'], root, {})).toBe(
    'outer.inner: Unknown field "b". Allowed fields: a.',
  );
});
