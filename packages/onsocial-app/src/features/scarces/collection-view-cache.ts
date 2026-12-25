import type { CollectionView } from '@/features/scarces/collections-data';
import { createAppCache } from '@/lib/app-cache';

/** Full catalog views — feed cards and list opens share one seed. */
const COLLECTION_VIEW_LIMIT = 48;

const views = createAppCache<CollectionView>({
  name: 'collection-views',
  max: COLLECTION_VIEW_LIMIT,
});

/** Remember a full drop view (Drops `item.view` equivalent). */
export function rememberCollectionView(
  view: CollectionView | null | undefined
): void {
  const id = view?.collectionId?.trim();
  if (!id || !view) return;
  views.set(id, view);
}

/** True when a full view is cached — does not bump LRU. */
export function hasCollectionView(collectionId: string): boolean {
  const id = collectionId.trim();
  return Boolean(id && views.has(id));
}

/** Read a remembered view without bumping LRU (resolve / loading / panel init). */
export function readCollectionView(
  collectionId: string
): CollectionView | null {
  const id = collectionId.trim();
  if (!id) return null;
  return views.peek(id) ?? null;
}

/** Test helper — empty the cache between cases. */
export function clearCollectionViewCache(): void {
  views.clear();
}
