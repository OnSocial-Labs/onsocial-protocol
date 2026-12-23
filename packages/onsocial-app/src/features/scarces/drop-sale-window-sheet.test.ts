import { describe, expect, it } from 'vitest';
import {
  saleWindowClearLabel,
  saleWindowClearSelected,
  saleWindowExceedsMax,
  saleWindowFirstOpenQuarter,
  saleWindowNextQuarterHour,
} from '@/features/scarces/drop-sale-window-sheet';

describe('saleWindowNextQuarterHour', () => {
  it('starts an empty picker on the next quarter hour after now', () => {
    expect(saleWindowNextQuarterHour(new Date(2026, 11, 22, 20, 16, 40))).toBe(
      '2026-12-22T20:30'
    );
    expect(saleWindowNextQuarterHour(new Date(2026, 11, 22, 20, 15, 0))).toBe(
      '2026-12-22T20:30'
    );
    expect(saleWindowNextQuarterHour(new Date(2026, 11, 22, 23, 50))).toBe(
      '2026-12-23T00:00'
    );
  });
});

describe('saleWindowFirstOpenQuarter', () => {
  it('lands on the next quarter hour after the blocked times', () => {
    expect(saleWindowFirstOpenQuarter((time) => time <= '14:07')).toBe('14:15');
    expect(saleWindowFirstOpenQuarter((time) => time <= '14:15')).toBe('14:30');
    expect(saleWindowFirstOpenQuarter(() => false)).toBe('00:00');
    expect(saleWindowFirstOpenQuarter(() => true)).toBeNull();
  });
});

describe('saleWindowClearSelected', () => {
  it('highlights Clear only while an empty window is still the choice', () => {
    expect(saleWindowClearSelected('', false)).toBe(true);
    expect(saleWindowClearSelected('   ', false)).toBe(true);
    expect(saleWindowClearSelected('', true)).toBe(false);
    expect(saleWindowClearSelected('2026-09-24T18:00', false)).toBe(false);
    expect(saleWindowClearSelected('2026-09-24T18:00', true)).toBe(false);
    expect(saleWindowClearSelected('', false, false)).toBe(false);
  });
});

describe('saleWindowClearLabel', () => {
  it('speaks the row words: a sale opens Now, a window has No end', () => {
    expect(saleWindowClearLabel('eventEnds')).toBe('Clear');
    expect(saleWindowClearLabel('eventStarts')).toBe('Clear');
    expect(saleWindowClearLabel('opens')).toBe('Now');
    expect(saleWindowClearLabel('closes')).toBe('No end');
    expect(saleWindowClearLabel('access')).toBe('No end');
  });
});

describe('saleWindowExceedsMax', () => {
  it('allows a close equal to the event end and blocks a later minute', () => {
    const end = '2026-09-25T21:54';
    expect(saleWindowExceedsMax(end, end, true)).toBe(false);
    expect(saleWindowExceedsMax('2026-09-25T21:55', end, true)).toBe(true);
    expect(saleWindowExceedsMax('2026-09-25T21:53', end, true)).toBe(false);
    expect(saleWindowExceedsMax(end, end, false)).toBe(true);
    expect(saleWindowExceedsMax('2026-09-25T21:53', end, false)).toBe(false);
    expect(saleWindowExceedsMax(end, undefined, true)).toBe(false);
  });
});
