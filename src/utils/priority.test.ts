import {
  PRIORITY_NAMES,
  toPriorityName,
  toPriorityNumber,
} from './priority.js';

it('names every EventKit priority', () => {
  expect([0, 1, 2, 4, 5, 6, 7, 9, 10, -1].map(toPriorityName)).toEqual([
    'none',
    'high',
    'high',
    'high',
    'medium',
    'low',
    'low',
    'low',
    'none',
    'none',
  ]);
});

it.each(PRIORITY_NAMES)('converts %s both ways', (name) => {
  expect(toPriorityName(toPriorityNumber(name))).toBe(name);
});
