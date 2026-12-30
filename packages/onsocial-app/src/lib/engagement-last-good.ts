import { createAppCache } from '@/lib/app-cache';
import type { PostEngagement } from '@/lib/post-engagement-model';

/**
 * Last painted engagement that survives feed-window prune. Viewer-keyed so a
 * wallet switch cannot paint the previous account's colour from this store.
 */
export const ENGAGEMENT_LAST_GOOD_MAX = 600;

const lastGood = createAppCache<PostEngagement>({
  name: 'engagement-last-good',
  max: ENGAGEMENT_LAST_GOOD_MAX,
  idleMs: null,
  viewer: true,
});

function lastGoodKey(viewer: string | null, key: string): string {
  return `${viewer ?? ''}\n${key}`;
}

export function readEngagementLastGood(
  viewer: string | null,
  key: string
): PostEngagement | undefined {
  return lastGood.get(lastGoodKey(viewer, key));
}

export function writeEngagementLastGood(
  viewer: string | null,
  key: string,
  row: PostEngagement
): void {
  lastGood.set(lastGoodKey(viewer, key), row);
}

export function snapshotEngagementLastGood(
  viewer: string | null,
  keys: Iterable<string>
): Map<string, PostEngagement> {
  const map = new Map<string, PostEngagement>();
  for (const key of keys) {
    const row = readEngagementLastGood(viewer, key);
    if (row) map.set(key, row);
  }
  return map;
}

export function clearEngagementLastGoodForTests(): void {
  lastGood.clear();
}
