import { describe, expect, it } from 'vitest';
import {
  postponeCloseBound,
  postponeCloseEmptyLabel,
  postponeEntryLead,
  postponeNowLine,
  postponeOpenBound,
  postponeOpenEmptyLabel,
  postponeSaleCloseLabel,
  postponeSaleCloseMovable,
  postponeStartOk,
  postponeStartOpen,
  saleCloseMatchesEventEnd,
} from '@/features/scarces/drop-extend-entry-panel';
import { eventClockLabel } from '@/features/scarces/ticket-event-facts';

const EVENT_END_MS = 1_700_000_000_000;

describe('postpone start', () => {
  it('opens only while the original start is still ahead', () => {
    expect(postponeStartOpen(2_000, 1_000)).toBe(true);
    expect(postponeStartOpen(1_000, 1_000)).toBe(false);
    expect(postponeStartOpen(null, 1_000)).toBe(false);
  });
});

describe('postpone drums', () => {
  it('lets doors open pass the current close until a new close is chosen', () => {
    expect(postponeCloseBound('2026-10-24T20:00', '', '2026-10-24T19:00')).toBe(
      '2026-10-24T20:00'
    );
    expect(
      postponeCloseBound(
        '2026-10-24T20:00',
        '2026-10-25T20:00',
        '2026-10-24T19:00'
      )
    ).toBe('2026-10-25T20:00');
    expect(
      postponeCloseBound(
        '2026-10-25T22:00',
        '2026-10-25T20:00',
        '2026-10-24T19:00'
      )
    ).toBe('2026-10-25T22:00');
  });

  it('states the current window as one line', () => {
    const start = new Date(2026, 9, 24, 21, 32).getTime();
    const end = new Date(2026, 9, 24, 21, 45).getTime();
    expect(postponeNowLine(start, end)).toBe(
      `Now ${eventClockLabel(start)} – 9:45 PM.`
    );
    expect(postponeNowLine(null, end)).toBe(
      `Now closes ${eventClockLabel(end)}.`
    );
    expect(postponeNowLine(null, null)).toBeNull();
  });

  it('names the current open and asks for a later close when empty', () => {
    const start = new Date(2026, 9, 24, 7, 30).getTime();
    expect(postponeOpenEmptyLabel(start)).toBe(
      `Keep ${eventClockLabel(start)}`
    );
    expect(postponeOpenEmptyLabel(null)).toBe('Keep current');
    expect(postponeCloseEmptyLabel()).toBe('Choose a later close');
  });

  it('floors a changed open at the current open, not only now', () => {
    expect(postponeOpenBound('2026-12-14T07:30', '2026-12-11T21:28')).toBe(
      '2026-12-14T07:30'
    );
    expect(postponeOpenBound('2026-12-14T07:30', '2026-12-15T09:00')).toBe(
      '2026-12-15T09:00'
    );
  });

  it('rejects a doors open earlier than the current open', () => {
    const now = new Date(2026, 11, 11, 21, 0).getTime();
    const currentOpen = new Date(2026, 11, 14, 7, 30).getTime();
    const earlierOpen = new Date(2026, 11, 12, 21, 27).getTime();
    const laterOpen = new Date(2026, 11, 15, 10, 0).getTime();
    const laterClose = new Date(2026, 11, 17, 21, 27).getTime();
    expect(
      postponeStartOk({
        canMoveStart: true,
        startsMs: earlierOpen,
        endsMs: laterClose,
        nowMs: now,
        currentStartsAtMs: currentOpen,
      })
    ).toBe(false);
    expect(
      postponeStartOk({
        canMoveStart: true,
        startsMs: laterOpen,
        endsMs: laterClose,
        nowMs: now,
        currentStartsAtMs: currentOpen,
      })
    ).toBe(true);
    expect(
      postponeStartOk({
        canMoveStart: true,
        startsMs: undefined,
        endsMs: laterClose,
        nowMs: now,
        currentStartsAtMs: currentOpen,
      })
    ).toBe(true);
  });
});

describe('postpone entry lead', () => {
  it('treats a sale close in the same minute as the event end', () => {
    expect(saleCloseMatchesEventEnd(EVENT_END_MS, EVENT_END_MS)).toBe(true);
    expect(saleCloseMatchesEventEnd(EVENT_END_MS - 20_000, EVENT_END_MS)).toBe(
      true
    );
    expect(saleCloseMatchesEventEnd(EVENT_END_MS - 60_000, EVENT_END_MS)).toBe(
      false
    );
    expect(saleCloseMatchesEventEnd(null, EVENT_END_MS)).toBe(false);
    expect(saleCloseMatchesEventEnd(EVENT_END_MS, null)).toBe(false);
  });

  it('says the sale follows when the close is the event end', () => {
    expect(postponeEntryLead(EVENT_END_MS, EVENT_END_MS)).toBe(
      'The sale runs until the new doors close. Passes already sold stay valid.'
    );
    expect(postponeEntryLead(EVENT_END_MS, EVENT_END_MS - 20_000)).toBe(
      'The sale runs until the new doors close. Passes already sold stay valid.'
    );
  });

  it('keeps an earlier sale close on its own clock', () => {
    const saleMs = EVENT_END_MS - 60_000;
    expect(postponeEntryLead(EVENT_END_MS, saleMs)).toBe(
      `Passes already sold stay valid until the new doors close. The sale still ends ${eventClockLabel(saleMs)}.`
    );
  });

  it('offers to move only an earlier ticket sale close', () => {
    const saleMs = EVENT_END_MS - 86_400_000;
    expect(postponeSaleCloseMovable(EVENT_END_MS, saleMs)).toBe(true);
    expect(postponeSaleCloseMovable(EVENT_END_MS, EVENT_END_MS - 20_000)).toBe(
      false
    );
    expect(postponeSaleCloseMovable(EVENT_END_MS, null)).toBe(false);
    expect(postponeSaleCloseMovable(EVENT_END_MS, saleMs, 'access')).toBe(
      false
    );
  });

  it('names the kept close, or the move, in the Sale closes cell', () => {
    const saleMs = EVENT_END_MS - 86_400_000;
    expect(postponeSaleCloseLabel(saleMs, false)).toBe(
      `Keep ${eventClockLabel(saleMs)}`
    );
    expect(postponeSaleCloseLabel(saleMs, true)).toBe('With doors close');
  });

  it('says the sale follows once the earlier close moves too', () => {
    const saleMs = EVENT_END_MS - 86_400_000;
    expect(
      postponeEntryLead(EVENT_END_MS, saleMs, 'entry', 'tickets', true)
    ).toBe(
      'The sale runs until the new doors close. Tickets already sold stay valid.'
    );
  });

  it('stops a sale with no close at the new event end', () => {
    expect(postponeEntryLead(EVENT_END_MS, null)).toBe(
      'The sale runs until the new doors close. Passes already sold stay valid.'
    );
    expect(postponeEntryLead(EVENT_END_MS, undefined)).toBe(
      'The sale runs until the new doors close. Passes already sold stay valid.'
    );
  });
});

describe('extend access voice', () => {
  it('speaks of the access end, not doors', () => {
    const end = new Date(2026, 9, 24, 21, 45).getTime();
    expect(postponeNowLine(null, end, 'access')).toBe(
      `Now ends ${eventClockLabel(end)}.`
    );
    expect(postponeCloseEmptyLabel('access')).toBe('Choose a later end');
    expect(
      postponeEntryLead(EVENT_END_MS, EVENT_END_MS, 'access', 'coupons')
    ).toBe('The sale runs until the new end. Coupons already sold stay valid.');
    const saleMs = EVENT_END_MS - 60_000;
    expect(postponeEntryLead(EVENT_END_MS, saleMs, 'access', 'passes')).toBe(
      `Passes already sold stay valid until the new end. The sale still ends ${eventClockLabel(saleMs)}.`
    );
  });
});
