import type { OnSocial } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';

export type CollectionActivityEvents = Awaited<
  ReturnType<OnSocial['query']['scarces']['collection']>
>;

const activity = createAppCache<CollectionActivityEvents>({
  name: 'collection-activity',
  max: 20,
  ttlMs: 30_000,
});

export function peekCollectionActivity(
  collectionId: string
): CollectionActivityEvents | undefined {
  return activity.peek(collectionId.trim());
}

/** Drop activity events. `fresh` re-reads; otherwise a recent read is reused. */
export function loadCollectionActivity(
  collectionId: string,
  fresh = false
): Promise<CollectionActivityEvents> {
  const id = collectionId.trim();
  const cached = fresh ? undefined : activity.get(id);
  if (cached) return Promise.resolve(cached);
  return activity.load(id, () =>
    createReadOnlyOnSocialClient().query.scarces.collection(id, { limit: 48 })
  );
}

export function forgetCollectionActivity(collectionId: string): void {
  activity.delete(collectionId.trim());
}

export function clearCollectionActivityCache(): void {
  activity.clear();
}
