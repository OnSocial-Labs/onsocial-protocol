import { describe, expect, it } from 'vitest';
import { accessEndsScheduleFacts, dropAccessStory } from './access-ends-facts';
import { dropShowsEvent } from './ticket-event-facts';

describe('accessEndsScheduleFacts', () => {
  it('formats future and past access ends', () => {
    const now = 1_700_000_000_000;
    const future = accessEndsScheduleFacts(now + 86_400_000, now);
    expect(future.empty).toBe(false);
    expect(future.ends).toBeTruthy();
    expect(future.endsLabel).toBe('Ends');
    expect(future.next).toMatch(/^Ends /);

    const past = accessEndsScheduleFacts(now - 86_400_000, now);
    expect(past.empty).toBe(false);
    expect(past.endsLabel).toBe('Ended');
    expect(past.next).toMatch(/^Ended /);
  });

  it('hides Access when Event already covers the story', () => {
    const now = 1_700_000_000_000;
    const ticket = dropAccessStory(
      {
        accessEndsAtMs: 1_800_000_000_000,
        eventStartsAtMs: null,
        eventEndsAtMs: 1_800_000_000_000,
        place: null,
        placeName: null,
        kind: 'ticket',
      },
      now
    );
    expect(ticket.show).toBe(false);

    const coupon = dropAccessStory(
      {
        accessEndsAtMs: 1_800_000_000_000,
        eventStartsAtMs: null,
        eventEndsAtMs: null,
        place: null,
        placeName: null,
        kind: 'coupon',
      },
      now
    );
    expect(coupon).toMatchObject({ show: true, title: 'Access', place: null });
  });

  it('keeps a non-ticket place out of Event', () => {
    const now = 1_700_000_000_000;
    const view = {
      accessEndsAtMs: 1_800_000_000_000,
      eventStartsAtMs: null,
      eventEndsAtMs: 1_800_000_000_000,
      place: 'Brooklyn Studio',
      placeName: null,
      kind: 'coupon',
    };
    expect(dropShowsEvent(view, now)).toBe(false);
    const story = dropAccessStory(view, now);
    expect(story).toMatchObject({ show: true, title: 'Access' });
    expect(story.place).toBeTruthy();
    expect(story.ends).toBeTruthy();

    const placeOnly = dropAccessStory(
      { ...view, accessEndsAtMs: null, eventEndsAtMs: null },
      now
    );
    expect(placeOnly).toMatchObject({ show: true, title: 'Where', ends: null });
  });

  it('keeps Event for tickets and older rows with no kind', () => {
    const now = 1_700_000_000_000;
    const base = {
      eventStartsAtMs: null,
      eventEndsAtMs: null,
      place: 'Lisbon',
      placeName: null,
    };
    expect(dropShowsEvent({ ...base, kind: 'ticket' }, now)).toBe(true);
    expect(dropShowsEvent({ ...base, kind: null }, now)).toBe(true);
    expect(dropShowsEvent({ ...base, place: null, kind: 'ticket' }, now)).toBe(
      false
    );
  });
});
