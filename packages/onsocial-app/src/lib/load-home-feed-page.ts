import type { Paginated, PostRow } from '@onsocial/sdk';
import type { HomeFeedSort } from '@/features/home/home-feed-sort';
import {
  countVisibleHomeFeedCards,
  fillVisibleFeedPage,
} from '@/features/home/home-feed-visible';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import {
  hydrateScarceEmbedsForPosts,
  loadPostEngagementMap,
  type PostEngagementMap,
  type PostScarceEmbedMap,
} from '@/lib/feed-paint-hydrate';
import { resolveDaoMembershipsForAccounts } from '@/lib/fetch-page-drawer-meta';
import {
  feedAuthorIds,
  FEED_REVEAL_BUDGET_MS,
  quotedSeedFromFeedRows,
  seedDaoMembershipMisses,
  loadFeedPollTallies,
  loadFeedQuotes,
  settleFeedSidePaint,
  type FeedQuoteSeed,
} from '@/lib/prepare-feed-paint';
import type { PollTally } from '@/lib/poll-votes';
import type { ProtocolDaoMemberships } from '@/lib/protocol-dao-memberships';

const HOME_FEED_PAGE_SIZE = 24;

export type HomeFeedPaint = {
  page: Paginated<PostRow>;
  engagement: PostEngagementMap;
  scarceEmbeds: PostScarceEmbedMap;
  quoted: FeedQuoteSeed;
  tallies: Record<string, PollTally>;
  memberships: Record<string, ProtocolDaoMemberships>;
};

/** Public/recent home feed shell + engagement/scarce paint for SSR. */
export async function loadHomeFeedPage(opts?: {
  sort?: HomeFeedSort;
  offset?: number;
  limit?: number;
}): Promise<HomeFeedPaint | null> {
  if (
    process.env.E2E_GRAPH_STUBS === '1' &&
    process.env.E2E_HOME_SSR_MISS === '1'
  ) {
    return null;
  }

  try {
    const os = createServerOnSocialClient();
    const sort = opts?.sort ?? 'hot';
    const limit = opts?.limit ?? HOME_FEED_PAGE_SIZE;
    // Same visible-card walk as the client page. A raw first window can
    // paint a self-reply, then hide it when the next page brings the parent.
    const page = await fillVisibleFeedPage({
      cursor: { offset: opts?.offset ?? 0 },
      limit,
      fetchPage: (cursor, pageLimit) =>
        os.query.feed.recent({
          limit: pageLimit,
          offset: cursor.offset,
          beforeBlockHeight: cursor.beforeBlockHeight,
          beforeHeat: cursor.beforeEventHeat,
          beforePostKey: cursor.beforeEventKey,
          sort,
        }),
      visibleCount: (posts) => countVisibleHomeFeedCards(posts),
    });
    const items = page.items ?? [];
    const authorIds = feedAuthorIds(items, {});
    const quotedFromRows = quotedSeedFromFeedRows(items);
    const [engagement, scarceEmbeds, prepared] = await Promise.all([
      loadPostEngagementMap(os, items),
      hydrateScarceEmbedsForPosts(os, items),
      settleFeedSidePaint({
        quotes: quotedFromRows
          ? Promise.resolve(quotedFromRows)
          : loadFeedQuotes(items, os),
        tallies: loadFeedPollTallies(items, os),
        memberships: resolveDaoMembershipsForAccounts(authorIds),
        capMs: FEED_REVEAL_BUDGET_MS,
      }),
    ]);
    return {
      page,
      engagement,
      scarceEmbeds,
      quoted: prepared.quoted,
      tallies: prepared.tallies,
      memberships: seedDaoMembershipMisses(authorIds, prepared.memberships),
    };
  } catch {
    return null;
  }
}
