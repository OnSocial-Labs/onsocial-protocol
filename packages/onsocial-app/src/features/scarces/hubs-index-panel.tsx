'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Divider, OsIconAction, SearchIcon } from '@onsocial/ui';
import {
  LauncherHomeMineStatus,
  LauncherHomeSection,
  LauncherMineCard,
  LauncherMineRail,
  LauncherMineRailSkeleton,
  launcherMineEmptyLoggedOut,
  launcherMineEmptyNone,
} from '@/components/launcher-home';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { LAUNCHER_HOME_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  fetchPublishableApps,
  type AppView,
} from '@/features/scarces/apps-data';
import { HubsLatestDropsPanel } from '@/features/scarces/hubs-latest-drops-panel';
import { appDiscoverTabHref } from '@/features/discover/discover-tabs';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { APP_APP_CREATE_PATH, appPath } from '@/lib/app-routes';
import {
  HUB_LAUNCHER_MINE_LIMIT,
  mergeLauncherHubMine,
  readMergedLauncherHubMine,
} from '@/lib/launcher-hubs-mine';
import {
  readLauncherHomeScroll,
  writeLauncherHomeScroll,
} from '@/lib/launcher-home-scroll';
import {
  launcherHomeShowLatestSection,
  writeLauncherMineSession,
} from '@/lib/launcher-mine-session';
import {
  createListScrollMemory,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import { OsRowAction } from '@/lib/os-row-action';

const MY_HUBS_SOFT_RETRY_MS = 2500;

/**
 * Hubs launcher — one Home: mine (horizontal) + latest drops under a divider.
 * Network catalog find: header search → Discover → Hubs.
 */
export function HubsIndexPanel({
  initialAccountId = null,
}: {
  /** SSR wallet cookie hint — avoids logged-out empty on hard refresh. */
  initialAccountId?: string | null;
} = {}) {
  const { accountId: walletAccountId, isLoading: walletLoading } =
    useAppWallet();
  const accountId = walletAccountId ?? initialAccountId ?? null;
  const walletSettling = walletLoading && !walletAccountId;
  const [myHubs, setMyHubs] = useState<AppView[] | null>(() =>
    readMergedLauncherHubMine(accountId)
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const accountIdRef = useRef(accountId);
  const myHubsRef = useRef(myHubs);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const scrollMemoryRef = useRef(
    createListScrollMemory(readLauncherHomeScroll('hubs'))
  );

  useEffect(() => {
    accountIdRef.current = accountId;
    myHubsRef.current = myHubs;
  }, [accountId, myHubs]);

  useEffect(() => {
    return () => {
      writeLauncherMineSession({
        kind: 'hubs',
        accountId: accountIdRef.current,
        items: myHubsRef.current,
      });
      writeLauncherHomeScroll(
        'hubs',
        scrollTopToPersist(
          scrollMemoryRef.current,
          scrollRootRef.current?.scrollTop ?? 0
        )
      );
    };
  }, []);

  const discoverHubsHref = appDiscoverTabHref('hubs');

  useLayoutEffect(() => {
    if (!accountId) {
      setMyHubs(null);
      setLoadError(null);
      return;
    }
    setMyHubs(readMergedLauncherHubMine(accountId));
    setLoadError(null);
  }, [accountId]);

  useEffect(() => {
    let cancelled = false;
    let softRetry: number | undefined;

    if (!accountId) {
      return () => {
        cancelled = true;
      };
    }

    const loadMyHubs = () => {
      void fetchPublishableApps(accountId, {
        limit: HUB_LAUNCHER_MINE_LIMIT,
      })
        .then((rows) => {
          if (cancelled) return;
          const next = mergeLauncherHubMine(rows, accountId);
          setMyHubs(next);
          setLoadError(null);

          const stillMissing = next.some(
            (hub) =>
              !rows.some(
                (row) =>
                  row.appId.trim().toLowerCase() ===
                  hub.appId.trim().toLowerCase()
              )
          );
          if (stillMissing && softRetry == null) {
            softRetry = window.setTimeout(() => {
              softRetry = undefined;
              loadMyHubs();
            }, MY_HUBS_SOFT_RETRY_MS);
          }
        })
        .catch(() => {
          if (cancelled) return;
          if (myHubsRef.current != null) {
            setLoadError('Couldn’t refresh your hubs.');
            return;
          }
          setMyHubs(null);
          setLoadError('Couldn’t load your hubs.');
        });
    };

    loadMyHubs();
    return () => {
      cancelled = true;
      if (softRetry != null) window.clearTimeout(softRetry);
    };
  }, [accountId, retryKey]);

  const myHubsReady = myHubs !== null;
  const hasMineItems = (myHubs?.length ?? 0) > 0;
  const showLatest = launcherHomeShowLatestSection({
    accountId,
    mineReady: myHubsReady,
    hasMineItems,
    paintedMine: readMergedLauncherHubMine(accountId),
  });

  useListScrollRestore(
    scrollRootRef,
    scrollMemoryRef,
    `${accountId ?? 'out'}:${myHubsReady ? myHubs.length : 'cold'}:${showLatest ? 'latest' : 'mine'}`
  );

  const headerActions = (
    <>
      <OsIconAction asChild ariaLabel="Discover Hubs">
        <Link href={discoverHubsHref} scroll={false}>
          <SearchIcon aria-hidden className="glass-sheet-close-icon" />
        </Link>
      </OsIconAction>
      <OsRowAction className="os-header-commit" href={APP_APP_CREATE_PATH}>
        New hub
      </OsRowAction>
    </>
  );

  return (
    <OsAppScreen
      title="Hubs"
      dockBack
      backFallbackHref={OS_INDEX_LEAVE_HREF}
      glassChrome
      actions={headerActions}
      scrollRootRef={scrollRootRef}
    >
      <div className={LAUNCHER_HOME_PAGE_CLASS}>
        <LauncherHomeSection aria-label="My hubs">
          <LauncherHomeMineStatus
            connected={Boolean(accountId)}
            walletSettling={walletSettling}
            loading={!myHubsReady}
            error={loadError}
            onRetry={() => setRetryKey((value) => value + 1)}
            emptyLoggedOut={launcherMineEmptyLoggedOut('hub')}
            emptyNone={launcherMineEmptyNone('hub')}
            loadingLabel="Loading your hubs…"
            loadingSkeleton={<LauncherMineRailSkeleton count={4} />}
            hasItems={hasMineItems}
          >
            <LauncherMineRail>
              {(myHubs ?? []).map((app, index) => (
                <LauncherMineCard
                  key={app.appId}
                  href={appPath(app.appId)}
                  seedId={app.appId}
                  title={app.title}
                  bannerUrl={app.bannerUrl}
                  markUrl={app.mediaUrl}
                  markVariant="logo"
                  priority={index < 4 ? 'eager' : 'lazy'}
                />
              ))}
            </LauncherMineRail>
          </LauncherHomeMineStatus>
        </LauncherHomeSection>

        {showLatest ? (
          <>
            <Divider className="launcher-home-divider" />
            <LauncherHomeSection title="Latest">
              <HubsLatestDropsPanel accountId={accountId} myHubs={myHubs} />
            </LauncherHomeSection>
          </>
        ) : null}
      </div>
    </OsAppScreen>
  );
}
