/**
 * Shared Event schedule lines for Door Event sheet + Drop Facts.
 */

import type { CollectionView } from '@/features/scarces/collections-data';
import { ticketEventPlaceLabel } from '@/features/scarces/ticket-event-meta';
import { formatFutureRelativeTime } from '@/features/market/market-listings';
import { normalizeSocialTimestamp } from '@onsocial/ui';

const SOON_MS = 48 * 60 * 60 * 1000;

function eventInstant(timestamp: number | null | undefined): number | null {
  if (timestamp == null) return null;
  return normalizeSocialTimestamp(timestamp);
}

function formatEventWeekday(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  }).format(new Date(ms));
}

function formatEventDay(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
  }).format(new Date(ms));
}

function formatEventMonthDay(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

function formatEventClock(ms: number): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

function sameLocalDay(a: number, b: number): boolean {
  const left = new Date(a);
  const right = new Date(b);
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

/** Calendar line for the ticket page. Clock stays here, not on the list. */
export function eventScheduleLine(
  startMs: number | null | undefined,
  endMs: number | null | undefined
): string | null {
  const start = eventInstant(startMs);
  const end = eventInstant(endMs);
  if (start && end && sameLocalDay(start, end)) {
    return `${formatEventWeekday(start)} · ${formatEventClock(start)} – ${formatEventClock(end)}`;
  }
  if (start && end) {
    return `${formatEventMonthDay(start)} – ${formatEventMonthDay(end)}`;
  }
  if (start) {
    return `${formatEventWeekday(start)} · ${formatEventClock(start)}`;
  }
  if (end) {
    return `Until ${formatEventWeekday(end)} · ${formatEventClock(end)}`;
  }
  return null;
}

/** Relative hint only while the show is soon or already on. */
export function eventScheduleHint(
  startMs: number | null | undefined,
  endMs: number | null | undefined,
  nowMs: number
): string | null {
  const start = eventInstant(startMs);
  const end = eventInstant(endMs);
  const now = eventInstant(nowMs) ?? nowMs;
  if (start != null && start > now) {
    if (start - now >= SOON_MS) return null;
    const rel = formatFutureRelativeTime(start, now);
    return rel ? `Starts ${rel}` : null;
  }
  if (end != null && end <= now) return null;
  if (start != null && start <= now) return 'On now';
  return null;
}

/** One scan line for the Events list. The clock stays on the ticket page. */
export function eventListWhenLabel(
  startMs: number | null | undefined,
  endMs: number | null | undefined,
  nowMs: number
): string {
  const start = eventInstant(startMs);
  const end = eventInstant(endMs);
  const now = eventInstant(nowMs) ?? nowMs;
  if (end != null && end <= now) return formatEventDay(end);
  if (start != null && start > now) {
    if (start - now < SOON_MS) {
      const rel = formatFutureRelativeTime(start, now);
      if (rel) return `Starts ${rel}`;
    }
    return formatEventWeekday(start);
  }
  if (start != null && start <= now && (end == null || end > now))
    return 'On now';
  if (end != null && end > now) return formatEventWeekday(end);
  return 'Time to be set';
}

function postponeInstant(ms: number | null | undefined): number | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null;
  return ms;
}

/** Page clock for one instant: `Oct 24, 9:32 PM`. */
export function eventClockLabel(ms: number): string {
  const instant = eventInstant(ms);
  if (instant == null) return '';
  return formatEventMonthDay(instant);
}

/** Page clock for a window. Same night keeps the second date off. */
export function eventClockRange(startMs: number, endMs: number): string | null {
  const start = eventInstant(startMs);
  const end = eventInstant(endMs);
  if (start == null || end == null) return null;
  return postponeWasRange(start, end);
}

function postponeWasRange(startMs: number, endMs: number): string {
  if (sameLocalDay(startMs, endMs)) {
    return `${formatEventMonthDay(startMs)} – ${formatEventClock(endMs)}`;
  }
  return `${formatEventMonthDay(startMs)} – ${formatEventMonthDay(endMs)}`;
}

export type EventSchedulePrevious = {
  previousEndsAtMs?: number | null;
  previousStartsAtMs?: number | null;
};

/** Face chip when the live window replaced an earlier one. */
export const EVENT_SCHEDULE_UPDATED_LABEL = 'Updated';

/** True when a previous start and/or end is on the record. */
export function eventScheduleMoved(input: EventSchedulePrevious): boolean {
  return (
    postponeInstant(input.previousEndsAtMs) != null ||
    postponeInstant(input.previousStartsAtMs) != null
  );
}

/**
 * Facts-only previous window (SheetFactRow label `Previous`).
 * Face shows the live clock + `Updated`; history stays here.
 */
export function postponeWasValue(input: EventSchedulePrevious): string | null {
  const end = postponeInstant(input.previousEndsAtMs);
  const start = postponeInstant(input.previousStartsAtMs);
  if (start != null && end != null) return postponeWasRange(start, end);
  if (end != null) return formatEventMonthDay(end);
  if (start != null) return formatEventMonthDay(start);
  return null;
}

export function eventHintLive(hint: string | null | undefined): boolean {
  return hint === 'On now';
}

export function ticketEventScheduleFacts(
  view: Pick<
    CollectionView,
    'eventStartsAtMs' | 'eventEndsAtMs' | 'place' | 'placeName'
  >,
  nowMs: number
): {
  place: string | null;
  starts: string | null;
  ends: string | null;
  /** `Ended` once the show is over. The datetime stays in `ends`. */
  endsLabel: 'Ends' | 'Ended';
  when: string | null;
  next: string | null;
  empty: boolean;
} {
  const place = ticketEventPlaceLabel(view.place, view.placeName);
  const startMs = eventInstant(view.eventStartsAtMs);
  const endMs = eventInstant(view.eventEndsAtMs);
  const now = eventInstant(nowMs) ?? nowMs;
  const starts = startMs != null ? formatEventMonthDay(startMs) : null;
  const ends = endMs != null ? formatEventMonthDay(endMs) : null;
  const endsLabel: 'Ends' | 'Ended' =
    endMs != null && endMs <= now ? 'Ended' : 'Ends';
  const when = eventScheduleLine(view.eventStartsAtMs, view.eventEndsAtMs);
  const next = eventScheduleHint(
    view.eventStartsAtMs,
    view.eventEndsAtMs,
    nowMs
  );

  return {
    place,
    starts,
    ends,
    endsLabel,
    when,
    next,
    empty: !place && !starts && !ends,
  };
}

/**
 * Event block: tickets, or older rows with no kind that carry event times.
 * Other kinds keep their Place in the Access block.
 */
export function dropShowsEvent(
  view: Pick<
    CollectionView,
    'eventStartsAtMs' | 'eventEndsAtMs' | 'place' | 'placeName'
  > & {
    kind?: string | null;
  },
  nowMs: number
): boolean {
  if (view.kind && view.kind !== 'ticket') return false;
  return !ticketEventScheduleFacts(view, nowMs).empty;
}
