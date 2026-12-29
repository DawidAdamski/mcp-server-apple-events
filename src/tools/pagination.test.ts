import { type SortKey, selectPage, summarizePage } from './pagination.js';

interface Item extends SortKey {
  text?: string;
}
const item = (time: number | undefined, id: string, text?: string): Item => ({
  time,
  id,
  text,
});
const page = (items: Item[], limit?: number, cursor?: string) =>
  selectPage(items, {
    keyOf: ({ time, id }) => ({ time, id }),
    render: (r) => r,
    renderSmall: ({ id }) => ({ id }),
    limit,
    cursor,
  });
const ids = (result: { records: object[] }) =>
  result.records.map((r) => (r as Item).id);

it('sorts by time, then ID, and puts records without a time last', () => {
  const items = [
    item(undefined, 'b'),
    item(5, 'z'),
    item(undefined, 'a'),
    item(5, 'Z'),
    item(-1, 'm'),
  ];
  const result = page(items);
  expect(ids(result)).toEqual(['m', 'Z', 'z', 'a', 'b']);
  expect(result.page).toEqual({ total: 5, returned: 5 });
});

it('handles no records', () => {
  expect(page([])).toEqual({ records: [], page: { total: 0, returned: 0 } });
});

it('stops at the limit and names the next page', () => {
  const items = [item(1, 'a'), item(2, 'b:c\nd'), item(undefined, 'e')];
  const first = page(items, 2);
  expect(first.page).toEqual({
    total: 3,
    returned: 2,
    nextCursor: '2:b:c\nd',
  });
  expect(ids(page(items, 2, first.page.nextCursor))).toEqual(['e']);
  expect(page(items, 3).page.nextCursor).toBeUndefined();
  expect(page(items, 1, 'none:d').records).toHaveLength(1);
  expect(page(items, 1, 'none:e').page).toEqual({ total: 3, returned: 0 });
});

it('defaults to 50 records', () => {
  const items = Array.from({ length: 60 }, (_, i) => item(i, `${i}`));
  expect(page(items).records).toHaveLength(50);
});

it('stays within 20,000 bytes, and fills them exactly', () => {
  // Two records of this size, two commas or brackets and "[" give 20,000.
  const overhead = JSON.stringify(item(1, 'a', '')).length;
  const exact = 'x'.repeat((20_000 - 3 - 1) / 2 - overhead);
  const items = [item(1, 'a', exact), item(2, 'b', exact), item(3, 'c')];
  const full = page(items);
  expect(ids(full)).toEqual(['a', 'b']);
  expect(Buffer.byteLength(JSON.stringify(full.records))).toBeLessThanOrEqual(
    20_000,
  );
  items[1] = item(2, 'b', `${exact}xx`);
  expect(ids(page(items))).toEqual(['a']);
});

it('counts bytes, not characters', () => {
  const items = ['a', 'b', 'c'].map((id, i) => item(i, id, 'ż'.repeat(4_500)));
  expect(ids(page(items))).toEqual(['a', 'b']);
});

it('returns the small form of a record that fills a page alone', () => {
  const items = [item(1, 'a', 'x'.repeat(30_000)), item(2, 'b')];
  expect(page(items).records).toEqual([
    { id: 'a', detailOmitted: true },
    items[1],
  ]);
  // Not first on its page: it moves to the next one.
  const later = page([item(0, 'first'), ...items]);
  expect(ids(later)).toEqual(['first']);
  expect(page(items, 1, later.page.nextCursor).records).toEqual([
    { id: 'a', detailOmitted: true },
  ]);
});

it('cuts long values when the small form is still too large', () => {
  const huge = {
    id: 'a',
    title: 'x'.repeat(50_000),
    tags: Array(9_000).fill('t'),
  };
  const { records, page: info } = selectPage([huge], {
    keyOf: ({ id }) => ({ time: 1, id }),
    render: (record) => record,
    renderSmall: (record) => record,
  });
  expect(records).toEqual([
    {
      id: 'a',
      title: `${'x'.repeat(200)}… (cut)`,
      tags: Array(20).fill('t'),
      detailOmitted: true,
    },
  ]);
  expect(info.returned).toBe(1);
});

it.each([
  ['nothing', () => undefined],
  [
    'the records of the page being removed',
    (items: Item[], seen: string[]) => {
      const rest = items.filter(({ id }) => !seen.includes(id));
      items.splice(0, items.length, ...rest);
    },
  ],
])('visits 300 records once, despite %s between pages', (_what, change) => {
  const items = Array.from({ length: 300 }, (_, i) =>
    item(i % 3 ? i % 40 : undefined, `id-${i}`),
  );
  const all = items.map(({ id }) => id).sort();
  const seen: string[] = [];
  let cursor: string | undefined;
  do {
    const result = page(items, 50, cursor);
    seen.push(...ids(result));
    cursor = result.page.nextCursor;
    change(items, seen);
  } while (cursor);
  expect(seen.sort()).toEqual(all);
});

it.each([
  [{ total: 0, returned: 0 }, 'Read: no match.'],
  [
    { total: 312, returned: 12 },
    'Read: 12 on this page, 312 match. This is the last page.',
  ],
  [
    { total: 312, returned: 50, nextCursor: '1:a' },
    'Read: 50 on this page, 312 match. To continue, repeat the call with cursor set to page.nextCursor.',
  ],
])('summarizes %j', (value, text) => {
  expect(summarizePage('Read', value)).toBe(text);
});
