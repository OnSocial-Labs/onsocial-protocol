'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { BookTextFillIcon } from '@onsocial/ui';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import {
  fetchCollectionPreferIndexer,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { pinnedBookMarkFormat } from '@/lib/pinned-book-choices';
import {
  readCollectionView,
  rememberCollectionView,
} from '@/features/scarces/collection-view-cache';
import { usePinnedDropHold } from '@/lib/portfolio-pin-hold';
import { portfolioSongPinEligible } from '@/lib/portfolio-song-mark';
import {
  PortfolioBookSheet,
  type PortfolioBookMarkModel,
} from '@/components/portfolio/portfolio-book-sheet';

const PortfolioBookMarkContext = createContext<{
  collectionId: string | null;
  pageAccountId: string;
  initialView: CollectionView | null;
  initialHoldsCopy: boolean | null;
}>({
  collectionId: null,
  pageAccountId: '',
  initialView: null,
  initialHoldsCopy: null,
});

export function PortfolioBookMarkProvider({
  collectionId,
  pageAccountId,
  initialView = null,
  initialHoldsCopy = null,
  children,
}: {
  collectionId: string | null;
  pageAccountId: string;
  initialView?: CollectionView | null;
  initialHoldsCopy?: boolean | null;
  children: ReactNode;
}) {
  return (
    <PortfolioBookMarkContext.Provider
      value={{ collectionId, pageAccountId, initialView, initialHoldsCopy }}
    >
      {children}
    </PortfolioBookMarkContext.Provider>
  );
}

export type PortfolioBookMarkState =
  | { status: 'reserved' }
  | { status: 'ready'; book: PortfolioBookMarkModel };

/** Book or issue beside the launcher. Independent of the song dock. */
export function usePortfolioBookMark(): PortfolioBookMarkState | null {
  const { collectionId, pageAccountId, initialView, initialHoldsCopy } =
    useContext(PortfolioBookMarkContext);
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
        // Keep a painted book mark. A failed refresh is not a missing pin.
      });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  if (!collectionId) return null;
  if (!paintedView || paintedView.collectionId !== collectionId) {
    return { status: 'reserved' };
  }
  if (!pinnedBookMarkFormat(paintedView)) return null;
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

  return {
    status: 'ready',
    book: {
      collectionId: paintedView.collectionId,
      title: paintedView.title,
      cover: paintedView.mediaUrl,
      creatorId: paintedView.creatorId,
      readables: paintedView.readables,
      bookPdf: paintedView.bookPdf,
      writingFormat: paintedView.writingFormat,
      textAlign: paintedView.textAlign ?? null,
      createdAtMs: paintedView.createdAtMs,
    },
  };
}

/** Glyph opens the hug drawer. Read on that drawer opens the place-stack reader. */
export function PortfolioBookMark({ book }: { book: PortfolioBookMarkModel }) {
  const { accountId } = useAppWallet();
  const { openRead } = usePostThreadLayer();
  const [sheetOpen, setSheetOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="os-dock-pill portfolio-dock-mark portfolio-book-mark"
        aria-label={`Open ${book.title}`}
        aria-haspopup="dialog"
        aria-expanded={sheetOpen}
        onClick={() => setSheetOpen(true)}
      >
        <BookTextFillIcon className="portfolio-book-mark-icon" aria-hidden />
      </button>
      <PortfolioBookSheet
        open={sheetOpen}
        book={book}
        onClose={() => setSheetOpen(false)}
        onRead={() => {
          setSheetOpen(false);
          const seed = seedCollectionViewFromPeek({
            collectionId: book.collectionId,
            title: book.title,
            coverUrl: book.cover,
            creatorId: book.creatorId,
            kind: 'writing',
          });
          if (!seed) return;
          openRead({
            view: {
              ...seed,
              creatorId: book.creatorId,
              readables: book.readables,
              bookPdf: book.bookPdf,
              writingFormat: book.writingFormat,
              textAlign: book.textAlign ?? null,
              createdAtMs: book.createdAtMs,
            },
            cover: book.cover,
            accountId,
            historyHref: `${window.location.pathname}${window.location.search}`,
          });
        }}
      />
    </>
  );
}
