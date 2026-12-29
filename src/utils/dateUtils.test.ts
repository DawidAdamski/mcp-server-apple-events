/**
 * dateUtils.test.ts
 * Tests for date calculation utilities
 */

import {
  formatDateOnly,
  getWeekStart,
  shiftDays,
  toDateOnly,
} from './dateUtils.js';

describe('getWeekStart', () => {
  // Wednesday, January 17, 2024 at noon
  const FIXED_DATE = new Date('2024-01-17T12:00:00Z');

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(FIXED_DATE);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('week start behavior', () => {
    it('returns a date at the beginning of the day (midnight)', () => {
      const result = getWeekStart();
      expect(result.getHours()).toBe(0);
      expect(result.getMinutes()).toBe(0);
      expect(result.getSeconds()).toBe(0);
    });

    it('returns a date in the past or today (never future)', () => {
      const result = getWeekStart();
      expect(result.getTime()).toBeLessThanOrEqual(FIXED_DATE.getTime());
    });

    it('returns a date within 7 days of the fixed date', () => {
      const result = getWeekStart();
      const daysDiff =
        (FIXED_DATE.getTime() - result.getTime()) / (1000 * 60 * 60 * 24);
      expect(daysDiff).toBeLessThan(7);
      expect(daysDiff).toBeGreaterThanOrEqual(0);
    });

    // Node 26 has only getWeekInfo(), and older versions may have only weekInfo.
    it.each([
      ['getWeekInfo(), Monday', { getWeekInfo: () => ({ firstDay: 1 }) }, 15],
      ['getWeekInfo(), Sunday', { getWeekInfo: () => ({ firstDay: 7 }) }, 14],
      ['weekInfo, Monday', { weekInfo: { firstDay: 1 } }, 15],
      ['neither, so Sunday', {}, 14],
    ])('reads the first day of the week from %s', (_name, locale, day) => {
      const spy = jest
        .spyOn(Intl, 'Locale')
        .mockImplementation(() => locale as Intl.Locale);
      try {
        expect(getWeekStart()).toEqual(new Date(2024, 0, day));
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('formatDateOnly', () => {
    it('formats a Date as a zero-padded yyyy-MM-dd string', () => {
      expect(formatDateOnly(new Date(2026, 7, 4))).toBe('2026-08-04');
      expect(formatDateOnly(new Date(2026, 0, 9))).toBe('2026-01-09');
    });

    it('pads years below 1000 to four digits', () => {
      const date = new Date(2026, 5, 2);
      date.setFullYear(5);

      expect(formatDateOnly(date)).toBe('0005-06-02');
    });

    it('rejects years that cannot be represented as yyyy', () => {
      const date = new Date(2026, 5, 2);
      date.setFullYear(-1);
      expect(() => formatDateOnly(date)).toThrow(RangeError);

      date.setFullYear(10000);
      expect(() => formatDateOnly(date)).toThrow(RangeError);
    });
  });

  describe('shiftDays', () => {
    it('returns a new Date shifted by days without mutating the input', () => {
      const date = new Date(2026, 7, 4);
      const shifted = shiftDays(date, 14);
      expect(shifted).toEqual(new Date(2026, 7, 18));
      expect(shifted).not.toBe(date);
      expect(date).toEqual(new Date(2026, 7, 4));
    });

    it('accepts a negative shift for past dates', () => {
      expect(shiftDays(new Date(2026, 7, 24), -14)).toEqual(
        new Date(2026, 7, 10),
      );
    });
  });

  describe('toDateOnly', () => {
    it('trims a time component down to yyyy-MM-dd', () => {
      expect(toDateOnly('2026-08-10 09:30:00')).toBe('2026-08-10');
      expect(toDateOnly('2026-08-10T09:30:00Z')).toBe('2026-08-10');
    });

    it('passes a bare yyyy-MM-dd through unchanged', () => {
      expect(toDateOnly('2026-08-10')).toBe('2026-08-10');
    });

    it('leaves non-matching input untouched (caller validation surfaces the error)', () => {
      expect(toDateOnly('not-a-date')).toBe('not-a-date');
    });
  });
});
