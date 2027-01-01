'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Notification } from '@onsocial/sdk';
import {
  OsAppChromePage,
  OsAppChromePageStatus,
  PulsingDots,
} from '@onsocial/ui';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import {
  AppSocialSessionRequiredError,
  useAppOnSocialClient,
} from '@/hooks/use-app-onsocial-client';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useActivityPostSnippets } from '@/hooks/use-activity-post-snippets';
import { useInfiniteScrollSentinel } from '@/hooks/use-infinite-scroll-sentinel';
import { useCollectionDisplayNames } from '@/hooks/use-collection-display-names';
import { useGuildDisplayNames } from '@/hooks/use-guild-display-names';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import {
  requestNotificationsUnreadRefresh,
  useNotificationsUnreadCount,
} from '@/components/providers/notifications-host';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { getAppLenis } from '@/lib/app-lenis-registry';
import { OsChipAction } from '@/lib/os-chip-action';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { useSlidingTabThumb } from '@/hooks/use-sliding-tab-thumb';
import {
  APP_HOME_PATH,
  messagesPath,
  parseInAppDropLayerHref,
} from '@/lib/app-routes';
import { accountIdsEqual } from '@/lib/account-match';
import { navigateAppHref } from '@/lib/profile-place-open';
import { useDropPlaceOpen } from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import {
  peekActivityInboxSession,
  readActivityInboxSession,
  writeActivityInboxSession,
} from '@/lib/activity-inbox-session';
import { resolveAppLoadingPresentation } from '@/lib/app-loading-contract';
import {
  createListScrollMemory,
  resetListScrollMemory,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import { ActivityStandGroupSheet } from '@/features/notifications/activity-stand-group-sheet';
import { ActivityPushFootnote } from '@/features/notifications/activity-push-footnote';
import {
  NotificationActivityRows,
  NotificationActivitySkeleton,
} from '@/features/notifications/notification-activity-rows';
import { isActivityStandGroup } from '@/lib/activity-notification-groups';
import {
  ACTIVITY_EXCLUDE_TYPE,
  activityTabTypeParam,
  isCollectActivityType,
  notificationCollectionIds,
  notificationGroupIds,
  notificationHref,
  notificationProfileAccountIds,
  notificationSnippetPostRefs,
} from '@/lib/notification-display';
import type { ActivityInboxTab } from '@/lib/notification-display';

const PAGE_SIZE = 40;

const ACTIVITY_LOAD_ERROR = "Activity didn't load.";
const ACTIVITY_MORE_ERROR = "More activity didn't load.";
const ACTIVITY_MARK_READ_ERROR = "Couldn't mark activity read.";

/**
 * Activity inbox — standard `OsAppScreen` + connected viewer mood.
 */
export function NotificationsPanel() {
  const router = useRouter();
  const openDrop = useDropPlaceOpen();
  const { openAccountSheet } = useAppAccountSheet();
  const {
    accountId,
    isConnected,
    hasSocialSession,
    isLoading,
    isBootstrappingSession,
    connect,
    resumeSocialSession,
  } = useAppWallet();
  const authPending = isLoading || isBootstrappingSession;
  const { getViewerClient } = useAppOnSocialClient();
  const { setTxResult } = useAppTransactionFeedback();
  const activityUnread = useNotificationsUnreadCount();
  const restoredSessionRef = useRef(peekActivityInboxSession());
  const [items, setItems] = useState<Notification[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingInitial, setLoadingInitial] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorSource, setErrorSource] = useState<'initial' | 'append' | null>(
    null
  );
  const errorSourceRef = useRef(errorSource);
  const [markingAll, setMarkingAll] = useState(false);
  const [tab, setTab] = useState<ActivityInboxTab>('all');
  const [mentionsUnread, setMentionsUnread] = useState(0);
  const [openStandGroup, setOpenStandGroup] = useState<{
    accountId: string | null;
    items: Notification[];
  } | null>(null);
  // An account switch drops the sheet without an effect write.
  const standGroup =
    openStandGroup && openStandGroup.accountId === (accountId ?? null)
      ? openStandGroup.items
      : null;
  const accountGenRef = useRef(0);
  const mentionsCountReqRef = useRef(0);
  const accountIdRef = useRef(accountId);
  const tabRef = useRef<ActivityInboxTab>('all');
  /** Per-tab painted rows + scroll line so back-switches land where you left. */
  const tabCacheRef = useRef<
    Partial<
      Record<
        ActivityInboxTab,
        {
          items: Notification[] | null;
          nextCursor: string | null;
          scrollTop: number;
        }
      >
    >
  >({});
  const previousUnreadRef = useRef<number | null>(null);
  const itemsRef = useRef(items);
  const nextCursorRef = useRef(nextCursor);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const scrollMemoryRef = useRef(createListScrollMemory(0));

  useLayoutEffect(() => {
    itemsRef.current = items;
    nextCursorRef.current = nextCursor;
    accountIdRef.current = accountId;
    tabRef.current = tab;
    errorSourceRef.current = errorSource;
  }, [accountId, errorSource, items, nextCursor, tab]);

  useEffect(() => {
    const node = scrollRootRef.current;
    const memory = scrollMemoryRef.current;
    return () => {
      // Session restore is All-tab scoped; Mentions rows would paint wrong.
      if (tabRef.current !== 'all') return;
      // On unmount the scroller can be gone; the memory holds the line.
      const live = memory.userAdjusted ? memory.landed : (node?.scrollTop ?? 0);
      writeActivityInboxSession({
        accountId: accountIdRef.current,
        items: itemsRef.current,
        nextCursor: nextCursorRef.current,
        scrollTop: scrollTopToPersist(memory, live),
      });
    };
  }, []);

  useEffect(() => {
    accountGenRef.current += 1;
  }, [accountId]);

  const isCurrentAccount = useCallback(
    (expected: string | null | undefined) => {
      if (!expected) return false;
      const current = accountIdRef.current;
      return Boolean(
        current && current.toLowerCase() === expected.toLowerCase()
      );
    },
    []
  );

  const profileIds = useMemo(
    () => notificationProfileAccountIds(items ?? []),
    [items]
  );
  const profiles = usePostAuthorProfiles(profileIds);
  const groupIds = useMemo(() => notificationGroupIds(items ?? []), [items]);
  const guildNames = useGuildDisplayNames(groupIds);
  const collectionIds = useMemo(
    () => notificationCollectionIds(items ?? []),
    [items]
  );
  const collectionNames = useCollectionDisplayNames(collectionIds);
  const snippetRefs = useMemo(
    () => notificationSnippetPostRefs(items ?? []),
    [items]
  );
  const postSnippets = useActivityPostSnippets(snippetRefs);

  const withAuth = useCallback(async () => {
    const viewer = await getViewerClient();
    if (!viewer) throw new AppSocialSessionRequiredError();
    return viewer;
  }, [getViewerClient]);

  const loadMentionsUnread = useCallback(async () => {
    if (!accountId) return;
    const gen = accountGenRef.current;
    const expected = accountId;
    const req = ++mentionsCountReqRef.current;
    const stillCurrent = () =>
      mentionsCountReqRef.current === req &&
      accountGenRef.current === gen &&
      isCurrentAccount(expected);
    try {
      const { client, accountId: id } = await withAuth();
      if (!stillCurrent()) return;
      const count = await client.notifications.unreadCount(id, {
        excludeType: ACTIVITY_EXCLUDE_TYPE,
        type: activityTabTypeParam('mentions'),
        tzOffsetMinutes: new Date().getTimezoneOffset(),
      });
      if (!stillCurrent()) return;
      setMentionsUnread(Number.isFinite(count) ? count : 0);
    } catch {
      // The chip keeps the last count. The dock poll retries.
    }
  }, [accountId, isCurrentAccount, withAuth]);

  const prefetchMentions = useCallback(async () => {
    if (!accountId) return;
    const gen = accountGenRef.current;
    const expected = accountId;
    try {
      const { client, accountId: id } = await withAuth();
      if (accountGenRef.current !== gen || !isCurrentAccount(expected)) return;
      // Read through a function so the two checks stay independent.
      // A direct `tabRef.current` compare narrows the ref for the rest of the callback.
      const openTab = (): ActivityInboxTab => tabRef.current;
      // The open Mentions tab owns its rows. A background write would
      // replace the line the user is already on.
      if (openTab() === 'mentions') return;
      const result = await client.notifications.list({
        recipient: id,
        limit: PAGE_SIZE,
        excludeType: ACTIVITY_EXCLUDE_TYPE,
        type: activityTabTypeParam('mentions'),
      });
      if (accountGenRef.current !== gen || !isCurrentAccount(expected)) return;
      if (openTab() === 'mentions') {
        if (itemsRef.current == null) {
          setItems(result.notifications);
          setNextCursor(result.nextCursor);
          setLoadingInitial(false);
        }
        return;
      }
      const previous = tabCacheRef.current.mentions;
      tabCacheRef.current.mentions = {
        items: result.notifications,
        nextCursor: result.nextCursor,
        scrollTop: previous?.scrollTop ?? 0,
      };
    } catch {
      // Opening Mentions runs its own load.
    }
  }, [accountId, isCurrentAccount, withAuth]);

  const loadInitial = useCallback(
    async (forTab: ActivityInboxTab) => {
      if (!accountId) return;
      const gen = accountGenRef.current;
      const expected = accountId;
      const isLive = () =>
        accountGenRef.current === gen &&
        isCurrentAccount(expected) &&
        tabRef.current === forTab;
      // A failed cold load stores `[]`. That empty list is not painted
      // content — retrying it must return to the cold skeleton, not flash
      // "No activity yet." while the next read is in flight.
      if (
        errorSourceRef.current === 'initial' &&
        !(itemsRef.current && itemsRef.current.length > 0)
      ) {
        setItems(null);
      }
      setError(null);
      setErrorSource(null);
      errorSourceRef.current = null;
      setLoadingInitial(true);
      try {
        const { client, accountId: id } = await withAuth();
        if (!isLive()) return;
        const result = await client.notifications.list({
          recipient: id,
          limit: PAGE_SIZE,
          excludeType: ACTIVITY_EXCLUDE_TYPE,
          type: activityTabTypeParam(forTab),
        });
        if (!isLive()) return;
        setItems(result.notifications);
        setNextCursor(result.nextCursor);
        setError(null);
        setErrorSource(null);
        requestNotificationsUnreadRefresh();
        if (forTab === 'all') void prefetchMentions();
      } catch {
        if (!isLive()) return;
        setError(ACTIVITY_LOAD_ERROR);
        setErrorSource('initial');
        errorSourceRef.current = 'initial';
        setItems((current) => current ?? []);
      } finally {
        if (isLive()) {
          setLoadingInitial(false);
        }
      }
    },
    [accountId, isCurrentAccount, prefetchMentions, withAuth]
  );

  const fetchKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isConnected || !accountId || !hasSocialSession) {
      fetchKeyRef.current = null;
      accountGenRef.current += 1;
      tabCacheRef.current = {};
      restoredSessionRef.current = null;
      previousUnreadRef.current = null;
      // Wallet session lives outside React; this is the sync.
      /* eslint-disable react-hooks/set-state-in-effect -- session drop clears the inbox */
      setItems(null);
      setNextCursor(null);
      setError(null);
      setErrorSource(null);
      setMentionsUnread(0);
      setOpenStandGroup(null);
      setLoadingInitial(false);
      setLoadingMore(false);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    const accountChanged =
      fetchKeyRef.current == null ||
      !accountIdsEqual(fetchKeyRef.current, accountId);
    fetchKeyRef.current = accountId;
    if (accountChanged) {
      previousUnreadRef.current = null;
      tabCacheRef.current = {};
      const matched = readActivityInboxSession(accountId);
      restoredSessionRef.current = matched;
      if (!matched) {
        setItems(null);
        setNextCursor(null);
        resetListScrollMemory(scrollMemoryRef.current, 0);
      } else if (tabRef.current === 'all') {
        setItems(matched.items);
        setNextCursor(matched.nextCursor);
        resetListScrollMemory(scrollMemoryRef.current, matched.scrollTop);
      }
    }
    void loadInitial(tab);
  }, [accountId, hasSocialSession, isConnected, loadInitial, tab]);

  // Soft refresh when host unread rises while viewing Activity.
  useEffect(() => {
    const previous = previousUnreadRef.current;
    previousUnreadRef.current = activityUnread;
    if (previous == null) return;
    if (
      activityUnread > previous &&
      isConnected &&
      accountId &&
      hasSocialSession
    ) {
      void loadInitial(tabRef.current);
    }
  }, [accountId, activityUnread, hasSocialSession, isConnected, loadInitial]);

  useEffect(() => {
    // The session-drop sync above zeroes the chip.
    if (!isConnected || !accountId || !hasSocialSession) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the count lands after the gateway reply
    void loadMentionsUnread();
  }, [
    accountId,
    activityUnread,
    hasSocialSession,
    isConnected,
    loadMentionsUnread,
  ]);

  const selectTab = useCallback((next: ActivityInboxTab) => {
    if (next === tabRef.current) return;
    tabCacheRef.current[tabRef.current] = {
      items: itemsRef.current,
      nextCursor: nextCursorRef.current,
      scrollTop: scrollRootRef.current?.scrollTop ?? 0,
    };
    const cached = tabCacheRef.current[next];
    // Flip the ref synchronously so in-flight fetches for the old tab
    // fail their liveness guard before the state commit lands.
    tabRef.current = next;
    setTab(next);
    setItems(cached?.items ?? null);
    setNextCursor(cached?.nextCursor ?? null);
    setError(null);
    setErrorSource(null);
    // A mid-flight append on the old tab fails its liveness guard and
    // never clears the flag — reset here so the new tab's sentinel works.
    setLoadingMore(false);
    const targetTop = cached?.scrollTop ?? 0;
    resetListScrollMemory(scrollMemoryRef.current, targetTop);
    if (targetTop <= 0) {
      // Restore hook no-ops at the top line — go through Lenis directly so a
      // longer cached list cannot keep the previous tab's scrolled line.
      const node = scrollRootRef.current;
      if (node) {
        const lenis = getAppLenis(node);
        if (lenis) lenis.scrollTo(0, { immediate: true, force: true });
        else node.scrollTo({ top: 0 });
      }
    }
  }, []);

  const loadMore = useCallback(async () => {
    if (!accountId || !nextCursor || loadingMore) return;
    const forTab = tabRef.current;
    const gen = accountGenRef.current;
    const isLive = () =>
      accountGenRef.current === gen &&
      isCurrentAccount(accountId) &&
      tabRef.current === forTab;
    setLoadingMore(true);
    setError(null);
    setErrorSource(null);
    try {
      const { client, accountId: id } = await withAuth();
      if (!isLive()) return;
      const result = await client.notifications.list({
        recipient: id,
        limit: PAGE_SIZE,
        cursor: nextCursor,
        excludeType: ACTIVITY_EXCLUDE_TYPE,
        type: activityTabTypeParam(forTab),
      });
      if (!isLive()) return;
      setItems((prev) => [...(prev ?? []), ...result.notifications]);
      setNextCursor(result.nextCursor);
      setError(null);
      setErrorSource(null);
    } catch {
      if (!isLive()) return;
      setError(ACTIVITY_MORE_ERROR);
      setErrorSource('append');
    } finally {
      if (isLive()) {
        setLoadingMore(false);
      }
    }
  }, [accountId, isCurrentAccount, loadingMore, nextCursor, withAuth]);

  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  // Append failures gate the sentinel off so a visible sentinel cannot
  // busy-loop; the append error's Try again retries via retryError.
  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef: loadMoreSentinelRef,
    enabled:
      nextCursor != null &&
      !loadingMore &&
      !(error != null && errorSource === 'append'),
    onIntersect: loadMore,
  });

  const markAllRead = useCallback(async () => {
    if (!accountId || markingAll) return;
    setMarkingAll(true);
    try {
      const { client, accountId: id } = await withAuth();
      const type = activityTabTypeParam(tabRef.current);
      await client.notifications.markRead(id, {
        all: true,
        excludeType: ACTIVITY_EXCLUDE_TYPE,
        type,
      });
      const included = type ? new Set(type.split(',')) : null;
      const markRow = (item: Notification) =>
        included == null || included.has(item.type)
          ? { ...item, read: true }
          : item;
      setItems((prev) => (prev ? prev.map(markRow) : prev));
      for (const key of ['all', 'mentions'] as const) {
        const cached = tabCacheRef.current[key];
        if (!cached?.items) continue;
        tabCacheRef.current[key] = {
          ...cached,
          items: cached.items.map(markRow),
        };
      }
      mentionsCountReqRef.current += 1;
      setMentionsUnread(0);
      requestNotificationsUnreadRefresh();
    } catch {
      setTxResult({ type: 'error', msg: ACTIVITY_MARK_READ_ERROR });
    } finally {
      setMarkingAll(false);
    }
  }, [accountId, markingAll, setTxResult, withAuth]);

  const openItem = useCallback(
    (group: Notification[]) => {
      const item = group[0];
      if (!item) return;
      const collect = isCollectActivityType(item.type);
      const unreadIds = group.filter((row) => !row.read).map((row) => row.id);
      if (unreadIds.length > 0 && accountId) {
        const mark = (row: Notification) =>
          unreadIds.includes(row.id) ? { ...row, read: true } : row;
        setItems((prev) => (prev ? prev.map(mark) : prev));
        for (const key of ['all', 'mentions'] as const) {
          const cached = tabCacheRef.current[key];
          if (!cached?.items) continue;
          tabCacheRef.current[key] = {
            ...cached,
            items: cached.items.map(mark),
          };
        }
        void (async () => {
          try {
            const { client, accountId: id } = await withAuth();
            await client.notifications.markRead(id, { ids: unreadIds });
            requestNotificationsUnreadRefresh();
          } catch {
            // Read state catches up on next poll; navigation already happened.
          }
        })();
      }
      if (isActivityStandGroup(group)) {
        setOpenStandGroup({ accountId: accountId ?? null, items: group });
        return;
      }
      if (collect) {
        openAccountSheet();
        return;
      }
      const href = notificationHref(item);
      const drop = parseInAppDropLayerHref(href);
      if (drop) {
        const title =
          typeof item.context?.collectionTitle === 'string'
            ? item.context.collectionTitle
            : typeof item.context?.title === 'string'
              ? item.context.title
              : null;
        openDrop({
          href,
          initial: seedCollectionViewFromPeek({
            collectionId: drop.collectionId,
            title,
          }),
        });
        return;
      }
      navigateAppHref(router, href);
    },
    [accountId, openAccountSheet, openDrop, router, withAuth]
  );

  const unreadCount = useMemo(
    () => (items ?? []).filter((item) => !item.read).length,
    [items]
  );

  const showActivityChrome = authPending || (isConnected && hasSocialSession);

  const markAllAction = showActivityChrome ? (
    <OsChipAction
      inertSlot={unreadCount === 0}
      pending={markingAll}
      pendingLabel="Marking all read"
      onClick={() => void markAllRead()}
    >
      Mark all read
    </OsChipAction>
  ) : null;

  const showActivityTabs = showActivityChrome;
  const { trackRef: activityTabsTrackRef, thumbRef: activityTabsThumbRef } =
    useSlidingTabThumb({ enabled: showActivityTabs });

  const activityTabs = showActivityTabs ? (
    <div
      ref={activityTabsTrackRef}
      className="app-storage-mode-toggle os-sliding-tab-track os-sliding-tab-track--chrome post-quotes-track notifications-activity-tabs"
      role="tablist"
      aria-label="Activity filter"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
        event.preventDefault();
        selectTab(event.key === 'ArrowRight' ? 'mentions' : 'all');
      }}
    >
      <span
        ref={activityTabsThumbRef}
        className="os-sliding-tab-thumb os-sliding-tab-thumb--animated"
        aria-hidden
      />
      <button
        type="button"
        role="tab"
        id="notifications-activity-tab-all"
        aria-selected={tab === 'all'}
        tabIndex={tab === 'all' ? 0 : -1}
        className={`app-storage-mode os-disabled-ink${tab === 'all' ? ' is-active' : ''}`}
        onClick={() => selectTab('all')}
      >
        All
      </button>
      <button
        type="button"
        role="tab"
        id="notifications-activity-tab-mentions"
        aria-selected={tab === 'mentions'}
        tabIndex={tab === 'mentions' ? 0 : -1}
        className={`app-storage-mode os-disabled-ink${tab === 'mentions' ? ' is-active' : ''}`}
        onClick={() => selectTab('mentions')}
      >
        Mentions
        {mentionsUnread > 0 ? (
          <span className="app-storage-mode-count">
            {mentionsUnread > 99 ? '99+' : mentionsUnread}
          </span>
        ) : null}
      </button>
    </div>
  ) : null;

  const hasPaintedRows = Boolean(items && items.length > 0);
  const hasPaintedContent = items !== null;
  const loadingPresentation = loadingMore
    ? resolveAppLoadingPresentation('appending', { hasPaintedRows })
    : loadingInitial
      ? resolveAppLoadingPresentation('refreshing', {
          hasPaintedRows: hasPaintedContent,
        })
      : null;
  const errorPresentation = error
    ? resolveAppLoadingPresentation('error', { hasPaintedRows })
    : null;
  const showActivitySkeleton =
    items == null || loadingPresentation === 'skeleton';
  const showActivityRefreshing = loadingPresentation === 'preserve';
  const showAppendPending = loadingPresentation === 'append-pending';
  const retryError = () => {
    if (errorSource === 'append') {
      void loadMore();
    } else {
      void loadInitial(tabRef.current);
    }
  };

  const showRestoredInbox =
    items != null && (authPending || (isConnected && hasSocialSession));

  const footnotes = (
    <>
      <p className="notifications-panel-footnote">
        Private messages live in <Link href={messagesPath()}>Messages</Link>.
      </p>
      <ActivityPushFootnote />
    </>
  );

  let body: ReactNode;
  if (showRestoredInbox || (isConnected && hasSocialSession && accountId)) {
    body = (
      <>
        {error ? (
          errorPresentation === 'overlay' ? (
            <OsChromeListAlert message={error} onRetry={retryError} />
          ) : (
            <ListLoadError message={error} onRetry={retryError} />
          )
        ) : null}

        {items == null || showActivitySkeleton ? (
          <NotificationActivitySkeleton />
        ) : items.length === 0 ? (
          <>
            {error ? null : (
              <OsPageBodyAppear>
                <OsAppChromePageStatus>
                  {tab === 'mentions' ? 'No mentions yet.' : 'No activity yet.'}
                </OsAppChromePageStatus>
              </OsPageBodyAppear>
            )}
            {footnotes}
          </>
        ) : (
          <>
            <NotificationActivityRows
              items={items}
              profiles={profiles}
              guildNames={guildNames}
              collectionNames={collectionNames}
              postSnippets={postSnippets}
              onOpen={openItem}
              refreshing={showActivityRefreshing}
              scrollRootRef={scrollRootRef}
              scrollMemoryRef={scrollMemoryRef}
              scrollRevision={`${tab}:${items.length}`}
            />
            {showAppendPending ? (
              <div className="list-append-pending">
                <PulsingDots size="sm" label="Loading more" />
              </div>
            ) : null}
            {nextCursor ? (
              <div
                ref={loadMoreSentinelRef}
                className="notifications-load-sentinel"
                aria-hidden="true"
              />
            ) : null}
            {footnotes}
          </>
        )}
      </>
    );
  } else if (authPending) {
    body = <NotificationActivitySkeleton />;
  } else if (!isConnected || !accountId) {
    body = (
      <div className="standing-panel-empty-block is-centered">
        <div className="standing-panel-empty-state">
          <p className="standing-panel-empty-primary">
            Connect to see your activity.
          </p>
          <div className="standing-panel-empty-actions">
            <OsEmptyAction onClick={() => void connect()}>Connect</OsEmptyAction>
          </div>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="standing-panel-empty-block is-centered">
        <div className="standing-panel-empty-state">
          <p className="standing-panel-empty-primary">
            {APP_ACCESS_COPY.missing}
          </p>
          <div className="standing-panel-empty-actions">
            <OsEmptyAction onClick={() => void resumeSocialSession()}>
              {APP_ACCESS_COPY.allowAccessLabel}
            </OsEmptyAction>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <OsAppScreen
        title="Activity"
        compactChrome
        glassChrome
        dockBack
        backFallbackHref={APP_HOME_PATH}
        className="notifications-activity-screen"
        actions={markAllAction}
        toolbar={activityTabs ?? undefined}
        scrollRootRef={scrollRootRef}
      >
        <OsAppChromePage className="notifications-panel">
          {body}
        </OsAppChromePage>
      </OsAppScreen>
      <ActivityStandGroupSheet
        items={standGroup}
        onClose={() => setOpenStandGroup(null)}
      />
    </>
  );
}
