import { describe, expect, it } from 'vitest';
import {
  mergeEventEndsIntoCollectionMetadata,
  parseTicketEventFromCollectionMetadata,
  parseTicketEventFromExtra,
  ticketEventExtraFields,
  ticketEventPlaceLabel,
} from './ticket-event-meta';
import {
  eventListWhenLabel,
  eventScheduleHint,
  eventScheduleLine,
  eventScheduleMoved,
  postponeWasValue,
  ticketEventScheduleFacts,
  EVENT_SCHEDULE_UPDATED_LABEL,
} from './ticket-event-facts';
import { canExtendAccessEnd, canExtendTicketEntry } from './drop-owner-actions';

describe('ticket event metadata', () => {
  it('parses event fields from template extra', () => {
    expect(
      parseTicketEventFromExtra({
        eventStartsAt: '1700000000000',
        eventEndsAt: '1700003600000',
        place: 'Lisbon',
      })
    ).toEqual({
      eventStartsAtMs: 1_700_000_000_000,
      eventEndsAtMs: 1_700_003_600_000,
      eventEndsAtPreviousMs: null,
      eventStartsAtPreviousMs: null,
      place: 'lisbon',
      placeName: null,
    });
  });

  it('keeps the typed place name only when it is the same place', () => {
    const parse = (placeName: unknown) =>
      parseTicketEventFromExtra({ place: 'eth_denver', placeName });
    expect(parse('ETH Denver')).toMatchObject({
      place: 'eth_denver',
      placeName: 'ETH Denver',
    });
    expect(parse('  ETH   Denver ').placeName).toBe('ETH Denver');
    expect(parse('Berlin').placeName).toBeNull();
    expect(parse(42).placeName).toBeNull();
    expect(parse('').placeName).toBeNull();
    expect(
      parseTicketEventFromExtra({ placeName: 'ETH Denver' }).placeName
    ).toBeNull();
    expect(
      parseTicketEventFromCollectionMetadata(
        JSON.stringify({ place: 'eth_denver', placeName: 'ETH Denver' })
      )
    ).toEqual({ place: 'eth_denver', placeName: 'ETH Denver' });
    expect(
      parseTicketEventFromCollectionMetadata(
        JSON.stringify({ place: 'eth_denver', placeName: 'Berlin' })
      )
    ).toEqual({ place: 'eth_denver' });
  });

  it('publishes the slug and the typed name together', () => {
    expect(ticketEventExtraFields({ place: 'ETH Denver' })).toEqual({
      place: 'eth_denver',
      placeName: 'ETH Denver',
    });
    expect(ticketEventExtraFields({ place: '  ' })).toEqual({});
    expect(ticketEventExtraFields({ place: null })).toEqual({});
  });

  it('facts Previous value is the previous close or window; face chip stays Updated', () => {
    expect(EVENT_SCHEDULE_UPDATED_LABEL).toBe('Updated');
    expect(eventScheduleMoved({})).toBe(false);
    expect(postponeWasValue({})).toBeNull();
    expect(postponeWasValue({ previousEndsAtMs: null })).toBeNull();
    const end = new Date(2026, 9, 24, 21, 10).getTime();
    const start = new Date(2026, 9, 24, 20, 10).getTime();
    expect(eventScheduleMoved({ previousEndsAtMs: end })).toBe(true);
    expect(postponeWasValue({ previousEndsAtMs: end })).toMatch(/9:10 PM/);
    expect(
      postponeWasValue({ previousStartsAtMs: start, previousEndsAtMs: end })
    ).toMatch(/8:10 PM – 9:10 PM/);
  });

  it('prefers collection metadata rain-day override', () => {
    expect(
      parseTicketEventFromCollectionMetadata(
        JSON.stringify({
          series: { id: 's1', title: 'Season' },
          eventEndsAt: 1_800_000_000_000,
        })
      )
    ).toEqual({ eventEndsAtMs: 1_800_000_000_000 });
  });

  it('merges event end into metadata without dropping series', () => {
    const next = mergeEventEndsIntoCollectionMetadata(
      JSON.stringify({
        series: { id: 's1', title: 'Season' },
        cover: { seat: 1 },
      }),
      1_900_000_000_000
    );
    expect(JSON.parse(next)).toEqual({
      series: { id: 's1', title: 'Season' },
      cover: { seat: 1 },
      eventEndsAt: 1_900_000_000_000,
    });
  });

  it('builds schedule facts for Facts / Door', () => {
    const facts = ticketEventScheduleFacts(
      {
        eventStartsAtMs: null,
        eventEndsAtMs: Date.now() + 86_400_000,
        place: 'lisbon',
        placeName: 'LISBON',
      },
      Date.now()
    );
    expect(facts.place).toBe('LISBON');
    expect(facts.starts).toBeNull();
    expect(facts.ends).toMatch(/\d:\d{2}/);
    expect(facts.ends).not.toMatch(/GMT|\d{4}/);
    expect(facts.endsLabel).toBe('Ends');
    expect(facts.when).toMatch(/Until .+\d:\d{2}/);
    expect(facts.empty).toBe(false);
  });

  it('labels a finished show Ended', () => {
    const now = 1_700_000_000_000;
    const facts = ticketEventScheduleFacts(
      {
        eventStartsAtMs: now - 2 * 86_400_000,
        eventEndsAtMs: now - 86_400_000,
        place: null,
        placeName: null,
      },
      now
    );
    expect(facts.endsLabel).toBe('Ended');
    expect(facts.ends).toBeTruthy();
  });

  it('puts the clock on the same day and both dates when the show runs over', () => {
    const start = new Date(2026, 9, 2, 20, 0).getTime();
    const sameNight = new Date(2026, 9, 2, 23, 0).getTime();
    const nextMorning = new Date(2026, 9, 3, 1, 0).getTime();
    const same = eventScheduleLine(start, sameNight);
    const over = eventScheduleLine(start, nextMorning);
    expect(same).toContain('Fri, Oct 2');
    expect(same).toContain('8:00');
    expect(same).toContain('11:00');
    expect(same).toContain('–');
    expect(same).not.toMatch(/GMT/);
    expect(over).not.toMatch(/GMT/);
    expect(over).toContain('8:00');
    expect(over).toContain('1:00');
    expect(over).toContain('–');
    expect(over).not.toContain('·');
  });

  it('labels a typed place the way the published ticket reads it', () => {
    const published = ticketEventExtraFields({ place: 'ETH Denver' });
    expect(published.place).toBe('eth_denver');
    expect(
      ticketEventPlaceLabel(
        published.place as string,
        published.placeName as string
      )
    ).toBe('ETH Denver');
  });

  it('reads older drops with no stored name from the slug', () => {
    expect(ticketEventPlaceLabel('neartopia_hall')).toBe('Neartopia hall');
    expect(ticketEventPlaceLabel('neartopia_hall', null)).toBe(
      'Neartopia hall'
    );
    expect(ticketEventPlaceLabel('eth_denver', 'Berlin')).toBe('Eth denver');
    expect(ticketEventPlaceLabel(null, 'ETH Denver')).toBeNull();
  });

  it('names an end-only show without a placeholder start', () => {
    const end = new Date(2026, 9, 2, 23, 0).getTime();
    const line = eventScheduleLine(undefined, end);
    expect(line).toMatch(/^Until Fri, Oct 2 · 11:00/);
    expect(line).not.toContain('—');
    expect(eventScheduleLine(undefined, undefined)).toBeNull();
  });

  it('keeps a relative hint for a show that is soon or on now', () => {
    const now = 1_700_000_000_000;
    expect(
      eventScheduleHint(now + 3 * 60 * 60 * 1000, now + 6 * 60 * 60 * 1000, now)
    ).toMatch(/^Starts in /);
    expect(
      eventScheduleHint(
        now + 10 * 24 * 60 * 60 * 1000,
        now + 11 * 24 * 60 * 60 * 1000,
        now
      )
    ).toBeNull();
    expect(
      eventScheduleHint(now - 60 * 60 * 1000, now + 2 * 60 * 60 * 1000, now)
    ).toBe('On now');
    expect(
      eventScheduleHint(null, now + 10 * 24 * 60 * 60 * 1000, now)
    ).toBeNull();
  });

  it('uses a day on the list and a relative line only when the show is soon', () => {
    const now = 1_700_000_000_000;
    expect(
      eventListWhenLabel(
        now + 3 * 60 * 60 * 1000,
        now + 6 * 60 * 60 * 1000,
        now
      )
    ).toMatch(/^Starts in /);
    expect(
      eventListWhenLabel(now - 60 * 60 * 1000, now + 2 * 60 * 60 * 1000, now)
    ).toBe('On now');
    expect(eventListWhenLabel(null, now + 3 * 60 * 60 * 1000, now)).not.toBe(
      'On now'
    );
    const later = eventListWhenLabel(
      now + 10 * 24 * 60 * 60 * 1000,
      now + 11 * 24 * 60 * 60 * 1000,
      now
    );
    expect(later).not.toMatch(/Ends in|Starts in|:/);
    expect(
      eventListWhenLabel(
        now - 10 * 24 * 60 * 60 * 1000,
        now - 9 * 24 * 60 * 60 * 1000,
        now
      )
    ).not.toMatch(/:/);
  });
});

describe('canExtendTicketEntry', () => {
  it('allows renewable ticket drops that are not cancelled', () => {
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'live',
      })
    ).toBe(true);
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: false,
        status: 'live',
      })
    ).toBe(false);
    expect(
      canExtendTicketEntry({
        kind: 'art',
        renewable: true,
        status: 'live',
      })
    ).toBe(false);
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'cancelled',
      })
    ).toBe(false);
  });

  it('hides postpone once the listed end is reached', () => {
    const now = 1_700_000_000_000;
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'live',
        eventEndsAtMs: now + 1,
        nowMs: now,
      })
    ).toBe(true);
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'live',
        eventEndsAtMs: now,
        nowMs: now,
      })
    ).toBe(false);
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'live',
        eventEndsAtMs: now - 60_000,
        nowMs: now,
      })
    ).toBe(false);
    expect(
      canExtendTicketEntry({
        kind: 'ticket',
        renewable: true,
        status: 'live',
        eventEndsAtMs: null,
        nowMs: now,
      })
    ).toBe(true);
  });
});

describe('canExtendAccessEnd', () => {
  const now = 1_700_000_000_000;
  const base = {
    renewable: true,
    status: 'live' as const,
    accessEndsAtMs: now + 86_400_000,
    nowMs: now,
  };

  it('allows renewable coupons, memberships, and custom with an end ahead', () => {
    for (const kind of ['coupon', 'membership', 'custom']) {
      expect(canExtendAccessEnd({ ...base, kind })).toBe(true);
    }
    expect(canExtendAccessEnd({ ...base, kind: 'ticket' })).toBe(false);
    expect(canExtendAccessEnd({ ...base, kind: 'art' })).toBe(false);
  });

  it('needs renewable, a live drop, and an end still ahead', () => {
    expect(
      canExtendAccessEnd({ ...base, kind: 'coupon', renewable: false })
    ).toBe(false);
    expect(
      canExtendAccessEnd({ ...base, kind: 'coupon', status: 'cancelled' })
    ).toBe(false);
    expect(
      canExtendAccessEnd({ ...base, kind: 'coupon', accessEndsAtMs: null })
    ).toBe(false);
    expect(
      canExtendAccessEnd({ ...base, kind: 'coupon', accessEndsAtMs: now })
    ).toBe(false);
  });
});
