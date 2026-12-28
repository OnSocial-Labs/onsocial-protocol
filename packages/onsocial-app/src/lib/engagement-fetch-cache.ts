import type { OnSocial } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import type { ViewerOverlayTarget } from '@/lib/viewer-overlay-cache';

export type EngagementFetch = {
  threadsOk: boolean;
  reactionsOk: boolean;
  amplifyOk: boolean;
  savesOk: boolean;
  repostsOk: boolean;
  counts: {
    replyCount: number;
    quoteCount: number;
    repostCount: number;
  } | null;
  reactionTotal?: number;
  viewerReacted: boolean;
  amplifyCount?: number;
  viewerAmplified?: boolean;
  viewerSaved: boolean;
  viewerReposted: boolean;
  viewerRepostId: string | null;
  viewerRepostGroupId: string | null;
};

const fetches = createAppCache<EngagementFetch>({
  name: 'engagement-fetch',
  max: 600,
  ttlMs: 30_000,
  viewer: true,
});

const fetchKey = (viewer: string | null, key: string) =>
  `${viewer ?? ''}\n${key}`;

/** A viewer's own action makes the remembered counts out of date. */
export function forgetEngagementFetch(key: string): void {
  const suffix = `\n${key}`;
  for (const stored of fetches.keys()) {
    if (stored.endsWith(suffix)) fetches.delete(stored);
  }
}

/**
 * Counts and viewer colour for posts, batched once. Screens asking for the
 * same post share the read; a partial read is returned but not kept.
 */
export async function loadEngagementFetches(
  os: OnSocial,
  viewer: string | null,
  targets: readonly ViewerOverlayTarget[]
): Promise<Record<string, EngagementFetch>> {
  const byKey = new Map(
    targets.map((target) => [fetchKey(viewer, target.key), target])
  );
  const loaded = await fetches.loadMany([...byKey.keys()], async (missing) => {
    const rows = missing.map((key) => byKey.get(key)!);
    const paths = rows.map((row) => row.path);
    const [threads, reactions, amplify, saves, reposts] =
      await Promise.allSettled([
        os.query.threads.countsByPaths(paths),
        os.query.reactions.statesForPosts(
          rows.map((row) => ({ owner: row.owner, postId: row.postId })),
          viewer ? { viewer } : {}
        ),
        os.query.socialSpend.amplifyCountsForPostPaths(
          paths,
          viewer ? { viewer } : {}
        ),
        viewer ? os.query.saves.forPaths(viewer, paths) : Promise.resolve([]),
        viewer
          ? os.query.threads.viewerReposts(viewer, paths)
          : Promise.resolve([]),
      ]);
    const threadCounts = threads.status === 'fulfilled' ? threads.value : {};
    const reactionStates =
      reactions.status === 'fulfilled' ? reactions.value : {};
    const amplifyCounts = amplify.status === 'fulfilled' ? amplify.value : {};
    const saved = new Set(
      (saves.status === 'fulfilled' ? saves.value : []).map(
        (row) => row.contentPath
      )
    );
    const reposted = new Map(
      (reposts.status === 'fulfilled' ? reposts.value : []).map((row) => [
        row.refPath,
        row,
      ])
    );
    const lanes = {
      threadsOk: threads.status === 'fulfilled',
      reactionsOk: reactions.status === 'fulfilled',
      amplifyOk: amplify.status === 'fulfilled',
      savesOk: saves.status === 'fulfilled',
      repostsOk: reposts.status === 'fulfilled',
    };
    const out: Record<string, EngagementFetch> = {};
    for (const key of missing) {
      const row = byKey.get(key)!;
      const counts = threadCounts[row.path];
      const reaction = reactionStates[`${row.owner}:${row.postId}`];
      const amp = amplifyCounts[row.path];
      const repost = reposted.get(row.path);
      const value: EngagementFetch = {
        ...lanes,
        counts: counts
          ? {
              replyCount: counts.replyCount,
              quoteCount: counts.quoteCount,
              repostCount: counts.repostCount,
            }
          : null,
        reactionTotal: reaction?.counts.total,
        viewerReacted: (reaction?.viewerReacted.length ?? 0) > 0,
        amplifyCount: amp?.amplifyCount,
        viewerAmplified: amp?.viewerAmplified,
        viewerSaved: saved.has(row.path),
        viewerReposted: Boolean(repost),
        viewerRepostId: repost?.repostId ?? null,
        viewerRepostGroupId: repost?.groupId ?? null,
      };
      out[key] = value;
    }
    return out;
  });
  const result: Record<string, EngagementFetch> = {};
  for (const [key, target] of byKey) {
    const value = loaded[key];
    if (!value) continue;
    result[target.key] = value;
    const complete =
      value.threadsOk &&
      value.reactionsOk &&
      value.amplifyOk &&
      value.savesOk &&
      value.repostsOk;
    if (!complete && fetches.peek(key) === value) fetches.delete(key);
  }
  return result;
}
