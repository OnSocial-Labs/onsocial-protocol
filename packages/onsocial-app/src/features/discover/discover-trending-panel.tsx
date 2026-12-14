'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  MovingChipPeekSection,
  MovingCoverPeekSection,
  MovingFacePeekSection,
  MovingHubPeekSection,
  MovingPostPeekSection,
  MovingProposalPeekSection,
} from '@/features/discover/discover-moving-peeks';
import { useDiscoverPanel } from '@/features/discover/discover-panel-context';
import type { DiscoverTab } from '@/features/discover/discover-tabs';
import { ListLoadError } from '@/components/panels/list-load-error';
import { homeHashtagPath } from '@/features/home/home-hashtag-search';
import { homePlacePath, placeLabel } from '@/lib/post-place';
import {
  formatTickerDisplay,
  homeTickerPath,
} from '@/features/home/home-ticker-search';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy } from '@/lib/empty-copy';
import {
  loadMovingBoard,
  movingBoardFromSeed,
  type MovingBoard,
} from '@/lib/discover-moving-board';
import type { DiscoverTrendingSeed } from '@/lib/discover-trending-server';
import {
  discoverProposalHref,
  discoverTrendingFilterQuery,
  filterMovingActive,
  filterTrendingDrops,
  filterTrendingHubs,
  filterTrendingPlaces,
  filterTrendingPosts,
  filterTrendingProposals,
  filterTrendingTickers,
  filterTrendingTopics,
} from '@/lib/discover-trending-filter';
import {
  excludeMovingHubsAlreadySold,
  isMovingLandingPainted,
  mergeMovingMentions,
  MOVING_SECTION_LIMIT,
  movingPostedCountLabel,
  preferStandingPosters,
} from '@/lib/discover-moving';
import {
  canRefreshMovingBoard,
  MOVING_BOARD_POLL_MS,
  MOVING_CLOCK_TICK_MS,
} from '@/lib/discover-moving-live';
import { formatRelativePostTimestamp } from '@/lib/post-display';
import {
  getGlobalViewerStandingLedger,
  getGlobalViewerStandingLedgerVersion,
  subscribeGlobalViewerStandingLedger,
} from '@/lib/viewer-standing-global';

/**
 * Default Discover landing: what's moving — heat, talk, last sale, mention, people.
 * Lifetime Topics and Tickers live on those tabs. Drop ranks live on Drops.
 * This page is a peek.
 * See all stays in Discover (Profiles, Hubs). Row hrefs may leave for a thread,
 * portfolio, hub app, Home mention, or DAO proposal.
 * Painted SSR seed is the first board — no mount refetch replace. Soft poll
 * refreshes while Moving is the visible tab. Active locks after standing settles.
 */
export function DiscoverTrendingPanel({
  onOpenTab,
  initial = null,
  active = true,
}: {
  onOpenTab: (tab: DiscoverTab) => void;
  initial?: DiscoverTrendingSeed | null;
  /** False while Discover shows another tab (panel stays mounted `hidden`). */
  active?: boolean;
}) {
  const { query, viewerAccountId } = useDiscoverPanel();
  const paintedSeed = isMovingLandingPainted(initial);
  const [board, setBoard] = useState<MovingBoard | null>(() =>
    paintedSeed ? movingBoardFromSeed(initial) : null
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [standingIds, setStandingIds] = useState<string[]>([]);
  const [standingReady, setStandingReady] = useState(() => !viewerAccountId);
  const [standingLedgerVersion, setStandingLedgerVersion] = useState(
    getGlobalViewerStandingLedgerVersion
  );
  const [clockTick, setClockTick] = useState(0);
  const inFlightRef = useRef(false);
  const boardRef = useRef(board);
  boardRef.current = board;
  const activeRef = useRef(active);
  activeRef.current = active;

  useEffect(() => {
    return subscribeGlobalViewerStandingLedger(() => {
      setStandingLedgerVersion(getGlobalViewerStandingLedgerVersion());
    });
  }, []);

  useEffect(() => {
    if (!viewerAccountId) setStandingReady(true);
    else setStandingReady(false);
  }, [viewerAccountId]);

  useEffect(() => {
    if (!active) return;
    const tick = () => setClockTick((value) => value + 1);
    const id = window.setInterval(tick, MOVING_CLOCK_TICK_MS);
    return () => window.clearInterval(id);
  }, [active]);

  // Cold open / standing warm. Painted SSR seed is not replaced here.
  useEffect(() => {
    let cancelled = false;
    const os = createReadOnlyOnSocialClient();
    const viewer = viewerAccountId?.trim() || '';

    const run = async () => {
      if (cancelled || inFlightRef.current) return;
      inFlightRef.current = true;
      try {
        const standingPromise = viewer
          ? os.query.standings.outgoing(viewer, { limit: 48 }).catch(() => [])
          : Promise.resolve([] as string[]);
        if (!paintedSeed) {
          const [next, standing] = await Promise.all([
            loadMovingBoard(os),
            standingPromise,
          ]);
          if (cancelled) return;
          setBoard(next);
          setLoadError(null);
          setStandingIds(standing);
          setStandingReady(true);
          return;
        }
        const standing = await standingPromise;
        if (cancelled) return;
        setStandingIds(standing);
        setStandingReady(true);
      } catch {
        if (cancelled) return;
        if (!paintedSeed && boardRef.current == null) {
          setLoadError("Couldn't load what's moving.");
          setBoard(null);
        }
        setStandingReady(true);
      } finally {
        inFlightRef.current = false;
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [paintedSeed, viewerAccountId]);

  // Soft poll + visibility while Moving is the visible Discover tab.
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const os = createReadOnlyOnSocialClient();

    const softReplace = async () => {
      if (
        cancelled ||
        !canRefreshMovingBoard({
          hidden: document.visibilityState === 'hidden',
          inFlight: inFlightRef.current,
          active: activeRef.current,
        })
      ) {
        return;
      }
      inFlightRef.current = true;
      try {
        const next = await loadMovingBoard(os);
        if (cancelled) return;
        setBoard(next);
        setLoadError(null);
      } catch {
        /* Soft poll keeps the painted board. */
      } finally {
        inFlightRef.current = false;
      }
    };

    const intervalId = window.setInterval(() => {
      void softReplace();
    }, MOVING_BOARD_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void softReplace();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [active]);

  const filterNeedle = discoverTrendingFilterQuery(query);
  const visibleTickers = useMemo(
    () => (board == null ? null : filterTrendingTickers(board.tickers, query)),
    [board, query]
  );
  const visibleTopics = useMemo(
    () => (board == null ? null : filterTrendingTopics(board.topics, query)),
    [board, query]
  );
  const visiblePlaces = useMemo(
    () => (board == null ? null : filterTrendingPlaces(board.places, query)),
    [board, query]
  );
  const visiblePosts = useMemo(
    () => (board == null ? null : filterTrendingPosts(board.posts, query)),
    [board, query]
  );
  const visibleTalkedAbout = useMemo(
    () =>
      board == null ? null : filterTrendingPosts(board.talkedAbout, query),
    [board, query]
  );
  const visibleJustSold = useMemo(
    () => (board == null ? null : filterTrendingDrops(board.justSold, query)),
    [board, query]
  );
  const standingFromLedger = useMemo(() => {
    const ids: string[] = [];
    for (const [id, entry] of getGlobalViewerStandingLedger()) {
      if (entry.standing && id.trim()) ids.push(id.trim());
    }
    void standingLedgerVersion;
    return ids;
  }, [standingLedgerVersion]);
  // Lock Active order after standing settles — standing soft-fill must not
  // reshuffle the row. A new query needle starts a fresh lock.
  const lockedActiveIdsRef = useRef<string[] | null>(null);
  const lockedActiveQueryRef = useRef<string | null>(null);
  const visibleProfiles = useMemo(() => {
    if (board == null) return null;
    const ranked = preferStandingPosters(
      filterMovingActive(board.profiles, query),
      [...standingIds, ...standingFromLedger],
      MOVING_SECTION_LIMIT
    );
    if (lockedActiveQueryRef.current !== query) {
      lockedActiveQueryRef.current = query;
      lockedActiveIdsRef.current = null;
    }
    if (!standingReady) {
      return ranked;
    }
    if (lockedActiveIdsRef.current == null) {
      lockedActiveIdsRef.current = ranked.map((row) => row.accountId);
      return ranked;
    }
    const byId = new Map(ranked.map((row) => [row.accountId, row]));
    const locked: typeof ranked = [];
    for (const id of lockedActiveIdsRef.current) {
      const hit = byId.get(id);
      if (hit) {
        locked.push(hit);
        byId.delete(id);
      }
    }
    for (const row of ranked) {
      if (byId.has(row.accountId)) locked.push(row);
    }
    return locked.slice(0, MOVING_SECTION_LIMIT);
  }, [board, query, standingFromLedger, standingIds, standingReady]);
  const mentionNow = useMemo(() => {
    void clockTick;
    return new Date();
  }, [clockTick]);
  const postedMeta =
    board == null
      ? null
      : movingPostedCountLabel(board.postedCount, board.postedCapped);
  const visibleHubs = useMemo(() => {
    if (board == null) return null;
    return excludeMovingHubsAlreadySold(
      filterTrendingHubs(board.hubs, query),
      visibleJustSold ?? []
    ).slice(0, MOVING_SECTION_LIMIT);
  }, [board, query, visibleJustSold]);
  const visibleMentions = useMemo(() => {
    if (
      visibleTopics == null ||
      visibleTickers == null ||
      visiblePlaces == null
    ) {
      return null;
    }
    return mergeMovingMentions(
      visibleTopics,
      visibleTickers,
      visiblePlaces
    ).map((item) => {
      const time =
        item.lastTimestamp > 0
          ? formatRelativePostTimestamp(item.lastTimestamp, mentionNow)
          : undefined;
      if (item.kind === 'topic') {
        return {
          key: `h-${item.id}`,
          href: homeHashtagPath(item.id),
          label: `#${item.id}`,
          time,
        };
      }
      if (item.kind === 'ticker') {
        return {
          key: `k-${item.id}`,
          href: homeTickerPath(item.id),
          label: formatTickerDisplay(item.id),
          ticker: true,
          time,
        };
      }
      return {
        key: `p-${item.id}`,
        href: homePlacePath(item.id),
        label: placeLabel(item.id) ?? item.id,
        time,
      };
    });
  }, [mentionNow, visiblePlaces, visibleTickers, visibleTopics]);
  const visibleProposals = useMemo(
    () =>
      board == null ? null : filterTrendingProposals(board.proposals, query),
    [board, query]
  );

  const allSettled = board != null;
  const empty =
    allSettled &&
    !loadError &&
    (visibleMentions?.length ?? 0) === 0 &&
    (visibleProfiles?.length ?? 0) === 0 &&
    (visibleHubs?.length ?? 0) === 0 &&
    (visiblePosts?.length ?? 0) === 0 &&
    (visibleTalkedAbout?.length ?? 0) === 0 &&
    (visibleJustSold?.length ?? 0) === 0 &&
    (visibleProposals?.length ?? 0) === 0;
  const anyLoading = board == null && !loadError;

  const retryLoad = () => {
    setLoadError(null);
    setBoard(null);
    void (async () => {
      const os = createReadOnlyOnSocialClient();
      inFlightRef.current = true;
      try {
        const next = await loadMovingBoard(os);
        setBoard(next);
        setLoadError(null);
      } catch {
        setLoadError("Couldn't load what's moving.");
        setBoard(null);
      } finally {
        inFlightRef.current = false;
      }
    })();
  };

  return (
    <div
      id="discover-panel-trending"
      className="discover-trending-panel"
      role="tabpanel"
      aria-labelledby="discover-tab-trending"
      aria-busy={anyLoading || undefined}
    >
      {anyLoading ? (
        <p className="sr-only">Loading what&apos;s moving…</p>
      ) : null}

      {loadError && board == null ? (
        <ListLoadError message={loadError} onRetry={retryLoad} />
      ) : null}

      {empty ? (
        <div className="standing-panel-empty-state">
          <p className="standing-panel-empty-primary">
            {filterNeedle
              ? emptyCopy.noMatches
              : emptyCopy.nothingMovingYet}
          </p>
        </div>
      ) : null}

      {loadError && board == null ? null : (
        <>
          <MovingPostPeekSection
            heading="Hot posts"
            why="hot"
            rows={visiblePosts}
          />
          <MovingPostPeekSection
            heading="Talked about"
            why="talk"
            rows={visibleTalkedAbout}
          />
          <MovingCoverPeekSection heading="Just sold" rows={visibleJustSold} />

          <MovingChipPeekSection heading="Mentioned" rows={visibleMentions} />

          <MovingFacePeekSection
            heading="Active"
            rows={visibleProfiles}
            meta={postedMeta}
            onSeeAll={() => onOpenTab('profiles')}
          />

          <MovingHubPeekSection
            heading="Hot hubs"
            rows={visibleHubs}
            onSeeAll={() => onOpenTab('hubs')}
          />

          <MovingProposalPeekSection
            heading="New proposals"
            rows={
              visibleProposals == null
                ? null
                : visibleProposals.flatMap((row) => {
                    const href = discoverProposalHref(row);
                    if (!href) return [];
                    return [
                      {
                        key: `${row.groupId ?? 'g'}-${row.proposalId ?? row.blockHeight}`,
                        href,
                        title: row.title?.trim() || 'Proposal',
                        status: row.status,
                        proposalType: row.proposalType,
                        groupId: row.groupId,
                        timeLabel: formatRelativePostTimestamp(
                          row.blockTimestamp
                        ),
                      },
                    ];
                  })
            }
          />
        </>
      )}
    </div>
  );
}

/** Cold route cover — same panel + section order as the landing. */
export function DiscoverMovingLandingSkeleton() {
  return (
    <div className="discover-trending-panel" aria-hidden>
      <MovingPostPeekSection heading="Hot posts" why="hot" rows={null} />
      <MovingPostPeekSection heading="Talked about" why="talk" rows={null} />
      <MovingCoverPeekSection heading="Just sold" rows={null} />
      <MovingChipPeekSection heading="Mentioned" rows={null} />
      <MovingFacePeekSection
        heading="Active"
        rows={null}
        onSeeAll={() => undefined}
      />
      <MovingHubPeekSection
        heading="Hot hubs"
        rows={null}
        onSeeAll={() => undefined}
      />
      <MovingProposalPeekSection heading="New proposals" rows={null} />
    </div>
  );
}
