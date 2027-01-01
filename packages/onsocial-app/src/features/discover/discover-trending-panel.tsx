'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { fetchTalkedAboutPosts } from '@/features/discover/discover-talked-about';
import {
  MovingChipPeekSection,
  MovingCoverPeekSection,
  MovingFacePeekSection,
  MovingHubPeekSection,
  MovingPostPeekSection,
} from '@/features/discover/discover-moving-peeks';
import { useDiscoverPanel } from '@/features/discover/discover-panel-context';
import type { DiscoverTab } from '@/features/discover/discover-tabs';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { homeHashtagPath } from '@/features/home/home-hashtag-search';
import { homePlacePath, placeLabel } from '@/lib/post-place';
import {
  formatTickerDisplay,
  homeTickerPath,
} from '@/features/home/home-ticker-search';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import {
  emptyMovingStripStreaks,
  loadMovingBoard,
  mergeMovingBoardSoft,
  movingBoardFromSeed,
  type MovingBoard,
} from '@/lib/discover-moving-board';
import {
  clearDiscoverMovingSession,
  isDiscoverMovingSessionStale,
  readDiscoverMovingSession,
  writeDiscoverMovingSession,
} from '@/lib/discover-moving-session';
import type { DiscoverTrendingSeed } from '@/lib/discover-trending-server';
import {
  excludeMovingHubsAlreadySold,
  isMovingLandingPainted,
  mergeMovingMentions,
  MOVING_SECTION_LIMIT,
  movingPostedCountLabel,
  resolveLockedActiveProfiles,
} from '@/lib/discover-moving';
import {
  canRefreshMovingBoard,
  MOVING_BOARD_POLL_MS,
  MOVING_CLOCK_TICK_MS,
} from '@/lib/discover-moving-live';
import { formatSocialPeekStamp } from '@/lib/post-display';
import {
  getGlobalViewerStandingLedger,
  getGlobalViewerStandingLedgerVersion,
  subscribeGlobalViewerStandingLedger,
} from '@/lib/viewer-standing-global';

/**
 * Default Discover landing: what's moving — heat, talk, last sale, mention, people, hubs.
 * Lifetime Topics and Tickers live on those tabs. Drop ranks live on Drops.
 * Governance proposals live on Protocol / DAO — not this peek.
 * Typed search is catalog-owned (`isDiscoverCatalogQuery`); peeks stay mounted
 * hidden under results. See all stays in Discover (Profiles, Hubs). Row hrefs
 * may leave for a thread, portfolio, hub app, or Home mention.
 * Painted SSR seed is the first board — no mount refetch replace; opaque first
 * paint (no appear). Soft poll merges by row id while Moving is visible.
 * Active locks on first paint; standing soft-appends without reshuffle.
 */
export function DiscoverTrendingPanel({
  onOpenTab,
  initial = null,
  active = true,
}: {
  onOpenTab: (tab: DiscoverTab) => void;
  initial?: DiscoverTrendingSeed | null;
  /**
   * False while Discover shows another tab or Moving catalog search
   * (panel stays mounted `hidden`).
   */
  active?: boolean;
}) {
  const { viewerAccountId } = useDiscoverPanel();
  const viewer = viewerAccountId?.trim() || '';
  const [mountSeed] = useState(() => {
    const cached = readDiscoverMovingSession(viewer);
    const seeded = isMovingLandingPainted(initial)
      ? movingBoardFromSeed(initial)
      : null;
    const initialBoard = cached
      ? seeded
        ? mergeMovingBoardSoft(cached.board, seeded).board
        : cached.board
      : seeded;
    return {
      board: initialBoard,
      painted: initialBoard != null,
      lockedActiveIds: cached?.lockedActiveIds ?? null,
      standingIds: cached?.standingIds ?? null,
    };
  });
  const paintedSeed = mountSeed.painted;
  const [board, setBoard] = useState<MovingBoard | null>(() => mountSeed.board);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [softRefreshing, setSoftRefreshing] = useState(false);
  const [standing, setStanding] = useState<{
    viewer: string;
    ids: string[];
  } | null>(() =>
    mountSeed.standingIds != null
      ? { viewer, ids: mountSeed.standingIds }
      : null
  );
  const [talkRetrying, setTalkRetrying] = useState(false);
  const [standingLedgerVersion, setStandingLedgerVersion] = useState(
    getGlobalViewerStandingLedgerVersion
  );
  const [clockTick, setClockTick] = useState(0);
  const [online, setOnline] = useState(true);
  const inFlightRef = useRef(false);
  const boardRef = useRef(board);
  const activeRef = useRef(active);
  const onlineRef = useRef(online);
  useLayoutEffect(() => {
    boardRef.current = board;
    activeRef.current = active;
    onlineRef.current = online;
  }, [active, board, online]);
  const emptyStreaksRef = useRef(emptyMovingStripStreaks());

  useEffect(() => {
    return subscribeGlobalViewerStandingLedger(() => {
      setStandingLedgerVersion(getGlobalViewerStandingLedgerVersion());
    });
  }, []);

  useEffect(() => {
    const syncOnline = () => setOnline(navigator.onLine !== false);
    syncOnline();
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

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
      if (paintedSeed && viewer) {
        const cached = readDiscoverMovingSession(viewer);
        if (cached?.standingIds != null && !isDiscoverMovingSessionStale(viewer)) {
          return;
        }
      }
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
          setStanding({ viewer, ids: standing });
          return;
        }
        const standing = await standingPromise;
        if (cancelled) return;
        setStanding({ viewer, ids: standing });
      } catch {
        if (cancelled) return;
        if (!paintedSeed && boardRef.current == null) {
          setLoadError(emptyCopyWhenOffline("Couldn't load what's moving."));
          setBoard(null);
        }
        setStanding({ viewer, ids: [] });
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
          online: onlineRef.current,
        })
      ) {
        return;
      }
      inFlightRef.current = true;
      setSoftRefreshing(true);
      try {
        const next = await loadMovingBoard(os);
        if (cancelled) return;
        setBoard((prev) => {
          if (!prev) {
            emptyStreaksRef.current = emptyMovingStripStreaks();
            return next;
          }
          const merged = mergeMovingBoardSoft(
            prev,
            next,
            emptyStreaksRef.current
          );
          emptyStreaksRef.current = merged.emptyStreaks;
          return merged.board;
        });
        setLoadError(null);
      } catch {
        /* Soft poll keeps the painted board. */
      } finally {
        inFlightRef.current = false;
        if (!cancelled) setSoftRefreshing(false);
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

  const visibleTickers = board?.tickers ?? null;
  const visibleTopics = board?.topics ?? null;
  const visiblePlaces = board?.places ?? null;
  const visiblePosts = board?.posts ?? null;
  const visibleTalkedAbout = board?.talkedAbout ?? null;
  const visibleJustSold = board?.justSold ?? null;
  const standingFromLedger = useMemo(() => {
    const ids: string[] = [];
    for (const [id, entry] of getGlobalViewerStandingLedger()) {
      if (entry.standing && id.trim()) ids.push(id.trim());
    }
    void standingLedgerVersion;
    return ids;
  }, [standingLedgerVersion]);
  const standingReady = !viewer || standing?.viewer === viewer;
  const [lockedActiveIds, setLockedActiveIds] = useState<string[] | null>(
    () => mountSeed.lockedActiveIds
  );
  const visibleProfiles = useMemo(() => {
    if (board == null) return null;
    // Cold path lands board + standing together — first lock includes bias.
    // Painted seed locks SSR order; later standing soft-appends only without
    // evicting locked rows from the full active pool.
    return resolveLockedActiveProfiles(
      board.profiles,
      standingReady
        ? [...(viewer ? (standing?.ids ?? []) : []), ...standingFromLedger]
        : [],
      lockedActiveIds,
      MOVING_SECTION_LIMIT
    );
  }, [
    board,
    lockedActiveIds,
    standing,
    standingFromLedger,
    standingReady,
    viewer,
  ]);
  if (visibleProfiles) {
    const ids = visibleProfiles.map((row) => row.accountId);
    if (
      lockedActiveIds == null ||
      ids.length !== lockedActiveIds.length ||
      ids.some((id, index) => id !== lockedActiveIds[index])
    ) {
      setLockedActiveIds(ids);
    }
  }
  useEffect(() => {
    if (!board) return;
    writeDiscoverMovingSession(viewer, {
      board,
      lockedActiveIds,
      standingIds: standing?.viewer === viewer ? standing.ids : null,
    });
  }, [board, lockedActiveIds, standing, viewer]);
  /** One Moving clock — every strip stamp formats against this instant. */
  const boardNow = useMemo(() => {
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
      board.hubs,
      visibleJustSold ?? []
    ).slice(0, MOVING_SECTION_LIMIT);
  }, [board, visibleJustSold]);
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
      const stamp =
        item.lastTimestamp > 0
          ? formatSocialPeekStamp(item.lastTimestamp, boardNow)
          : null;
      if (item.kind === 'topic') {
        return {
          key: `h-${item.id}`,
          href: homeHashtagPath(item.id),
          label: `#${item.id}`,
          time: stamp?.label,
          timeTitle: stamp?.title,
          timeDateTime: stamp?.dateTime,
        };
      }
      if (item.kind === 'ticker') {
        return {
          key: `k-${item.id}`,
          href: homeTickerPath(item.id),
          label: formatTickerDisplay(item.id),
          ticker: true,
          time: stamp?.label,
          timeTitle: stamp?.title,
          timeDateTime: stamp?.dateTime,
        };
      }
      return {
        key: `p-${item.id}`,
        href: homePlacePath(item.id),
        label: placeLabel(item.id) ?? item.id,
        time: stamp?.label,
        timeTitle: stamp?.title,
        timeDateTime: stamp?.dateTime,
      };
    });
  }, [boardNow, visiblePlaces, visibleTickers, visibleTopics]);

  const allSettled = board != null;
  const empty =
    allSettled &&
    !loadError &&
    !board.talkedAboutFailed &&
    (visibleMentions?.length ?? 0) === 0 &&
    (visibleProfiles?.length ?? 0) === 0 &&
    (visibleHubs?.length ?? 0) === 0 &&
    (visiblePosts?.length ?? 0) === 0 &&
    (visibleTalkedAbout?.length ?? 0) === 0 &&
    (visibleJustSold?.length ?? 0) === 0;
  const anyLoading = board == null && !loadError;

  const retryLoad = () => {
    if (navigator.onLine === false) {
      setLoadError(emptyCopyWhenOffline("Couldn't load what's moving."));
      return;
    }
    setLoadError(null);
    setBoard(null);
    setLockedActiveIds(null);
    clearDiscoverMovingSession(viewer);
    emptyStreaksRef.current = emptyMovingStripStreaks();
    void (async () => {
      const os = createReadOnlyOnSocialClient();
      inFlightRef.current = true;
      try {
        const next = await loadMovingBoard(os);
        setBoard(next);
        setLoadError(null);
      } catch {
        setLoadError(emptyCopyWhenOffline("Couldn't load what's moving."));
        setBoard(null);
      } finally {
        inFlightRef.current = false;
      }
    })();
  };

  const retryTalkedAbout = () => {
    setTalkRetrying(true);
    void fetchTalkedAboutPosts(
      createReadOnlyOnSocialClient(),
      MOVING_SECTION_LIMIT
    )
      .then((rows) => {
        setBoard((prev) =>
          prev ? { ...prev, talkedAbout: rows, talkedAboutFailed: false } : prev
        );
      })
      .catch(() => undefined)
      .finally(() => setTalkRetrying(false));
  };

  const strips = (
    <>
      <MovingPostPeekSection
        heading="Hot posts"
        why="hot"
        rows={visiblePosts}
        now={boardNow}
      />
      <MovingPostPeekSection
        heading="Talked about"
        why="talk"
        rows={talkRetrying ? null : visibleTalkedAbout}
        now={boardNow}
        onRetry={board?.talkedAboutFailed ? retryTalkedAbout : undefined}
      />
      <MovingCoverPeekSection
        heading="Just sold"
        rows={visibleJustSold}
        now={boardNow}
      />
      <MovingChipPeekSection heading="Mentioned" rows={visibleMentions} />
      <MovingFacePeekSection
        heading="Active"
        rows={visibleProfiles}
        meta={postedMeta}
        now={boardNow}
        onSeeAll={() => onOpenTab('profiles')}
      />
      <MovingHubPeekSection
        heading="Hot hubs"
        rows={visibleHubs}
        now={boardNow}
        onSeeAll={() => onOpenTab('hubs')}
      />
    </>
  );

  return (
    <div
      id="discover-panel-trending"
      className={`discover-trending-panel${softRefreshing ? ' is-refreshing' : ''}`}
      role="tabpanel"
      aria-labelledby="discover-tab-trending"
      aria-busy={anyLoading || softRefreshing || undefined}
    >
      {anyLoading ? (
        <p className="sr-only">Loading what&apos;s moving…</p>
      ) : null}

      {loadError && board == null ? (
        <ListLoadError message={loadError} onRetry={retryLoad} />
      ) : null}

      {!online && board != null ? (
        <OsChromeListAlert message={emptyCopy.youreOffline} />
      ) : null}

      {empty ? (
        <div className="standing-panel-empty-state">
          <p className="standing-panel-empty-primary">
            {!online ? emptyCopy.youreOffline : emptyCopy.nothingMovingYet}
          </p>
        </div>
      ) : null}

      {/* Fully empty: one status only — no six quiet strip seats. */}
      {loadError && board == null ? null : empty ? null : anyLoading ||
        paintedSeed ? (
        strips
      ) : (
        <OsPageBodyAppear>{strips}</OsPageBodyAppear>
      )}
    </div>
  );
}

/** Cold route cover — same panel + section order as the landing. */
export function DiscoverMovingLandingSkeleton() {
  const now = new Date(0);
  return (
    <div className="discover-trending-panel" aria-hidden>
      <MovingPostPeekSection
        heading="Hot posts"
        why="hot"
        rows={null}
        now={now}
      />
      <MovingPostPeekSection
        heading="Talked about"
        why="talk"
        rows={null}
        now={now}
      />
      <MovingCoverPeekSection heading="Just sold" rows={null} now={now} />
      <MovingChipPeekSection heading="Mentioned" rows={null} />
      <MovingFacePeekSection
        heading="Active"
        rows={null}
        now={now}
        onSeeAll={() => undefined}
      />
      <MovingHubPeekSection
        heading="Hot hubs"
        rows={null}
        now={now}
        onSeeAll={() => undefined}
      />
    </div>
  );
}
