'use client';

import { useEffect, useState } from 'react';
import { editionCoverUrl } from '@/features/scarces/collections-data';
import { passStaffVoice } from '@/features/scarces/ticket-pass-payload';
import {
  peekShowPassSchedule,
  prefetchShowPass,
  type ShowPassScheduleAhead,
} from '@/features/scarces/show-pass-ahead';
import { TicketShowPassSheet } from '@/features/scarces/ticket-show-pass-sheet';

type ScheduleState = ShowPassScheduleAhead & { key: string };

/**
 * Show pass over the page that opened it (Collectibles, Market).
 * Closing returns to that page. Prefetch while the holding is on screen;
 * open paints schedule from that cache — the sheet does not wait on it.
 * Art and name are the held edition's, as the row painted them; the drop's
 * only fill in when the holding has none, so the first frame never swaps.
 */
export function OwnedShowPassSheet({
  open,
  onClose,
  title,
  cover = null,
  collectionId,
  tokenId,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  cover?: string | null;
  collectionId: string;
  tokenId: string;
}) {
  const id = collectionId.trim();
  const peeked = peekShowPassSchedule(id);
  const [fetched, setFetched] = useState<ScheduleState | null>(null);
  const facts =
    fetched?.key === id ? fetched : peeked ? { key: id, ...peeked } : null;

  useEffect(() => {
    if (!id || !tokenId.trim()) return;
    let cancelled = false;
    void prefetchShowPass({
      collectionId: id,
      tokenId,
      revalidateStatus: open,
    }).then((ahead) => {
      if (cancelled || !ahead.schedule) return;
      setFetched({ key: id, ...ahead.schedule });
    });
    return () => {
      cancelled = true;
    };
  }, [id, open, tokenId]);

  const dropCover = facts
    ? editionCoverUrl(
        {
          collectionId: id,
          mediaUrl: facts.cover,
          isVariations: facts.isVariations,
          variationMediaTemplate: facts.variationMediaTemplate,
        },
        tokenId
      )
    : null;

  return (
    <TicketShowPassSheet
      open={open}
      onClose={onClose}
      title={title.trim() || facts?.title || ''}
      cover={cover?.trim() || dropCover}
      collectionId={id}
      tokenId={tokenId}
      eventEndsAtMs={facts?.eventEndsAtMs ?? null}
      whenLabel={facts?.when ?? null}
      placeLabel={facts?.place ?? null}
      voice={facts ? passStaffVoice(facts.kind) : undefined}
    />
  );
}
