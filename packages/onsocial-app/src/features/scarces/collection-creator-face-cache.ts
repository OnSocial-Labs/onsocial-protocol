import type { CollectionCreatorFace } from '@/features/scarces/collection-creator-face';
import { withCollectionCreatorEntityFace } from '@/features/scarces/collection-creator-face';
import { createAppCache } from '@/lib/app-cache';

/** Soft-nav drop opens remember list/feed creator chrome for frame 1. */
const COLLECTION_CREATOR_FACE_LIMIT = 48;

type CachedCreatorFace = CollectionCreatorFace & { creatorId: string };

const faces = createAppCache<CachedCreatorFace>({
  name: 'collection-creator-faces',
  max: COLLECTION_CREATOR_FACE_LIMIT,
});

export function rememberCollectionCreatorFace(
  collectionId: string,
  face: CollectionCreatorFace | null | undefined,
  creatorId?: string | null
): void {
  const id = collectionId.trim();
  if (!id || !face) return;
  if (!face.displayName?.trim() && !face.avatarUrl?.trim()) return;
  faces.set(id, {
    displayName: face.displayName,
    avatarUrl: face.avatarUrl,
    creatorId: creatorId?.trim() ?? '',
  });
}

/** Read without bumping LRU. Faces carry the shared profile entity. */
export function readCollectionCreatorFace(
  collectionId: string
): CollectionCreatorFace | null {
  const id = collectionId.trim();
  if (!id) return null;
  const stored = faces.peek(id);
  if (!stored) return null;
  const face = {
    displayName: stored.displayName,
    avatarUrl: stored.avatarUrl,
  };
  if (!stored.creatorId) return face;
  return withCollectionCreatorEntityFace(stored.creatorId, face);
}

/** Test helper — empty the cache between cases. */
export function clearCollectionCreatorFaceCache(): void {
  faces.clear();
}
