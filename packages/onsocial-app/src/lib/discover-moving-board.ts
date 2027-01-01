import type {
  HashtagCount,
  OnSocial,
  PlaceCount,
  PostRow,
  TickerCount,
} from '@onsocial/sdk';
import {
  rankHubPeeks,
  type RankedHubPeek,
} from '@/features/discover/discover-community-ranking';
import {
  fetchJustSoldScarcePeeks,
  type DiscoverScarcePeek,
} from '@/features/discover/discover-scarce-peeks';
import { fetchTalkedAboutPosts } from '@/features/discover/discover-talked-about';
import { discoverPageToProfileListAccounts } from '@/lib/discover-profiles';
import {
  countRecentPosters,
  excludeMovingHubsAlreadySold,
  fetchMovingMentionRows,
  mergeMovingRowsById,
  movingActivePeeks,
  MOVING_SECTION_LIMIT,
  orderProfileSearchByPosterIds,
  recentPosterIds,
  selectHotPosts,
  talkedAboutKey,
  type MovingActivePeek,
} from '@/lib/discover-moving';
import type { AnsweredPostRow } from '@/lib/thread-page';
import { MOVING_STRIP_EMPTY_HOLD_POLLS } from '@/lib/discover-moving-live';

const SCAN_POOL = 12;
const HOT_SCAN_POOL = 18;
const ACTIVE_POST_POOL = 48;
const ACTIVE_HYDRATE = 12;

/** One Moving board — every strip, ready to paint together. */
export type MovingBoard = {
  posts: PostRow[];
  talkedAbout: AnsweredPostRow[];
  /** The Talked about read failed and nothing is painted for it. */
  talkedAboutFailed?: boolean;
  justSold: DiscoverScarcePeek[];
  tickers: TickerCount[];
  topics: HashtagCount[];
  places: PlaceCount[];
  profiles: MovingActivePeek[];
  hubs: RankedHubPeek[];
  /** Unique posters in the last-window scan. */
  postedCount: number;
  /** True when the scan is full — more people may be moving. */
  postedCapped: boolean;
};

export function emptyMovingBoard(): MovingBoard {
  return {
    posts: [],
    talkedAbout: [],
    justSold: [],
    tickers: [],
    topics: [],
    places: [],
    profiles: [],
    hubs: [],
    postedCount: 0,
    postedCapped: false,
  };
}

export function movingBoardFromSeed(
  seed:
    | {
        posts?: PostRow[] | null;
        talkedAbout?: AnsweredPostRow[] | null;
        talkedAboutFailed?: boolean;
        justSold?: DiscoverScarcePeek[] | null;
        movingTickers?: TickerCount[] | null;
        movingTopics?: HashtagCount[] | null;
        places?: PlaceCount[] | null;
        profiles?: MovingActivePeek[] | null;
        hubs?: Array<{
          appId: string;
          title: string | null;
          bannerUrl?: string | null;
          markUrl?: string | null;
          lastActivityTimestamp?: number | null;
        }> | null;
        postedCount?: number | null;
        postedCapped?: boolean | null;
      }
    | null
    | undefined
): MovingBoard {
  if (!seed) return emptyMovingBoard();
  const profiles = seed.profiles ?? [];
  return {
    posts: seed.posts ?? [],
    talkedAbout: seed.talkedAbout ?? [],
    talkedAboutFailed: Boolean(seed.talkedAboutFailed),
    justSold: seed.justSold ?? [],
    tickers: seed.movingTickers ?? [],
    topics: seed.movingTopics ?? [],
    places: seed.places ?? [],
    profiles,
    hubs: (seed.hubs ?? []).map((hub) => ({
      appId: hub.appId,
      title: hub.title,
      bannerUrl: hub.bannerUrl ?? null,
      markUrl: hub.markUrl ?? null,
      lastActivityTimestamp: hub.lastActivityTimestamp ?? null,
    })),
    postedCount: seed.postedCount ?? profiles.length,
    postedCapped: Boolean(seed.postedCapped),
  };
}

/** Per-strip empty soft-poll streak — held across merges in the panel. */
export type MovingStripEmptyStreaks = {
  posts: number;
  talkedAbout: number;
  justSold: number;
  tickers: number;
  topics: number;
  places: number;
  profiles: number;
  hubs: number;
};

export function emptyMovingStripStreaks(): MovingStripEmptyStreaks {
  return {
    posts: 0,
    talkedAbout: 0,
    justSold: 0,
    tickers: 0,
    topics: 0,
    places: 0,
    profiles: 0,
    hubs: 0,
  };
}

function mergeMovingStripSoftHold<T>(
  prev: T[],
  next: T[],
  keyOf: (row: T) => string,
  emptyStreak: number,
  holdPolls = MOVING_STRIP_EMPTY_HOLD_POLLS,
  limit = MOVING_SECTION_LIMIT
): { rows: T[]; emptyStreak: number } {
  if (next.length > 0) {
    return {
      rows: mergeMovingRowsById(prev, next, keyOf, limit),
      emptyStreak: 0,
    };
  }
  const streak = emptyStreak + 1;
  if (prev.length > 0 && streak < holdPolls) {
    return { rows: prev, emptyStreak: streak };
  }
  return {
    rows: mergeMovingRowsById(prev, next, keyOf, limit),
    emptyStreak: streak,
  };
}

/**
 * Soft poll merge — keep prior strip order for surviving ids so the room
 * does not reshuffle under the thumb. Empty next strips keep the prior rows
 * through `MOVING_STRIP_EMPTY_HOLD_POLLS` empty boards. Counts always take
 * the fresh board.
 */
export function mergeMovingBoardSoft(
  prev: MovingBoard,
  next: MovingBoard,
  emptyStreaks: MovingStripEmptyStreaks = emptyMovingStripStreaks()
): { board: MovingBoard; emptyStreaks: MovingStripEmptyStreaks } {
  const posts = mergeMovingStripSoftHold(
    prev.posts,
    next.posts,
    (row) => `${row.accountId}\0${row.postId}`,
    emptyStreaks.posts
  );
  const talkedAbout = next.talkedAboutFailed
    ? { rows: prev.talkedAbout, emptyStreak: emptyStreaks.talkedAbout }
    : mergeMovingStripSoftHold(
        prev.talkedAbout,
        next.talkedAbout.map((row) => {
          if (row.answered) return row;
          const key = talkedAboutKey(row);
          const answered = prev.talkedAbout.find(
            (prior) => talkedAboutKey(prior) === key
          )?.answered;
          return answered ? { ...row, answered } : row;
        }),
        talkedAboutKey,
        emptyStreaks.talkedAbout
      );
  const justSold = mergeMovingStripSoftHold(
    prev.justSold,
    next.justSold,
    (row) => row.collectionId,
    emptyStreaks.justSold
  );
  const tickers = mergeMovingStripSoftHold(
    prev.tickers,
    next.tickers,
    (row) => row.ticker,
    emptyStreaks.tickers
  );
  const topics = mergeMovingStripSoftHold(
    prev.topics,
    next.topics,
    (row) => row.hashtag,
    emptyStreaks.topics
  );
  const places = mergeMovingStripSoftHold(
    prev.places,
    next.places,
    (row) => row.place,
    emptyStreaks.places
  );
  const profiles = mergeMovingStripSoftHold(
    prev.profiles,
    next.profiles,
    (row) => row.accountId,
    emptyStreaks.profiles,
    MOVING_STRIP_EMPTY_HOLD_POLLS,
    ACTIVE_HYDRATE
  );
  const hubs = mergeMovingStripSoftHold(
    prev.hubs,
    next.hubs,
    (row) => row.appId,
    emptyStreaks.hubs
  );
  return {
    board: {
      posts: posts.rows,
      talkedAbout: talkedAbout.rows,
      talkedAboutFailed:
        Boolean(next.talkedAboutFailed) && talkedAbout.rows.length === 0,
      justSold: justSold.rows,
      tickers: tickers.rows,
      topics: topics.rows,
      places: places.rows,
      profiles: profiles.rows,
      hubs: hubs.rows,
      postedCount: next.postedCount,
      postedCapped: next.postedCapped,
    },
    emptyStreaks: {
      posts: posts.emptyStreak,
      talkedAbout: talkedAbout.emptyStreak,
      justSold: justSold.emptyStreak,
      tickers: tickers.emptyStreak,
      topics: topics.emptyStreak,
      places: places.emptyStreak,
      profiles: profiles.emptyStreak,
      hubs: hubs.emptyStreak,
    },
  };
}

async function loadActiveRoom(os: OnSocial): Promise<{
  profiles: MovingActivePeek[];
  postedCount: number;
  postedCapped: boolean;
}> {
  try {
    const page = await os.query.feed.recent({
      limit: ACTIVE_POST_POOL,
      section: 'posts',
    });
    const postedCount = countRecentPosters(page.items);
    const postedCapped = page.items.length >= ACTIVE_POST_POOL;
    const ids = recentPosterIds(page.items, ACTIVE_HYDRATE);
    if (ids.length === 0) {
      return { profiles: [], postedCount, postedCapped };
    }
    const rows = await os.query.profiles.statsForAccounts(ids);
    const accounts = await discoverPageToProfileListAccounts(os, {
      profiles: orderProfileSearchByPosterIds(rows, ids),
      viewer: null,
    });
    return {
      profiles: movingActivePeeks(accounts, page.items, ACTIVE_HYDRATE),
      postedCount,
      postedCapped,
    };
  } catch {
    return { profiles: [], postedCount: 0, postedCapped: false };
  }
}

async function loadHotPosts(os: OnSocial): Promise<PostRow[]> {
  try {
    const page = await os.query.feed.recent({
      limit: HOT_SCAN_POOL,
      sort: 'hot',
      section: 'posts',
    });
    return selectHotPosts(page.items, MOVING_SECTION_LIMIT);
  } catch {
    return [];
  }
}

/** Fetch every Moving strip, then slice — caller paints once. */
export async function loadMovingBoard(os: OnSocial): Promise<MovingBoard> {
  const [posts, talkedAbout, justSold, mentions, hubs, active] =
    await Promise.all([
      loadHotPosts(os),
      fetchTalkedAboutPosts(os, MOVING_SECTION_LIMIT).catch(() => null),
      fetchJustSoldScarcePeeks(os, MOVING_SECTION_LIMIT),
      fetchMovingMentionRows(os.query, MOVING_SECTION_LIMIT),
      rankHubPeeks(os, { peekLimit: SCAN_POOL }).catch(
        () => [] as RankedHubPeek[]
      ),
      loadActiveRoom(os),
    ]);

  return {
    posts,
    talkedAbout: talkedAbout ?? [],
    talkedAboutFailed: talkedAbout == null,
    justSold,
    tickers: mentions.tickers,
    topics: mentions.topics,
    places: mentions.places,
    profiles: active.profiles,
    hubs: excludeMovingHubsAlreadySold(hubs, justSold).slice(
      0,
      MOVING_SECTION_LIMIT
    ),
    postedCount: active.postedCount,
    postedCapped: active.postedCapped,
  };
}
