/**
 * Access-end schedule for coupons / memberships / custom (NEP-177 expires_at).
 * Tickets use Event instead — skip Access when Event is already shown.
 */

import type { CollectionView } from '@/features/scarces/collections-data';
import {
  formatFutureRelativeTime,
  formatMarketRelativePhrase,
} from '@/features/market/market-listings';
import { formatPageDrawerJoinedFullLabel } from '@/lib/page-drawer-meta';
import { dropShowsEvent } from '@/features/scarces/ticket-event-facts';
import { ticketEventPlaceLabel } from '@/features/scarces/ticket-event-meta';

export function accessEndsScheduleFacts(
  accessEndsAtMs: number | null | undefined,
  nowMs: number
): {
  ends: string | null;
  /** `Ended` once access has expired. The datetime stays in `ends`. */
  endsLabel: 'Ends' | 'Ended';
  next: string | null;
  empty: boolean;
} {
  if (
    accessEndsAtMs == null ||
    !Number.isFinite(accessEndsAtMs) ||
    accessEndsAtMs <= 0
  ) {
    return { ends: null, endsLabel: 'Ends', next: null, empty: true };
  }
  const ends = formatPageDrawerJoinedFullLabel(accessEndsAtMs);
  const ended = accessEndsAtMs <= nowMs;
  let next: string | null = null;
  if (!ended) {
    const rel = formatFutureRelativeTime(accessEndsAtMs, nowMs);
    next = rel ? `Ends ${rel}` : null;
  } else {
    const rel = formatMarketRelativePhrase(accessEndsAtMs, nowMs);
    next = rel ? `Ended ${rel}` : null;
  }
  return {
    ends,
    endsLabel: ended ? 'Ended' : 'Ends',
    next,
    empty: !ends,
  };
}

export type DropAccessStory = {
  show: boolean;
  /** `Where` when only a place is set. */
  title: 'Access' | 'Where';
  place: string | null;
  ends: string | null;
  endsLabel: 'Ends' | 'Ended';
  next: string | null;
};

/** Access block when Event is not already telling the story. */
export function dropAccessStory(
  view: Pick<
    CollectionView,
    | 'accessEndsAtMs'
    | 'eventStartsAtMs'
    | 'eventEndsAtMs'
    | 'place'
    | 'placeName'
  > & { kind?: string | null },
  nowMs: number
): DropAccessStory {
  const eventShown = dropShowsEvent(view, nowMs);
  const access = accessEndsScheduleFacts(
    eventShown ? null : view.accessEndsAtMs,
    nowMs
  );
  const place = eventShown
    ? null
    : ticketEventPlaceLabel(view.place, view.placeName);
  return {
    show: Boolean(place) || !access.empty,
    title: access.empty ? 'Where' : 'Access',
    place,
    ends: access.ends,
    endsLabel: access.endsLabel,
    next: access.next,
  };
}
