import type { OnSocial } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import type { PostEngagement } from '@/lib/post-engagement-model';

export type ViewerOverlayTarget = {
  key: string;
  path: string;
  owner: string;
  postId: string;
};

export type ViewerOverlay = {
  viewerReacted: boolean;
  viewerSaved: boolean;
  viewerAmplified: boolean;
  viewerReposted: boolean;
  viewerRepostId: string | null;
  viewerRepostGroupId: string | null;
  amplifyCount?: number;
  reactionCount: number;
};

/** The viewer's own like, save, repost, and amplify on each post. */
const overlays = createAppCache<ViewerOverlay>({
  name: 'viewer-overlay',
  max: 600,
  ttlMs: 60_000,
  viewer: true,
});

const overlayKey = (viewer: string, key: string) => `${viewer}\n${key}`;

function fromEngagement(row: PostEngagement): ViewerOverlay {
  return {
    viewerReacted: row.viewerReacted,
    viewerSaved: row.viewerSaved,
    viewerAmplified: row.viewerAmplified,
    viewerReposted: row.viewerReposted,
    viewerRepostId: row.viewerRepostId,
    viewerRepostGroupId: row.viewerRepostGroupId,
    ...(row.amplifyCountReady ? { amplifyCount: row.amplifyCount } : {}),
    reactionCount: row.reactionCount,
  };
}

/** Keep a complete viewer read so the next screen does not repeat it. */
export function rememberViewerOverlays(
  viewer: string,
  rows: Record<string, PostEngagement>
): void {
  if (typeof window === 'undefined') return;
  const values: Record<string, ViewerOverlay> = {};
  for (const [key, row] of Object.entries(rows)) {
    if (row.viewerFlagsReady)
      values[overlayKey(viewer, key)] = fromEngagement(row);
  }
  overlays.setMany(values);
}

/** A viewer's own toggle replaces the remembered read. */
export function patchViewerOverlay(key: string, row: PostEngagement): void {
  if (!row.viewerFlagsReady) return;
  const suffix = `\n${key}`;
  for (const stored of overlays.keys()) {
    if (stored.endsWith(suffix)) overlays.set(stored, fromEngagement(row));
  }
}

/**
 * One batched read for posts not already read or in flight.
 * Rejects when any lane fails, so the caller can retry.
 */
export async function loadViewerOverlays(
  os: OnSocial,
  viewer: string,
  targets: readonly ViewerOverlayTarget[],
  needsAmplifyCount: (target: ViewerOverlayTarget) => boolean
): Promise<Record<string, ViewerOverlay>> {
  const byKey = new Map(
    targets.map((target) => [overlayKey(viewer, target.key), target])
  );
  const loaded = await overlays.loadMany([...byKey.keys()], async (missing) => {
    const rows = missing.map((key) => byKey.get(key)!);
    const paths = rows.map((row) => row.path);
    const countPaths = rows.filter(needsAmplifyCount).map((row) => row.path);
    const counting = new Set(countPaths);
    const colourPaths = paths.filter((path) => !counting.has(path));
    const [reactions, saves, reposts, amplifyCounts, amplifyColour] =
      await Promise.all([
        os.query.reactions.statesForPosts(
          rows.map((row) => ({ owner: row.owner, postId: row.postId })),
          { viewer }
        ),
        os.query.saves.forPaths(viewer, paths),
        os.query.threads.viewerReposts(viewer, paths),
        countPaths.length > 0
          ? os.query.socialSpend.amplifyCountsForPostPaths(countPaths, {
              viewer,
            })
          : Promise.resolve(
              {} as Record<
                string,
                { amplifyCount: number; viewerAmplified: boolean }
              >
            ),
        colourPaths.length > 0
          ? os.query.socialSpend.viewerAmplifiedForPostPaths(
              viewer,
              colourPaths
            )
          : Promise.resolve({} as Record<string, boolean>),
      ]);
    const saved = new Set(saves.map((row) => row.contentPath));
    const reposted = new Map(reposts.map((row) => [row.refPath, row]));
    const out: Record<string, ViewerOverlay> = {};
    for (const key of missing) {
      const row = byKey.get(key)!;
      const reaction = reactions[`${row.owner}:${row.postId}`];
      const repost = reposted.get(row.path);
      const amplify = counting.has(row.path) ? amplifyCounts[row.path] : null;
      out[key] = {
        viewerReacted: (reaction?.viewerReacted.length ?? 0) > 0,
        viewerSaved: saved.has(row.path),
        viewerAmplified: counting.has(row.path)
          ? Boolean(amplify?.viewerAmplified)
          : Boolean(amplifyColour[row.path]),
        viewerReposted: Boolean(repost),
        viewerRepostId: repost?.repostId ?? null,
        viewerRepostGroupId: repost?.groupId ?? null,
        ...(counting.has(row.path)
          ? { amplifyCount: amplify?.amplifyCount ?? 0 }
          : {}),
        reactionCount: reaction?.counts.total ?? 0,
      };
    }
    return out;
  });
  const result: Record<string, ViewerOverlay> = {};
  const uncounted: [string, ViewerOverlayTarget][] = [];
  for (const [key, target] of byKey) {
    const value = loaded[key];
    if (!value) throw new Error('Viewer engagement read failed');
    result[target.key] = value;
    if (value.amplifyCount == null && needsAmplifyCount(target)) {
      uncounted.push([key, target]);
    }
  }
  if (uncounted.length > 0) {
    // A remembered colour-only read still owes this caller the total.
    const totals = await os.query.socialSpend.amplifyCountsForPostPaths(
      uncounted.map(([, target]) => target.path),
      { viewer }
    );
    for (const [key, target] of uncounted) {
      const stored = overlays.peek(key);
      const current = stored ?? result[target.key]!;
      const total = totals[target.path];
      const value: ViewerOverlay = {
        ...current,
        viewerAmplified:
          current.viewerAmplified || Boolean(total?.viewerAmplified),
        amplifyCount: current.amplifyCount ?? total?.amplifyCount ?? 0,
      };
      if (stored) overlays.set(key, value);
      result[target.key] = value;
    }
  }
  return result;
}
