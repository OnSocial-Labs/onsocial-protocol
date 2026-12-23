'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import {
  Divider,
  OsHugSheet,
  ProtocolMotionArrow,
  SheetFactCopy,
  SheetFactRow,
  SheetFactSection,
  useScrollLock,
} from '@onsocial/ui';
import { dropAccessStory } from '@/features/scarces/access-ends-facts';
import {
  eventHintLive,
  postponeWasValue,
  ticketEventScheduleFacts,
  dropShowsEvent,
} from '@/features/scarces/ticket-event-facts';
import { SCARCE_Z } from '@/features/scarces/scarce-overlay-z';
import { useViewerDockMood } from '@/hooks/use-viewer-dock-mood';

export type ScarceAboutEvent = {
  eventStartsAtMs?: number | null;
  eventEndsAtMs?: number | null;
  eventStartsAtPreviousMs?: number | null;
  eventEndsAtPreviousMs?: number | null;
  place?: string | null;
  placeName?: string | null;
  /** NEP-177 expires_at — coupons / memberships. */
  accessEndsAtMs?: number | null;
  kind?: string | null;
};

/**
 * Full scarce description — same job as CollectionAboutSheet for Drop play.
 * Tickets show Event; coupons / memberships show Access when set.
 */
export function ScarceAboutSheet({
  open,
  onClose,
  title,
  body,
  originalHref = null,
  event = null,
  zIndex = SCARCE_Z.nestedOverCommerce,
}: {
  open: boolean;
  onClose: () => void;
  title?: string | null;
  body: string;
  originalHref?: string | null;
  event?: ScarceAboutEvent | null;
  zIndex?: number;
}) {
  const [closing, setClosing] = useState(false);
  const [nowMs] = useState(() => Date.now());
  const { moodId, style: moodStyle } = useViewerDockMood();
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const trimmed = body.trim();
  const headerTitle = title?.trim() || 'About';
  const schedule = ticketEventScheduleFacts(
    {
      eventStartsAtMs: event?.eventStartsAtMs ?? null,
      eventEndsAtMs: event?.eventEndsAtMs ?? null,
      place: event?.place ?? null,
      placeName: event?.placeName ?? null,
    },
    nowMs
  );
  const wasSchedule = postponeWasValue({
    previousEndsAtMs: event?.eventEndsAtPreviousMs,
    previousStartsAtMs: event?.eventStartsAtPreviousMs,
  });
  const story = {
    accessEndsAtMs: event?.accessEndsAtMs ?? null,
    eventStartsAtMs: event?.eventStartsAtMs ?? null,
    eventEndsAtMs: event?.eventEndsAtMs ?? null,
    place: event?.place ?? null,
    placeName: event?.placeName ?? null,
    kind: event?.kind ?? null,
  };
  const showEvent = dropShowsEvent(story, nowMs);
  const access = dropAccessStory(story, nowMs);
  const showStory = showEvent || access.show;

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  if (!trimmed && !showStory && !open) return null;

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="facts"
      label="About"
      {...(headerTitle !== 'About' ? { copy: headerTitle } : {})}
      closeAriaLabel="Close about"
      backdropLabel="Close about"
      zIndex={zIndex}
      moodId={moodId ?? undefined}
      panelStyle={moodStyle}
      panelClassName="guild-facts-sheet-panel os-sheet-cap-standard"
      bodyClassName="guild-facts-sheet-body"
    >
      <div className="guild-facts collection-about-sheet">
        {trimmed ? <p className="collection-about-body">{trimmed}</p> : null}
        {showEvent ? (
          <>
            {trimmed ? <Divider variant="detail" /> : null}
            <SheetFactSection title="Event">
              {schedule.place ? (
                <SheetFactRow label="Place" value={schedule.place} />
              ) : null}
              {schedule.starts ? (
                <SheetFactRow label="Starts" value={schedule.starts} />
              ) : null}
              {schedule.ends ? (
                <SheetFactRow
                  label={schedule.endsLabel}
                  value={schedule.ends}
                />
              ) : null}
              {wasSchedule ? (
                <SheetFactRow label="Previous" value={wasSchedule} />
              ) : null}
              {schedule.next ? (
                <SheetFactCopy>
                  {eventHintLive(schedule.next) ? (
                    <span className="collection-product-status is-live">
                      {schedule.next}
                    </span>
                  ) : (
                    schedule.next
                  )}
                </SheetFactCopy>
              ) : null}
            </SheetFactSection>
          </>
        ) : null}
        {access.show ? (
          <>
            {trimmed || showEvent ? <Divider variant="detail" /> : null}
            <SheetFactSection title={access.title}>
              {access.place ? (
                <SheetFactRow label="Place" value={access.place} />
              ) : null}
              {access.ends ? (
                <SheetFactRow label={access.endsLabel} value={access.ends} />
              ) : null}
              {access.next ? (
                <SheetFactCopy>{access.next}</SheetFactCopy>
              ) : null}
            </SheetFactSection>
          </>
        ) : null}
        {originalHref ? (
          <>
            {trimmed || showStory ? <Divider variant="detail" /> : null}
            <p className="scarce-provenance-original">
              <Link
                href={originalHref}
                scroll={false}
                className="scarce-provenance-original-link group"
                onClick={requestClose}
              >
                View original post
                <ProtocolMotionArrow className="scarce-provenance-original-arrow" />
              </Link>
            </p>
          </>
        ) : null}
      </div>
    </OsHugSheet>
  );
}
