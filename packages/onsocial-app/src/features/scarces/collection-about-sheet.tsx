'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Divider,
  OsHugSheet,
  ProtocolMotionArrow,
  useScrollLock,
} from '@onsocial/ui';
import { SheetFactCopy, SheetFactRow, SheetFactSection } from '@onsocial/ui';
import type { CollectionView } from '@/features/scarces/collections-data';
import { dropAccessStory } from '@/features/scarces/access-ends-facts';
import {
  eventHintLive,
  postponeWasValue,
  ticketEventScheduleFacts,
  dropShowsEvent,
} from '@/features/scarces/ticket-event-facts';
import { formatMarketRelativeTime } from '@/features/market/market-listings';
import { seriesPagePath } from '@/lib/app-routes';
import { formatPageDrawerJoinedFullLabel } from '@/lib/page-drawer-meta';
import { SHEET_Z } from '@/lib/sheet-z';

/**
 * One-line drop blurb. CSS ellipsis when long; whole line opens About
 * when truncated or when `hasMore` (Event / other sheet details).
 */
export function CollectionAboutTeaser({
  text,
  onReadMore,
  hasMore = false,
}: {
  text: string;
  onReadMore: () => void;
  /** Clickable even when the line fits — About holds more than this teaser. */
  hasMore?: boolean;
}) {
  const lineRef = useRef<HTMLSpanElement>(null);
  const [truncated, setTruncated] = useState(false);
  const trimmed = text.trim();
  const line = trimmed || 'About';
  const expandable = truncated || hasMore;

  useEffect(() => {
    const el = lineRef.current;
    if (!el) return;

    const measure = () => {
      setTruncated(el.scrollWidth > el.clientWidth + 1);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [trimmed, expandable]);

  if (!trimmed && !hasMore) return null;

  if (expandable) {
    return (
      <button
        type="button"
        className="collection-about-teaser is-expandable"
        onClick={onReadMore}
        aria-label={hasMore && !truncated ? 'More details' : 'Read more'}
      >
        <span ref={lineRef} className="collection-about-teaser-line">
          {line}
        </span>
      </button>
    );
  }

  return (
    <div className="collection-about-teaser">
      <span ref={lineRef} className="collection-about-teaser-line">
        {line}
      </span>
    </div>
  );
}

/**
 * Drop story sheet — full description plus light context (series, created).
 * Mint/commerce specs stay in CollectionFactsSheet.
 */
export function CollectionAboutSheet({
  open,
  onClose,
  view,
  zIndex = SHEET_Z.facts,
}: {
  open: boolean;
  onClose: () => void;
  view: CollectionView;
  zIndex?: number;
}) {
  const [closing, setClosing] = useState(false);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const description = view.description?.trim() ?? '';

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const createdAbs =
    view.createdAtMs > 0
      ? formatPageDrawerJoinedFullLabel(view.createdAtMs)
      : null;
  const createdRel =
    view.createdAtMs > 0 ? formatMarketRelativeTime(view.createdAtMs) : null;
  const [nowMs] = useState(() => Date.now());
  const event = ticketEventScheduleFacts(view, nowMs);
  const wasSchedule = postponeWasValue({
    previousEndsAtMs: view.eventEndsAtPreviousMs,
    previousStartsAtMs: view.eventStartsAtPreviousMs,
  });
  const showEvent = dropShowsEvent(view, nowMs);
  const access = dropAccessStory(view, nowMs);
  const showStory = showEvent || access.show;

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="facts"
      label="About"
      copy={view.title}
      closeAriaLabel="Close about"
      backdropLabel="Close about"
      zIndex={zIndex}
      panelClassName="guild-facts-sheet-panel os-sheet-cap-standard"
      bodyClassName="guild-facts-sheet-body"
    >
      <div className="guild-facts collection-about-sheet">
        {description ? (
          <p className="collection-about-body">{description}</p>
        ) : null}

        {showEvent ? (
          <>
            {description ? <Divider variant="detail" /> : null}
            <SheetFactSection title="Event">
              {event.place ? (
                <SheetFactRow label="Place" value={event.place} />
              ) : null}
              {event.starts ? (
                <SheetFactRow label="Starts" value={event.starts} />
              ) : null}
              {event.ends ? (
                <SheetFactRow label={event.endsLabel} value={event.ends} />
              ) : null}
              {wasSchedule ? (
                <SheetFactRow label="Previous" value={wasSchedule} />
              ) : null}
              {event.next ? (
                <SheetFactCopy>
                  {eventHintLive(event.next) ? (
                    <span className="collection-product-status is-live">
                      {event.next}
                    </span>
                  ) : (
                    event.next
                  )}
                </SheetFactCopy>
              ) : null}
            </SheetFactSection>
          </>
        ) : null}

        {access.show ? (
          <>
            {description || showEvent ? <Divider variant="detail" /> : null}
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

        {view.seriesId || createdAbs ? (
          <>
            {description || showStory ? <Divider variant="detail" /> : null}
            <SheetFactSection title="Details">
              {view.seriesId ? (
                <SheetFactRow
                  label="Series"
                  value={
                    <Link
                      href={seriesPagePath(view.creatorId, view.seriesId)}
                      className="guild-facts-link group"
                      scroll={false}
                      onClick={requestClose}
                    >
                      <span className="guild-facts-link-label">
                        {view.seriesTitle ?? view.seriesId}
                      </span>
                      <ProtocolMotionArrow className="guild-facts-link-arrow" />
                    </Link>
                  }
                />
              ) : null}
              {createdAbs ? (
                <>
                  <SheetFactRow label="Created" value={createdAbs} />
                  {createdRel && createdRel !== createdAbs ? (
                    <SheetFactCopy>{createdRel}</SheetFactCopy>
                  ) : null}
                </>
              ) : null}
            </SheetFactSection>
          </>
        ) : null}
      </div>
    </OsHugSheet>
  );
}
