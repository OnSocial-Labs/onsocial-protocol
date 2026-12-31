'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { PlayFillIcon } from '@onsocial/ui';
import { useCollectiblesNowPlayingOptional } from '@/contexts/collectibles-now-playing-context';
import {
  fetchCollectionPreferIndexer,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { isAudioMediumKind } from '@/features/market/market-medium';
import {
  readCollectionView,
  rememberCollectionView,
} from '@/features/scarces/collection-view-cache';
import { usePinnedDropHold } from '@/lib/portfolio-pin-hold';
import {
  portfolioSongMarkVisible,
  portfolioSongPinEligible,
} from '@/lib/portfolio-song-mark';

const PortfolioSongMarkContext = createContext<{
  collectionId: string | null;
  pageAccountId: string;
  songStart: number | null;
  initialView: CollectionView | null;
  initialHoldsCopy: boolean | null;
}>({
  collectionId: null,
  pageAccountId: '',
  songStart: null,
  initialView: null,
  initialHoldsCopy: null,
});

export function PortfolioSongMarkProvider({
  collectionId,
  pageAccountId,
  songStart = null,
  initialView = null,
  initialHoldsCopy = null,
  children,
}: {
  collectionId: string | null;
  pageAccountId: string;
  songStart?: number | null;
  initialView?: CollectionView | null;
  initialHoldsCopy?: boolean | null;
  children: ReactNode;
}) {
  return (
    <PortfolioSongMarkContext.Provider
      value={{
        collectionId,
        pageAccountId,
        songStart,
        initialView,
        initialHoldsCopy,
      }}
    >
      {children}
    </PortfolioSongMarkContext.Provider>
  );
}

export type PortfolioSongMarkState =
  | { status: 'reserved' }
  | { status: 'ready'; title: string; play: () => void };

/** Play control beside the launcher, or null while the dock owns the song. */
export function usePortfolioSongMark(): PortfolioSongMarkState | null {
  const {
    collectionId,
    pageAccountId,
    songStart,
    initialView,
    initialHoldsCopy,
  } = useContext(PortfolioSongMarkContext);
  const nowPlaying = useCollectiblesNowPlayingOptional();
  const cachedView =
    (initialView?.collectionId === collectionId ? initialView : null) ??
    (collectionId ? readCollectionView(collectionId) : null);
  const [view, setView] = useState<CollectionView | null>(() => cachedView);
  const paintedView = view?.collectionId === collectionId ? view : cachedView;
  const holdsCopy = usePinnedDropHold({
    pageAccountId,
    collectionId,
    creatorId: paintedView?.creatorId ?? null,
    initialHoldsCopy,
  });

  useEffect(() => {
    rememberCollectionView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (!collectionId) return;
    let cancelled = false;
    void fetchCollectionPreferIndexer(collectionId)
      .then((next) => {
        if (!cancelled && next) setView(next);
      })
      .catch(() => {
        // Keep a painted Play mark. A failed refresh is not a missing pin.
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  if (!collectionId) return null;
  if (!paintedView || paintedView.collectionId !== collectionId) {
    return { status: 'reserved' };
  }
  if (
    !isAudioMediumKind(paintedView.kind) ||
    paintedView.playables.length === 0
  ) {
    return null;
  }
  if (holdsCopy == null) return { status: 'reserved' };
  if (
    !portfolioSongPinEligible({
      pageAccountId,
      creatorId: paintedView.creatorId,
      holdsCopy,
    })
  ) {
    return null;
  }
  if (
    !portfolioSongMarkVisible({
      pinnedId: paintedView.collectionId,
      sessionId: nowPlaying?.session?.collectionId ?? null,
    })
  ) {
    return null;
  }
  if (!nowPlaying) return { status: 'reserved' };

  const session = {
    collectionId: paintedView.collectionId,
    title: paintedView.title,
    poster: paintedView.mediaUrl,
    tracks: paintedView.playables,
    ...(songStart != null && songStart > 0 ? { startIndex: songStart } : {}),
  };

  return {
    status: 'ready',
    title: paintedView.title,
    play: () => {
      nowPlaying.playSession(session);
    },
  };
}

export function PortfolioSongMarkButton({
  title,
  onPlay,
}: {
  title: string;
  onPlay: () => void;
}) {
  return (
    <button
      type="button"
      className="os-dock-pill portfolio-dock-mark portfolio-song-mark"
      aria-label={`Play ${title}`}
      onClick={onPlay}
    >
      <PlayFillIcon
        className="portfolio-song-mark-icon portfolio-song-mark-icon--play"
        aria-hidden
      />
    </button>
  );
}
