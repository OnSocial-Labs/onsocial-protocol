'use client';

import Link from 'next/link';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Divider, OsIconAction, SearchIcon } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { LAUNCHER_HOME_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';
import {
  LauncherHomeMineStatus,
  LauncherHomeSection,
  LauncherMineCard,
  LauncherMineRail,
  LauncherMineRailSkeleton,
  launcherMineEmptyLoggedOut,
  launcherMineEmptyNone,
} from '@/components/launcher-home';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { DaosExplorePanel } from '@/features/protocol/daos-explore-panel';
import { daoDirectoryEntryFromMembership } from '@/features/protocol/dao-directory';
import {
  fetchMyDaos,
  type MyDaoMembership,
} from '@/features/protocol/my-daos-client';
import {
  clearOptimisticMyDao,
  readOptimisticMyDaos,
  type OptimisticMyDao,
} from '@/features/protocol/my-daos-optimistic';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { displayName } from '@/lib/profile-display';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import { daosCreateHref, daoPath } from '@/lib/app-routes';
import { appDiscoverTabHref } from '@/features/discover/discover-tabs';
import {
  readLauncherHomeScroll,
  writeLauncherHomeScroll,
} from '@/lib/launcher-home-scroll';
import {
  launcherHomeShowLatestSection,
  readLauncherMineSession,
  writeLauncherMineSession,
} from '@/lib/launcher-mine-session';
import {
  createListScrollMemory,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import { OsRowAction } from '@/lib/os-row-action';

const MY_DAOS_SOFT_RETRY_MS = 2500;

function mergeMyDaosWithOptimistic(
  apiRows: MyDaoMembership[],
  optimistic: OptimisticMyDao[]
): MyDaoMembership[] {
  const byId = new Map(
    apiRows.map((row) => [row.daoAccountId.trim().toLowerCase(), row])
  );
  for (const hint of optimistic) {
    const id = hint.daoAccountId.trim().toLowerCase();
    if (byId.has(id)) {
      clearOptimisticMyDao(id);
      continue;
    }
    byId.set(id, {
      daoAccountId: hint.daoAccountId,
      roleNames: hint.roleNames,
      updatedAt: new Date(hint.labeledAt).toISOString(),
    });
  }
  return [...byId.values()].sort((a, b) =>
    a.daoAccountId.localeCompare(b.daoAccountId)
  );
}

function seedMyDaos(accountId: string | null): MyDaoMembership[] | null {
  const restored = readLauncherMineSession<MyDaoMembership>('daos', accountId);
  const optimistic = readOptimisticMyDaos();
  if (restored == null && optimistic.length === 0) return null;
  return mergeMyDaosWithOptimistic(restored ?? [], optimistic);
}

/**
 * DAOs launcher — one Home: mine (horizontal) + proposals under a divider.
 * Network catalog find: header search → Discover → DAOs.
 */
export function DaosIndexPanel({
  initialAccountId = null,
}: {
  /** SSR wallet cookie hint — avoids logged-out empty on hard refresh. */
  initialAccountId?: string | null;
} = {}) {
  const { accountId: walletAccountId, isLoading: walletLoading } =
    useAppWallet();
  const accountId = walletAccountId ?? initialAccountId ?? null;
  const walletSettling = walletLoading && !walletAccountId;
  const [myDaos, setMyDaos] = useState<MyDaoMembership[] | null>(() =>
    seedMyDaos(accountId)
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const accountIdRef = useRef(accountId);
  const myDaosRef = useRef(myDaos);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const scrollMemoryRef = useRef(
    createListScrollMemory(readLauncherHomeScroll('daos'))
  );

  useEffect(() => {
    accountIdRef.current = accountId;
    myDaosRef.current = myDaos;
  }, [accountId, myDaos]);

  useEffect(() => {
    return () => {
      writeLauncherMineSession({
        kind: 'daos',
        accountId: accountIdRef.current,
        items: myDaosRef.current,
      });
      writeLauncherHomeScroll(
        'daos',
        scrollTopToPersist(
          scrollMemoryRef.current,
          scrollRootRef.current?.scrollTop ?? 0
        )
      );
    };
  }, []);

  const discoverDaosHref = appDiscoverTabHref('daos');

  useLayoutEffect(() => {
    if (!accountId) {
      setMyDaos(null);
      setLoadError(null);
      return;
    }
    setLoadError(null);
    const restored = seedMyDaos(accountId);
    if (restored != null) {
      setMyDaos(restored);
    } else if (retryKey > 0) {
      setMyDaos(null);
    }
  }, [accountId, retryKey]);

  useEffect(() => {
    let cancelled = false;
    let softRetry: number | undefined;

    if (!accountId) {
      return () => {
        cancelled = true;
      };
    }

    const loadMyDaos = () => {
      void fetchMyDaos(accountId)
        .then((response) => {
          if (cancelled) return;
          const merged = mergeMyDaosWithOptimistic(
            response.daos,
            readOptimisticMyDaos()
          );
          setMyDaos(merged);
          writeLauncherMineSession({
            kind: 'daos',
            accountId,
            items: merged,
          });
          setLoadError(null);
          const stillMissing = readOptimisticMyDaos().some(
            (hint) =>
              !response.daos.some(
                (row) =>
                  row.daoAccountId.trim().toLowerCase() ===
                  hint.daoAccountId.trim().toLowerCase()
              )
          );
          if (stillMissing && softRetry == null) {
            softRetry = window.setTimeout(() => {
              softRetry = undefined;
              loadMyDaos();
            }, MY_DAOS_SOFT_RETRY_MS);
          }
        })
        .catch(() => {
          if (cancelled) return;
          const optimistic = mergeMyDaosWithOptimistic(
            myDaosRef.current ?? [],
            readOptimisticMyDaos()
          );
          if (optimistic.length > 0) {
            setMyDaos(optimistic);
            writeLauncherMineSession({
              kind: 'daos',
              accountId,
              items: optimistic,
            });
            // Keep a quiet whisper when a soft refresh failed over painted rows.
            if (myDaosRef.current != null) {
              setLoadError('Couldn’t refresh your DAOs.');
            } else {
              setLoadError(null);
            }
            return;
          }
          if (myDaosRef.current != null) {
            setLoadError('Couldn’t refresh your DAOs.');
            return;
          }
          setMyDaos(null);
          setLoadError('Couldn’t load your DAOs.');
        });
    };

    loadMyDaos();

    const onVisible = () => {
      if (document.visibilityState === 'visible') loadMyDaos();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);

    return () => {
      cancelled = true;
      if (softRetry != null) window.clearTimeout(softRetry);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [accountId, retryKey]);

  const myEntries = useMemo(
    () => (myDaos ? myDaos.map(daoDirectoryEntryFromMembership) : []),
    [myDaos]
  );

  const myDaosReady = myDaos !== null;
  const hasMineItems = myEntries.length > 0;
  const showLatest = launcherHomeShowLatestSection({
    accountId,
    mineReady: myDaosReady,
    hasMineItems,
    paintedMine: seedMyDaos(accountId),
  });

  useListScrollRestore(
    scrollRootRef,
    scrollMemoryRef,
    `${accountId ?? 'out'}:${myDaosReady ? myEntries.length : 'cold'}:${showLatest ? 'latest' : 'mine'}`
  );

  const headerActions = (
    <>
      <OsIconAction asChild ariaLabel="Discover DAOs">
        <Link href={discoverDaosHref} scroll={false}>
          <SearchIcon aria-hidden className="glass-sheet-close-icon" />
        </Link>
      </OsIconAction>
      <OsRowAction className="os-header-commit" href={daosCreateHref()}>
        New DAO
      </OsRowAction>
    </>
  );

  return (
    <OsAppScreen
      title="DAOs"
      dockBack
      backFallbackHref={OS_INDEX_LEAVE_HREF}
      glassChrome
      actions={headerActions}
      scrollRootRef={scrollRootRef}
    >
      <div className={LAUNCHER_HOME_PAGE_CLASS}>
        <div className="launcher-home-shortcuts">
          <Link
            href={daoPath(GOVERNANCE_DAO_ACCOUNT)}
            className="launcher-home-chip"
          >
            Governance
          </Link>
          <Link
            href={daoPath(TREASURY_DAO_ACCOUNT)}
            className="launcher-home-chip"
          >
            Treasury
          </Link>
        </div>

        <LauncherHomeSection aria-label="My DAOs">
          <LauncherHomeMineStatus
            connected={Boolean(accountId)}
            walletSettling={walletSettling}
            loading={!myDaosReady}
            error={loadError}
            onRetry={() => setRetryKey((value) => value + 1)}
            emptyLoggedOut={launcherMineEmptyLoggedOut('dao')}
            emptyNone={launcherMineEmptyNone('dao')}
            loadingLabel="Loading your DAOs…"
            loadingSkeleton={<LauncherMineRailSkeleton count={4} />}
            hasItems={hasMineItems}
          >
            <LauncherMineRail>
              {myEntries.map((entry, index) => {
                const title = displayName(entry.accountId, entry.name);
                return (
                  <LauncherMineCard
                    key={entry.accountId}
                    href={entry.href}
                    seedId={entry.accountId}
                    title={title}
                    subtitle={entry.subtitle}
                    bannerUrl={entry.bannerUrl}
                    markUrl={entry.avatarUrl}
                    markVariant="crest"
                    ariaLabel={title}
                    priority={index < 4 ? 'eager' : 'lazy'}
                    onIntent={() => {
                      seedPublicProfileFace({
                        accountId: entry.accountId,
                        displayName: title,
                        avatarUrl: entry.avatarUrl,
                        bannerUrl: entry.bannerUrl,
                        isDao: true,
                      });
                    }}
                  />
                );
              })}
            </LauncherMineRail>
          </LauncherHomeMineStatus>
        </LauncherHomeSection>

        {showLatest ? (
          <>
            <Divider className="launcher-home-divider" />
            <LauncherHomeSection title="Latest">
              <DaosExplorePanel accountId={accountId} myDaos={myDaos} />
            </LauncherHomeSection>
          </>
        ) : null}
      </div>
    </OsAppScreen>
  );
}
