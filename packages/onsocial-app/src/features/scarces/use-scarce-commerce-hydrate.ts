'use client';

import { useMemo } from 'react';
import {
  fetchScarceListingMeta,
  fetchScarceMintSummary,
  type ScarcePlayableMedia,
} from '@/features/market/market-listings';
import {
  fetchCollectionPreferIndexer,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { fetchScarceRoyaltyMap } from '@/features/scarces/scarce-royalty-fetch';
import { useKeyedLoad } from '@/hooks/use-keyed-load';

export type ScarceCommerceEvent = Pick<
  CollectionView,
  | 'eventStartsAtMs'
  | 'eventEndsAtMs'
  | 'eventStartsAtPreviousMs'
  | 'eventEndsAtPreviousMs'
  | 'place'
  | 'placeName'
  | 'accessEndsAtMs'
  | 'kind'
> & { description: string | null };

/** Drop read behind a buy / bid / sell sheet — maker and ticket event. */
export function useScarceCollectionHydrate(
  collectionId: string | null | undefined,
  needArtist: boolean
): {
  artistId: string | null;
  artistSettled: boolean;
  event: ScarceCommerceEvent | null;
} {
  const { value: view, settled } = useKeyedLoad(
    collectionId?.trim() || null,
    fetchCollectionPreferIndexer
  );
  const event = useMemo(
    (): ScarceCommerceEvent | null =>
      view
        ? {
            eventStartsAtMs: view.eventStartsAtMs,
            eventEndsAtMs: view.eventEndsAtMs,
            eventStartsAtPreviousMs: view.eventStartsAtPreviousMs,
            eventEndsAtPreviousMs: view.eventEndsAtPreviousMs,
            place: view.place,
            placeName: view.placeName,
            accessEndsAtMs: view.accessEndsAtMs,
            kind: view.kind,
            description: view.description?.trim() || null,
          }
        : null,
    [view]
  );
  return {
    artistId: needArtist ? view?.creatorId?.trim() || null : null,
    artistSettled: !needArtist || settled,
    event,
  };
}

/** Story, cover, and players the listing row left out. */
export function useScarceListingStory(opts: {
  listingId?: string | null;
  tokenId?: string | null;
  known: {
    description?: string | null;
    mediaUrl?: string | null;
    sourcePostPath?: string | null;
    playable?: ScarcePlayableMedia | null;
    playables?: ScarcePlayableMedia[] | null;
  };
}): {
  description: string | null;
  mediaUrl: string | null;
  sourcePostPath: string | null;
  playable: ScarcePlayableMedia | null;
  playables: ScarcePlayableMedia[] | null;
  settled: boolean;
} {
  const { known } = opts;
  const needsDescription = !known.description?.trim();
  const needsMedia = !known.mediaUrl?.trim();
  const needsSource = !known.sourcePostPath?.trim();
  const needsPlayable = !known.playable;
  const needsPlayables = !known.playables?.length;
  const listingId = opts.listingId?.trim() || '';
  const tokenId = opts.tokenId?.trim() || '';
  const needsAny =
    needsDescription ||
    needsMedia ||
    needsSource ||
    needsPlayable ||
    needsPlayables;
  const { value: meta, settled } = useKeyedLoad(
    needsAny && (listingId || tokenId) ? `${listingId}|${tokenId}` : null,
    () => fetchScarceListingMeta({ listingId, tokenId })
  );
  return {
    description: needsDescription ? meta?.description || null : null,
    mediaUrl: needsMedia ? meta?.mediaUrl || null : null,
    sourcePostPath: needsSource ? meta?.sourcePostPath || null : null,
    playable: needsPlayable ? (meta?.playable ?? null) : null,
    playables:
      needsPlayables && meta?.playables?.length ? meta.playables : null,
    settled,
  };
}

/** First mint time and price. `null` token skips the read. */
export function useScarceMintSummary(tokenId: string | null): {
  mintedAtMs: number | null;
  mintPriceNear: string | null;
  settled: boolean;
} {
  const { value, settled } = useKeyedLoad(
    tokenId?.trim() || null,
    fetchScarceMintSummary
  );
  return {
    mintedAtMs: value?.mintedAtMs ?? null,
    mintPriceNear: value?.mintPriceNear ?? null,
    settled,
  };
}

/** Royalty split. `null` skips the read. */
export function useScarceRoyalty(
  ids: {
    collectionId?: string | null;
    listingId?: string | null;
    tokenId?: string | null;
  } | null
): { royalty: Record<string, number> | null; settled: boolean } {
  const collectionId = ids?.collectionId?.trim() || '';
  const listingId = ids?.listingId?.trim() || '';
  const tokenId = ids?.tokenId?.trim() || '';
  const { value, settled } = useKeyedLoad(
    ids ? `${collectionId}|${listingId}|${tokenId}` : null,
    () => fetchScarceRoyaltyMap({ collectionId, listingId, tokenId })
  );
  return { royalty: value ?? null, settled };
}
