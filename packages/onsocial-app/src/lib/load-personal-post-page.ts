import { cache } from 'react';
import type {
  OnSocial,
  PostRow,
  ThreadNode,
  ThreadPageCursor,
} from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { fetchPersonalPost } from '@/lib/fetch-personal-post';
import {
  hydrateQuotedFeedPaint,
  hydrateScarceEmbedsForPosts,
  loadPostEngagementMap,
  type PostEngagementMap,
  type PostScarceEmbedMap,
} from '@/lib/feed-paint-hydrate';
import { resolveDaoMembershipsForAccounts } from '@/lib/fetch-page-drawer-meta';
import {
  feedAuthorIds,
  FEED_REVEAL_BUDGET_MS,
  loadFeedPollTallies,
  loadFeedQuotes,
  quotedSeedFromFeedRows,
  settleFeedSidePaint,
  type FeedSidePaint,
} from '@/lib/prepare-feed-paint';
import {
  flattenThreadTree,
  hydrateThreadRows,
  loadThreadWithRoot,
  threadPageData,
} from '@/lib/thread-page';

export interface PersonalPostPageData {
  root: PostRow;
  replies: PostRow[];
  quotes: PostRow[];
  replyTree: ThreadNode[];
  hasMoreReplies: boolean;
  /**
   * False when the reply read failed, so the client retries.
   * Absent on a feed-row seed.
   */
  directRepliesResolved?: boolean;
  /** True when `replyTree` carries its nested lines. */
  treeResolved?: boolean;
  /** Where the next reply page starts. */
  replyCursor?: ThreadPageCursor | null;
  /** Viewer whose nested replies came with the page. */
  replyViewer?: string | null;
  /** The first page came from the older reads, so later pages stay there. */
  legacyReplies?: boolean;
  /** Parent posts, root first. */
  ancestors?: PostRow[];
  /** Quotes, poll tallies and DAO roles for the first paint. */
  paint?: FeedSidePaint;
  engagement?: PostEngagementMap;
  scarceEmbeds?: PostScarceEmbedMap;
}

/** Permalink SSR: the post, its first reply page, and that page's paint. */
export async function loadThreadPageData(
  os: OnSocial,
  rootPath: string,
  fetchRoot: () => Promise<PostRow | null>
): Promise<PersonalPostPageData | null> {
  const { root, page } = await loadThreadWithRoot(os, rootPath, fetchRoot);
  if (!root) return null;
  const data = threadPageData(root, page);
  const posts = [
    root,
    ...(data.ancestors ?? []),
    ...flattenThreadTree(data.replyTree),
  ];
  const quotedFromRows = quotedSeedFromFeedRows(posts);
  const [engagement, scarceEmbeds, paint] = await Promise.all([
    loadPostEngagementMap(os, posts),
    hydrateScarceEmbedsForPosts(os, posts),
    settleFeedSidePaint({
      capMs: FEED_REVEAL_BUDGET_MS,
      quotes: quotedFromRows
        ? Promise.resolve(quotedFromRows)
        : loadFeedQuotes(posts, os),
      tallies: loadFeedPollTallies(posts, os),
      memberships: resolveDaoMembershipsForAccounts(
        feedAuthorIds(posts, quotedFromRows ?? {})
      ),
    }).catch(() => undefined),
  ]);
  if (!paint) {
    return { ...data, engagement, scarceEmbeds };
  }
  const quotedPaint = await hydrateQuotedFeedPaint(paint.quoted, os);
  return {
    ...data,
    engagement,
    scarceEmbeds: { ...scarceEmbeds, ...quotedPaint.scarceEmbeds },
    paint: {
      ...paint,
      tallies: { ...paint.tallies, ...quotedPaint.tallies },
    },
  };
}

/** Permalink SSR — the post and its first reply page. */
export const loadPersonalPostPageData = cache(
  async (
    accountId: string,
    postId: string
  ): Promise<PersonalPostPageData | null> => {
    const id = accountId.trim().toLowerCase();
    const post = postId.trim();
    if (!id || !post) return null;
    try {
      const os = createServerOnSocialClient();
      return await loadThreadPageData(os, `${id}/post/${post}`, async () => {
        const root = await fetchPersonalPost({ author: id, postId: post }, os);
        return root ? ((await hydrateThreadRows(os, [root]))[0] ?? root) : null;
      });
    } catch {
      return null;
    }
  }
);
