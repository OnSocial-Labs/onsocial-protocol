import { describe, expect, it } from 'vitest';
import { calendarDayLabel, calendarMonthNav } from '@/lib/calendar-day';

describe('calendarMonthNav', () => {
  it('stops Previous at the earliest day and Next past the latest', () => {
    expect(
      calendarMonthNav({ viewYear: 2026, viewMonth: 11, minDay: '2026-12-22' })
    ).toEqual({ prevDisabled: true, nextDisabled: false });
    expect(
      calendarMonthNav({ viewYear: 2027, viewMonth: 0, minDay: '2026-12-22' })
    ).toEqual({ prevDisabled: false, nextDisabled: false });
    expect(
      calendarMonthNav({
        viewYear: 2027,
        viewMonth: 1,
        minDay: '2027-02-03',
        maxDay: '2027-02-28',
      })
    ).toEqual({ prevDisabled: true, nextDisabled: true });
    expect(calendarMonthNav({ viewYear: 2027, viewMonth: 1 })).toEqual({
      prevDisabled: false,
      nextDisabled: false,
    });
  });
});

describe('calendarDayLabel', () => {
  it('reads out the full date', () => {
    expect(calendarDayLabel('2026-12-22')).toBe(
      new Date(2026, 11, 22).toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    );
  });
});
