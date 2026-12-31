import { unstable_cache } from 'next/cache';
import type { Paginated, PostRow } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { ACTIVE_API_URL, ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { e2eGraphStubsAllowed } from '@/lib/e2e-graph-stubs';
import type { HomeFeedSort } from '@/features/home/home-feed-sort';
import {
  countVisibleHomeFeedCards,
  fillVisibleFeedPage,
} from '@/features/home/home-feed-visible';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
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

/**
 * Public Global page only, shared by every visitor. Pulse and Saved load in
 * the browser for each person and never pass through here.
 */
const publicFeed = createAppCache<HomeFeedPaint>({
  name: 'home-feed-ssr',
  max: 2,
  ttlMs: 15_000,
});

/** Older than this, a visitor waits for a new page instead. */
const PUBLIC_FEED_MAX_AGE_MS = 5 * 60_000;

async function readPublicFeed(sort: HomeFeedSort): Promise<HomeFeedPaint> {
  const paint = await readHomeFeedPage(sort);
  if (paint.page.items.length === 0) throw new EmptyHomeFeed(paint);
  return paint;
}

/**
 * Kept in Next's data cache, which every server instance reads. A page past
 * 15s is served at once while a new one is built behind it.
 */
const sharedPublicFeed = unstable_cache(
  async (sort: HomeFeedSort) => ({
    at: Date.now(),
    paint: await readPublicFeed(sort),
  }),
  ['home-feed-ssr-v1', ACTIVE_NEAR_NETWORK, ACTIVE_API_URL],
  { revalidate: 15 }
);

async function readSharedPublicFeed(sort: HomeFeedSort) {
  const entry = await sharedPublicFeed(sort);
  if (Date.now() - entry.at <= PUBLIC_FEED_MAX_AGE_MS) return entry.paint;
  return readPublicFeed(sort);
}

export function clearHomeFeedPageCacheForTests(): void {
  publicFeed.clear();
}

/** Public/recent home feed shell + engagement/scarce paint for SSR. */
export async function loadHomeFeedPage(opts?: {
  sort?: HomeFeedSort;
}): Promise<HomeFeedPaint | null> {
  if (
    process.env.E2E_GRAPH_STUBS === '1' &&
    process.env.E2E_HOME_SSR_MISS === '1'
  ) {
    return null;
  }

  const sort = opts?.sort ?? 'hot';
  try {
    // Stubbed graph reads follow each request's cookie.
    if (e2eGraphStubsAllowed()) return await readHomeFeedPage(sort);

    return (
      publicFeed.get(sort) ??
      (await publicFeed.load(sort, () => readSharedPublicFeed(sort)))
    );
  } catch (error) {
    return error instanceof EmptyHomeFeed ? error.paint : null;
  }
}

/** An empty page is served once and never kept. */
class EmptyHomeFeed extends Error {
  constructor(readonly paint: HomeFeedPaint) {
    super('Empty home feed');
  }
}

async function readHomeFeedPage(sort: HomeFeedSort): Promise<HomeFeedPaint> {
  const os = createServerOnSocialClient();
  // Same visible-card walk as the client page. A raw first window can
  // paint a self-reply, then hide it when the next page brings the parent.
  const page = await fillVisibleFeedPage({
    cursor: { offset: 0 },
    limit: HOME_FEED_PAGE_SIZE,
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
  const quotedPaint = await hydrateQuotedFeedPaint(prepared.quoted, os);
  return {
    page,
    engagement,
    scarceEmbeds: { ...scarceEmbeds, ...quotedPaint.scarceEmbeds },
    quoted: prepared.quoted,
    tallies: { ...prepared.tallies, ...quotedPaint.tallies },
    memberships: seedDaoMembershipMisses(authorIds, prepared.memberships),
  };
}
