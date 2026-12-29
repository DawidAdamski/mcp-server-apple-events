/**
 * priority.ts
 * Converts between EventKit priority numbers and the words that tools use.
 */

export const PRIORITY_NAMES = ['none', 'high', 'medium', 'low'] as const;
export type PriorityName = (typeof PRIORITY_NAMES)[number];

const NUMBERS: Record<PriorityName, number> = {
  none: 0,
  high: 1,
  medium: 5,
  low: 9,
};

/** EventKit reads 1 to 4 as high and 6 to 9 as low. */
export function toPriorityName(priority: number): PriorityName {
  if (priority >= 1 && priority <= 4) return 'high';
  if (priority === 5) return 'medium';
  if (priority >= 6 && priority <= 9) return 'low';
  return 'none';
}

export const toPriorityNumber = (name: PriorityName): number => NUMBERS[name];
