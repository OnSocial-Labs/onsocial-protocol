import { fetchCollectionPreferIndexerOrThrow } from '@/features/scarces/collections-data';
import { isAudioMediumKind } from '@/features/market/market-medium';
import { accountIdsEqual } from '@/lib/account-match';
import { catalogViewFromCollection } from '@/lib/pinned-page-catalog';
import {
  pinnedBookChoicesFromViews,
  type PinnedBookChoice,
} from '@/lib/pinned-book-choices';
import { accountHoldsCollection } from '@/lib/pinned-song-catalog';
import {
  pinnedSongChoicesFromViews,
  type PinnedSongChoice,
} from '@/lib/pinned-song-choices';
import { portfolioSongPinEligible } from '@/lib/portfolio-song-mark';

export type CustomizePinKind = 'song' | 'book';

export type ResolvedCustomizePin<T> = {
  eligible: boolean;
  choice: T | null;
};

async function pinEligible(
  accountId: string,
  creatorId: string,
  collectionId: string
): Promise<boolean> {
  if (accountIdsEqual(accountId, creatorId)) return true;
  const holdsCopy = await accountHoldsCollection(accountId, collectionId);
  return portfolioSongPinEligible({
    pageAccountId: accountId,
    creatorId,
    holdsCopy,
  });
}

/** Name a saved song even when the catalog list missed it. */
export async function resolvePinnedSong(
  accountId: string,
  songId: string
): Promise<ResolvedCustomizePin<PinnedSongChoice>> {
  const view = await fetchCollectionPreferIndexerOrThrow(songId);
  if (!view || !isAudioMediumKind(view.kind) || view.playables.length === 0) {
    return { eligible: false, choice: null };
  }
  const eligible = await pinEligible(
    accountId,
    view.creatorId,
    view.collectionId
  );
  const source = accountIdsEqual(accountId, view.creatorId)
    ? 'released'
    : 'collected';
  const choice =
    pinnedSongChoicesFromViews([catalogViewFromCollection(view)], source)[0] ??
    null;
  return { eligible: eligible && Boolean(choice), choice };
}

/** Name a saved book even when the catalog list missed it. */
export async function resolvePinnedBook(
  accountId: string,
  bookId: string
): Promise<ResolvedCustomizePin<PinnedBookChoice>> {
  const view = await fetchCollectionPreferIndexerOrThrow(bookId);
  if (!view) return { eligible: false, choice: null };
  const eligible = await pinEligible(
    accountId,
    view.creatorId,
    view.collectionId
  );
  const source = accountIdsEqual(accountId, view.creatorId)
    ? 'released'
    : 'collected';
  const choice =
    pinnedBookChoicesFromViews([catalogViewFromCollection(view)], source)[0] ??
    null;
  return { eligible: eligible && Boolean(choice), choice };
}
