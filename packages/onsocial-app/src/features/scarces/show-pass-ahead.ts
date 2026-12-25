import { createAppCache } from '@/lib/app-cache';
import { fetchCollectionPreferIndexer } from '@/features/scarces/collections-data';
import { ticketEventScheduleFacts } from '@/features/scarces/ticket-event-facts';
import {
  fetchTicketTokenStatus,
  type TicketTokenStatus,
} from '@/features/scarces/ticket-token-status';

/**
 * Drop schedule already loaded for Show pass — title, when, place.
 * Drop-level only: keyed by drop, so it never holds one edition's art or name.
 */
export type ShowPassScheduleAhead = {
  title: string;
  cover: string | null;
  isVariations: boolean;
  variationMediaTemplate: string | null;
  eventEndsAtMs: number | null;
  when: string | null;
  place: string | null;
  kind: string | null;
};

export type ShowPassStatusAhead = {
  status: TicketTokenStatus | null;
  statusError: string | null;
};

export type ShowPassAhead = {
  schedule: ShowPassScheduleAhead | null;
  status: TicketTokenStatus | null;
  statusError: string | null;
};

/** Same band as collection-view-cache — warm recent holdings, not the whole vault. */
const SHOW_PASS_AHEAD_LIMIT = 48;

const scheduleAhead = createAppCache<ShowPassScheduleAhead>({
  name: 'show-pass-schedule',
  max: SHOW_PASS_AHEAD_LIMIT,
});
const statusAhead = createAppCache<ShowPassStatusAhead>({
  name: 'show-pass-status',
  max: SHOW_PASS_AHEAD_LIMIT,
});

/** Schedule already loaded for this drop, if the card finished early. */
export function peekShowPassSchedule(
  collectionId: string
): ShowPassScheduleAhead | null {
  const id = collectionId.trim();
  if (!id) return null;
  return scheduleAhead.peek(id) ?? null;
}

/** Token status already loaded for this edition, if the card finished early. */
export function peekShowPassStatus(
  tokenId: string
): ShowPassStatusAhead | null {
  const id = tokenId.trim();
  if (!id) return null;
  return statusAhead.peek(id) ?? null;
}

/**
 * One schedule + status load per pass. A holding on screen and a tap share it.
 * Pass `revalidateStatus` on sheet open so a prior peek paints first, then
 * the live redeem/expiry view and schedule (when/place) can update without
 * blanking the seats.
 */
export function prefetchShowPass(opts: {
  collectionId: string;
  tokenId: string;
  revalidateStatus?: boolean;
}): Promise<ShowPassAhead> {
  const collectionId = opts.collectionId.trim();
  const tokenId = opts.tokenId.trim();
  if (!collectionId || !tokenId) {
    return Promise.resolve({
      schedule: null,
      status: null,
      statusError: 'Could not load this pass.',
    });
  }

  const revalidate = Boolean(opts.revalidateStatus);
  return Promise.all([
    loadSchedule(collectionId, revalidate),
    loadStatus(tokenId, revalidate),
  ]).then(([schedule, statusAhead]) => ({
    schedule,
    status: statusAhead.status,
    statusError: statusAhead.statusError,
  }));
}

/**
 * Door admit / redeem just confirmed — patch the ahead status so the
 * holder’s next Show pass open (or open sheet revalidate) is not stale.
 */
export function rememberShowPassStatus(
  tokenId: string,
  status: TicketTokenStatus | null,
  statusError: string | null = null
): void {
  const id = tokenId.trim();
  if (!id) return;
  statusAhead.set(id, { status, statusError });
}

/** Drop a cached status so the next prefetch hits the chain. */
export function invalidateShowPassStatus(tokenId: string): void {
  const id = tokenId.trim();
  if (!id) return;
  statusAhead.delete(id);
}

/** Test helper — empty the ahead caches between cases. */
export function clearShowPassAhead(): void {
  scheduleAhead.clear();
  statusAhead.clear();
}

async function loadSchedule(
  collectionId: string,
  revalidate: boolean
): Promise<ShowPassScheduleAhead | null> {
  if (!revalidate) {
    const done = scheduleAhead.peek(collectionId);
    if (done) return done;
  }
  return scheduleAhead
    .load(collectionId, async () => {
      const view = await fetchCollectionPreferIndexer(collectionId);
      if (!view) throw new Error('show-pass-ahead: no drop view');
      const facts = ticketEventScheduleFacts(view, Date.now());
      return {
        title: view.title.trim(),
        cover: view.mediaUrl?.trim() || null,
        isVariations: view.isVariations,
        variationMediaTemplate: view.variationMediaTemplate?.trim() || null,
        eventEndsAtMs: view.eventEndsAtMs,
        when: facts.when,
        place: facts.place,
        kind: view.kind,
      };
    })
    .catch(() => null);
}

async function loadStatus(
  tokenId: string,
  revalidate: boolean
): Promise<ShowPassStatusAhead> {
  if (!revalidate) {
    const done = statusAhead.peek(tokenId);
    if (done) return done;
  }
  return statusAhead.load(tokenId, () =>
    fetchTicketTokenStatus(tokenId).then(
      (status) => ({
        status,
        statusError: status ? null : 'Could not load this pass.',
      }),
      () => ({ status: null, statusError: 'Could not load this pass.' })
    )
  );
}
