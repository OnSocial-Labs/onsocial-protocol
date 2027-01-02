import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import type { AnsweredPostRow } from '@/lib/thread-page';
import type {
  HashtagCount,
  PlaceCount,
  PostRow,
  TickerCount,
} from '@onsocial/sdk';
import { loadMovingBoard } from '@/lib/discover-moving-board';
import { ACTIVE_API_URL, ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { e2eGraphStubsAllowed } from '@/lib/e2e-graph-stubs';
import { PROFILE_EDGE_REVALIDATE_SECONDS } from '@/lib/public-edge-cache';
import type { MovingActivePeek } from '@/lib/discover-moving';
import type { DiscoverScarcePeek } from '@/features/discover/discover-scarce-peeks';

/** Enough for Topics/Tickers tabs; movement peeks slice after ranking. */
const TAB_CHIP_LIMIT = 24;

export const DISCOVER_TRENDING_SEED_CACHE_KEY = 'discover-trending-seed-v1';

export type DiscoverTrendingGuild = {
  groupId: string;
  groupName: string | null;
};

export type DiscoverTrendingDao = {
  daoAccountId: string;
  name: string | null;
};

export type DiscoverTrendingHub = {
  appId: string;
  title: string | null;
  bannerUrl?: string | null;
  markUrl?: string | null;
  lastActivityTimestamp?: number | null;
};

export type DiscoverTrendingSeed = {
  /** Lifetime count — Topics / Tickers tab first paint. */
  tickers: TickerCount[];
  topics: HashtagCount[];
  /** Last mention — Moving landing chips. */
  movingTickers: TickerCount[];
  movingTopics: HashtagCount[];
  places: PlaceCount[];
  profiles: MovingActivePeek[];
  hubs: DiscoverTrendingHub[];
  posts: PostRow[];
  talkedAbout: AnsweredPostRow[];
  talkedAboutFailed?: boolean;
  justSold: DiscoverScarcePeek[];
  postedCount: number;
  postedCapped: boolean;
};

export type DiscoverTrendingSeedRead = {
  seed: DiscoverTrendingSeed | null;
  degraded: boolean;
};

class DiscoverTrendingSeedEmptyError extends Error {}
class DiscoverTrendingSeedDegradedError extends Error {}

function seedCacheBypass(options?: { fresh?: boolean }): boolean {
  return (
    options?.fresh === true ||
    process.env.E2E_GRAPH_STUBS === '1' ||
    e2eGraphStubsAllowed()
  );
}

async function readDiscoverTrendingSeedUncached(): Promise<DiscoverTrendingSeedRead> {
  try {
    const os = createServerOnSocialClient();
    let tickersFailed = false;
    let topicsFailed = false;
    const [tickers, topics, board] = await Promise.all([
      os.query.tickers.trending({ limit: TAB_CHIP_LIMIT }).catch(() => {
        tickersFailed = true;
        return [] as TickerCount[];
      }),
      os.query.hashtags.trending({ limit: TAB_CHIP_LIMIT }).catch(() => {
        topicsFailed = true;
        return [] as HashtagCount[];
      }),
      loadMovingBoard(os),
    ]);

    return {
      seed: {
        tickers,
        topics,
        movingTickers: board.tickers,
        movingTopics: board.topics,
        places: board.places,
        profiles: board.profiles,
        hubs: board.hubs,
        posts: board.posts,
        talkedAbout: board.talkedAbout,
        talkedAboutFailed: board.talkedAboutFailed,
        justSold: board.justSold,
        postedCount: board.postedCount,
        postedCapped: board.postedCapped,
      },
      degraded:
        tickersFailed || topicsFailed || board.talkedAboutFailed === true,
    };
  } catch {
    return { seed: null, degraded: false };
  }
}

async function readSharedDiscoverTrendingSeed(): Promise<DiscoverTrendingSeedRead> {
  try {
    const cachedRead = unstable_cache(
      async () => {
        const result = await readDiscoverTrendingSeedUncached();
        if (!result.seed) throw new DiscoverTrendingSeedEmptyError();
        if (result.degraded) throw new DiscoverTrendingSeedDegradedError();
        return result.seed;
      },
      [DISCOVER_TRENDING_SEED_CACHE_KEY, ACTIVE_NEAR_NETWORK, ACTIVE_API_URL],
      { revalidate: PROFILE_EDGE_REVALIDATE_SECONDS }
    );
    return { seed: await cachedRead(), degraded: false };
  } catch (error) {
    if (error instanceof DiscoverTrendingSeedEmptyError) {
      return { seed: null, degraded: false };
    }
    // Degraded seeds and environments without Next's cache read live.
    return readDiscoverTrendingSeedUncached();
  }
}

const loadDiscoverTrendingSeedCached = cache(
  async (): Promise<DiscoverTrendingSeedRead> => {
    if (seedCacheBypass()) {
      return readDiscoverTrendingSeedUncached();
    }
    return readSharedDiscoverTrendingSeed();
  }
);

/**
 * Public Moving seed for Discover first paint. Shared across the three
 * Discover pages and `GET /api/discover/trending` through Next's data cache.
 * Failed and degraded reads are never stored. The cached function does not
 * read cookies or headers.
 */
export async function loadDiscoverTrendingSeedResult(options?: {
  fresh?: boolean;
}): Promise<DiscoverTrendingSeedRead> {
  if (options?.fresh) {
    return readDiscoverTrendingSeedUncached();
  }
  return loadDiscoverTrendingSeedCached();
}

/** Movement sections for Discover default tab SSR — one board. */
export async function loadDiscoverTrendingSeed(options?: {
  fresh?: boolean;
}): Promise<DiscoverTrendingSeed | null> {
  return (await loadDiscoverTrendingSeedResult(options)).seed;
}
