import {
  fetchCollectionsByCreatorPage,
  type CollectionView,
} from '@/features/scarces/collections-data';
import {
  mergePinnedBookChoices,
  pinnedBookChoicesFromViews,
  type PinnedBookChoice,
} from '@/lib/pinned-book-choices';
import { pinnedCatalogViewsForIds } from '@/lib/pinned-song-catalog';
import {
  heldCollectionId,
  loadHeldCollectionIds,
  mergePinnedSongChoices,
  pinnedSongChoicesFromViews,
  type PinnedSongCatalogView,
  type PinnedSongChoice,
} from '@/lib/pinned-song-choices';

const CREATOR_PAGE_SIZE = 80;
const CREATOR_MAX = 2000;
const HELD_PAGE_SIZE = 100;
const HELD_MAX_TOKENS = 2000;

export function catalogViewFromCollection(
  view: CollectionView
): PinnedSongCatalogView {
  return {
    collectionId: view.collectionId,
    title: view.title,
    kind: view.kind,
    playables: view.playables,
    creatorId: view.creatorId,
    mediaUrl: view.mediaUrl,
    writingFormat: view.writingFormat,
    readables: view.readables,
    writingManifestCid: view.writingManifestCid,
    bookPdf: view.bookPdf,
  };
}

async function readOnlyClient() {
  const { createReadOnlyOnSocialClient } = await import(
    '@/lib/create-readonly-onsocial-client'
  );
  return createReadOnlyOnSocialClient();
}

async function loadCreatorCatalogViews(
  accountId: string
): Promise<PinnedSongCatalogView[]> {
  const views: PinnedSongCatalogView[] = [];
  let offset = 0;
  while (offset < CREATOR_MAX) {
    const page = await fetchCollectionsByCreatorPage(accountId, {
      offset,
      limit: CREATOR_PAGE_SIZE,
    }).catch(() => ({ views: [] as CollectionView[], fetched: 0 }));
    for (const view of page.views) {
      views.push(catalogViewFromCollection(view));
    }
    if (page.fetched < CREATOR_PAGE_SIZE) break;
    offset += CREATOR_PAGE_SIZE;
  }
  return views;
}

/** Songs and books this account published or holds — one creator walk, one vault walk. */
export async function loadPortfolioPinChoices(accountId: string): Promise<{
  songs: PinnedSongChoice[];
  books: PinnedBookChoice[];
}> {
  const account = accountId.trim();
  if (!account) return { songs: [], books: [] };
  const client = await readOnlyClient();

  const [releasedViews, heldIds] = await Promise.all([
    loadCreatorCatalogViews(account),
    loadHeldCollectionIds(
      async (offset, limit) => {
        const page = await client.query.scarces.ownedBy(account, {
          offset,
          limit,
        });
        return {
          ids: page.items.map((row) => heldCollectionId(row)),
          fetched: page.items.length,
        };
      },
      { pageSize: HELD_PAGE_SIZE, max: HELD_MAX_TOKENS }
    ).catch(() => [] as string[]),
  ]);

  const releasedSongs = pinnedSongChoicesFromViews(releasedViews);
  const releasedBooks = pinnedBookChoicesFromViews(releasedViews);
  const releasedIds = new Set([
    ...releasedSongs.map((choice) => choice.id),
    ...releasedBooks.map((choice) => choice.id),
  ]);
  const heldViews = await pinnedCatalogViewsForIds(
    heldIds.filter((id) => !releasedIds.has(id))
  );

  return {
    songs: mergePinnedSongChoices(
      releasedSongs,
      pinnedSongChoicesFromViews(heldViews, 'collected')
    ),
    books: mergePinnedBookChoices(
      releasedBooks,
      pinnedBookChoicesFromViews(heldViews, 'collected')
    ),
  };
}
