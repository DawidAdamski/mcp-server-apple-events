/**
 * tools/pagination.ts
 * Splits a read into pages. The cursor is the sort key of the last returned
 * record, so a page still follows on after that record is changed or deleted.
 */

import { CURSOR_PATTERN, RESPONSE } from '../utils/constants.js';

export interface SortKey {
  /** Milliseconds, or `undefined` for a record without a readable time. */
  time: number | undefined;
  id: string;
}

export interface Page {
  /** All records that match, not only the ones on this page. */
  total: number;
  returned: number;
  /** Absent on the last page. */
  nextCursor?: string;
}

const toCursor = ({ time, id }: SortKey): string => `${time ?? 'none'}:${id}`;

function parseCursor(cursor: string): SortKey | undefined {
  const match = CURSOR_PATTERN.exec(cursor);
  if (!match) return undefined;
  const [, time, id = ''] = match;
  return { time: time === 'none' ? undefined : Number(time), id };
}

/** By time, then by ID. Records without a time come last. */
function compareKeys(a: SortKey, b: SortKey): number {
  if (a.time !== b.time) {
    if (a.time === undefined) return 1;
    if (b.time === undefined) return -1;
    return a.time - b.time;
  }
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}

const MAX_CUT_TEXT = 200;
const MAX_CUT_ITEMS = 20;

/** Shortens every value except the id, which is needed to read the record. */
const cutValues = (record: object): object =>
  Object.fromEntries(
    Object.entries(record).map(([name, value]) => {
      if (name === 'id') return [name, value];
      if (Array.isArray(value)) {
        return [name, value.slice(0, MAX_CUT_ITEMS).map(cutText)];
      }
      return [name, cutText(value)];
    }),
  );

const cutText = (value: unknown): unknown =>
  typeof value === 'string' && value.length > MAX_CUT_TEXT
    ? `${value.slice(0, MAX_CUT_TEXT)}… (cut)`
    : value;

export function selectPage<T>(
  records: readonly T[],
  options: {
    keyOf: (record: T) => SortKey;
    render: (record: T) => object;
    /** Used for a record that fills more than a page by itself. */
    renderSmall: (record: T) => object;
    limit?: number | undefined;
    cursor?: string | undefined;
  },
): { records: object[]; page: Page } {
  const { keyOf, render, renderSmall, cursor } = options;
  const limit = options.limit ?? RESPONSE.DEFAULT_LIMIT;
  const after = cursor === undefined ? undefined : parseCursor(cursor);
  const rest = records
    .map((record) => ({ record, key: keyOf(record) }))
    .filter(({ key }) => !after || compareKeys(key, after) > 0)
    .sort((a, b) => compareKeys(a.key, b.key));

  const selected: object[] = [];
  let bytes = 1; // The opening bracket. Each record adds a comma or a bracket.
  for (const { record } of rest.slice(0, limit)) {
    let rendered = render(record);
    let size = Buffer.byteLength(JSON.stringify(rendered)) + 1;
    if (bytes + size > RESPONSE.MAX_PAGE_BYTES) {
      if (selected.length > 0) break;
      rendered = { ...renderSmall(record), detailOmitted: true };
      size = Buffer.byteLength(JSON.stringify(rendered)) + 1;
      // Other people can write a title or a tag of any length.
      if (bytes + size > RESPONSE.MAX_PAGE_BYTES) {
        rendered = cutValues(rendered);
        size = Buffer.byteLength(JSON.stringify(rendered)) + 1;
      }
    }
    selected.push(rendered);
    bytes += size;
  }

  const last = rest[selected.length - 1];
  return {
    records: selected,
    page: {
      total: records.length,
      returned: selected.length,
      ...(last &&
        selected.length < rest.length && { nextCursor: toCursor(last.key) }),
    },
  };
}

/** The same facts as `page`, in words. Holds no stored text. */
export function summarizePage(operation: string, page: Page): string {
  if (page.total === 0) return `${operation}: no match.`;
  const next = page.nextCursor
    ? 'To continue, repeat the call with cursor set to page.nextCursor.'
    : 'This is the last page.';
  return `${operation}: ${page.returned} on this page, ${page.total} match. ${next}`;
}
