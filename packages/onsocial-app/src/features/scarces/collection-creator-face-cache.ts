import type { CollectionCreatorFace } from '@/features/scarces/collection-creator-face';
import { createAppCache } from '@/lib/app-cache';

/** Soft-nav drop opens remember list/feed creator chrome for frame 1. */
const COLLECTION_CREATOR_FACE_LIMIT = 48;

const faces = createAppCache<CollectionCreatorFace>({
  name: 'collection-creator-faces',
  max: COLLECTION_CREATOR_FACE_LIMIT,
});

export function rememberCollectionCreatorFace(
  collectionId: string,
  face: CollectionCreatorFace | null | undefined
): void {
  const id = collectionId.trim();
  if (!id || !face) return;
  if (!face.displayName?.trim() && !face.avatarUrl?.trim()) return;
  faces.set(id, face);
}

/** Read without bumping LRU. */
export function readCollectionCreatorFace(
  collectionId: string
): CollectionCreatorFace | null {
  const id = collectionId.trim();
  if (!id) return null;
  return faces.peek(id) ?? null;
}

/** Test helper — empty the cache between cases. */
export function clearCollectionCreatorFaceCache(): void {
  faces.clear();
}
