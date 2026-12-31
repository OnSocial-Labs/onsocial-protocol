import type { CollectionView } from '@/features/scarces/collections-data';
import { accountIdsEqual } from '@/lib/account-match';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';

/** Indexer hold for a pinned drop on the first HTML. Unknown stays null. */
export async function loadPinnedDropHoldServer(
  pageAccountId: string,
  view: CollectionView | null
): Promise<boolean | null> {
  const page = pageAccountId.trim();
  if (!page || !view) return null;
  if (accountIdsEqual(page, view.creatorId)) return true;
  try {
    const os = createServerOnSocialClient();
    const owned = await os.query.scarces.ownedBy(page, {
      collectionId: view.collectionId,
      limit: 1,
    });
    return owned.items.length > 0;
  } catch {
    return null;
  }
}
