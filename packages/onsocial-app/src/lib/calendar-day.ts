/** Local `YYYY-MM-DD` day helpers shared by the hug calendars. */

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateString(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local calendar day as YYYY-MM-DD. */
export function todayDateString(): string {
  return toDateString(new Date());
}

export function parseDateString(date: string): Date {
  return new Date(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10))
  );
}

export function addDays(date: string, days: number): string {
  const next = parseDateString(date);
  next.setDate(next.getDate() + days);
  return toDateString(next);
}

/** Same day next month, clamped to that month's last day. */
export function addMonths(date: string, months: number): string {
  const base = parseDateString(date);
  const day = base.getDate();
  const target = new Date(base.getFullYear(), base.getMonth() + months, 1);
  const daysInTarget = new Date(
    target.getFullYear(),
    target.getMonth() + 1,
    0
  ).getDate();
  target.setDate(Math.min(day, daysInTarget));
  return toDateString(target);
}

export function monthLabel(year: number, month: number): string {
  return new Date(year, month, 1).toLocaleString(undefined, {
    month: 'long',
    year: 'numeric',
  });
}

/** First day of week for the user's locale: 0 = Sunday … 6 = Saturday. */
export function localeWeekStart(): number {
  try {
    const locale = new Intl.Locale(navigator.language) as Intl.Locale & {
      weekInfo?: { firstDay?: number };
      getWeekInfo?: () => { firstDay?: number };
    };
    const info = locale.weekInfo ?? locale.getWeekInfo?.();
    // Intl weekInfo uses 1 = Monday … 7 = Sunday.
    if (info?.firstDay) return info.firstDay % 7;
  } catch {
    // Older engines without Intl.Locale weekInfo — fall through.
  }
  return 0;
}

export function weekdayLabels(weekStart: number): string[] {
  const format = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
  // Aug 1 2021 was a Sunday — offset from it to render each weekday name.
  return Array.from({ length: 7 }, (_, i) =>
    format.format(new Date(2021, 7, 1 + ((weekStart + i) % 7)))
  );
}

export interface CalCell {
  date: string;
  day: number;
  /** False for leading/trailing days from the adjacent month (muted). */
  inMonth: boolean;
}

export function buildMonthWeeks(
  year: number,
  month: number,
  weekStart: number
): CalCell[][] {
  const firstWeekday = (new Date(year, month, 1).getDay() - weekStart + 7) % 7;
  // Anchor on the first visible cell (may be in the previous month).
  const start = new Date(year, month, 1 - firstWeekday);
  const weeks: CalCell[][] = [];
  // Always 6 weeks so height stays stable across months.
  for (let week = 0; week < 6; week += 1) {
    const row: CalCell[] = [];
    for (let col = 0; col < 7; col += 1) {
      const cell = new Date(
        start.getFullYear(),
        start.getMonth(),
        start.getDate() + week * 7 + col
      );
      row.push({
        date: toDateString(cell),
        day: cell.getDate(),
        inMonth: cell.getMonth() === month,
      });
    }
    weeks.push(row);
  }
  return weeks;
}

/** Full date for a day cell, so a screen reader says more than "22". */
export function calendarDayLabel(ymd: string): string {
  return parseDateString(ymd).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/** A month arrow is off when every day it leads to is out of range. */
export function calendarMonthNav({
  viewYear,
  viewMonth,
  minDay,
  maxDay,
}: {
  viewYear: number;
  viewMonth: number;
  /** Inclusive earliest day, `YYYY-MM-DD`. */
  minDay?: string;
  /** Inclusive latest day, `YYYY-MM-DD`. */
  maxDay?: string;
}): { prevDisabled: boolean; nextDisabled: boolean } {
  const lastOfPrev = toDateString(new Date(viewYear, viewMonth, 0));
  const firstOfNext = toDateString(new Date(viewYear, viewMonth + 1, 1));
  return {
    prevDisabled: Boolean(minDay && lastOfPrev < minDay),
    nextDisabled: Boolean(maxDay && firstOfNext > maxDay),
  };
}
