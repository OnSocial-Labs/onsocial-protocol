// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@onsocial/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@onsocial/ui')>()),
  OsHugSheet: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useScrollLock: () => {},
}));

const { AppDateSheet } = await import('@/components/ui/app-date-sheet');
const { calendarDayLabel } = await import('@/lib/calendar-day');

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

describe('AppDateSheet', () => {
  afterEach(cleanup);

  it('names each day, marks today, and stops Previous at the minimum', () => {
    const now = new Date();
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    render(
      <AppDateSheet
        open
        value=""
        label="Closes"
        onClose={() => {}}
        onChange={() => {}}
      />
    );
    const todayCell = screen.getByRole('gridcell', {
      name: calendarDayLabel(today),
    });
    expect(todayCell.getAttribute('aria-current')).toBe('date');
    expect(
      (
        screen.getByRole('button', {
          name: 'Previous month',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Next month' }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
  });
});
