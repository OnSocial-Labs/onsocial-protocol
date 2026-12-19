'use client';

import { useEffect, useState } from 'react';
import { loadPortfolioPinChoices } from '@/lib/pinned-page-catalog';
import type { PinnedBookChoice } from '@/lib/pinned-book-choices';
import type { PinnedSongChoice } from '@/lib/pinned-song-choices';
import {
  resolvePinnedBook,
  resolvePinnedSong,
} from '@/lib/resolve-customize-pin';

export function usePortfolioPinChoices(
  accountId: string,
  enabled: boolean
): {
  songs: PinnedSongChoice[];
  books: PinnedBookChoice[];
  ready: boolean;
} {
  const [songs, setSongs] = useState<PinnedSongChoice[]>([]);
  const [books, setBooks] = useState<PinnedBookChoice[]>([]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setSongs([]);
      setBooks([]);
      setReady(false);
      return;
    }

    let cancelled = false;
    setReady(false);
    void loadPortfolioPinChoices(accountId)
      .then((next) => {
        if (cancelled) return;
        setSongs(next.songs);
        setBooks(next.books);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, enabled]);

  return { songs, books, ready };
}

export function useResolvedCustomizePin<T>(
  accountId: string,
  pinnedId: string | null,
  resolve: (
    accountId: string,
    pinnedId: string
  ) => Promise<{ eligible: boolean; choice: T | null }>
): {
  eligible: boolean | null;
  choice: T | null;
} {
  const [eligible, setEligible] = useState<boolean | null>(
    pinnedId ? null : false
  );
  const [choice, setChoice] = useState<T | null>(null);

  useEffect(() => {
    if (!pinnedId) {
      setEligible(false);
      setChoice(null);
      return;
    }

    let cancelled = false;
    setEligible(null);
    setChoice(null);
    void resolve(accountId, pinnedId)
      .then((next) => {
        if (cancelled) return;
        setEligible(next.eligible);
        setChoice(next.choice);
      })
      .catch(() => {
        if (cancelled) return;
        // Lookup failed — keep the pin pending. Do not treat it as gone.
        setEligible(null);
        setChoice(null);
      });
    return () => {
      cancelled = true;
    };
  }, [accountId, pinnedId, resolve]);

  return { eligible, choice };
}

export function useResolvedPinnedSong(
  accountId: string,
  songId: string | null
) {
  return useResolvedCustomizePin(accountId, songId, resolvePinnedSong);
}

export function useResolvedPinnedBook(
  accountId: string,
  bookId: string | null
) {
  return useResolvedCustomizePin(accountId, bookId, resolvePinnedBook);
}
