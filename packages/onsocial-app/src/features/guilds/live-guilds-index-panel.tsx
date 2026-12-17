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
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import { guildSummaryCardFromMembership } from '@/features/guilds/guild-facts';
import type { GuildSummaryCardModel } from '@/features/guilds/guild-summary-card';
import { GuildsLatestPostsPanel } from '@/features/guilds/guilds-latest-posts-panel';
import { guildPath } from '@/features/guilds/guilds-data';
import { appDiscoverTabHref } from '@/features/discover/discover-tabs';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { APP_GROUPS_PATH } from '@/lib/app-routes';
import {
  GUILD_LAUNCHER_MINE_LIMIT,
  mergeLauncherGuildMine,
  readMergedLauncherGuildMine,
} from '@/lib/launcher-guilds-mine';
import {
  readLauncherHomeScroll,
  writeLauncherHomeScroll,
} from '@/lib/launcher-home-scroll';
import { writeGuildShellCache } from '@/lib/guild-shell-cache';
import {
  launcherHomeShowLatestSection,
  writeLauncherMineSession,
} from '@/lib/launcher-mine-session';
import {
  createListScrollMemory,
  scrollTopToPersist,
} from '@/lib/list-scroll-restore';
import { OsRowAction } from '@/lib/os-row-action';

const MY_GUILDS_SOFT_RETRY_MS = 2500;

/**
 * Guilds launcher — one Home: mine (horizontal) + latest posts under a divider.
 * Network catalog find: header search → Discover → Guilds.
 */
export function LiveGuildsIndexPanel({
  initialAccountId = null,
}: {
  /** SSR wallet cookie hint — avoids logged-out empty on hard refresh. */
  initialAccountId?: string | null;
} = {}) {
  const { accountId: walletAccountId, isLoading: walletLoading } =
    useAppWallet();
  const accountId = walletAccountId ?? initialAccountId ?? null;
  const walletSettling = walletLoading && !walletAccountId;
  const [myGuilds, setMyGuilds] = useState<GuildSummaryCardModel[] | null>(() =>
    readMergedLauncherGuildMine(accountId)
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const accountIdRef = useRef(accountId);
  const myGuildsRef = useRef(myGuilds);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const scrollMemoryRef = useRef(
    createListScrollMemory(readLauncherHomeScroll('guilds'))
  );

  useEffect(() => {
    accountIdRef.current = accountId;
    myGuildsRef.current = myGuilds;
  }, [accountId, myGuilds]);

  useEffect(() => {
    return () => {
      writeLauncherMineSession({
        kind: 'guilds',
        accountId: accountIdRef.current,
        items: myGuildsRef.current,
      });
      writeLauncherHomeScroll(
        'guilds',
        scrollTopToPersist(
          scrollMemoryRef.current,
          scrollRootRef.current?.scrollTop ?? 0
        )
      );
    };
  }, []);

  const discoverGuildsHref = appDiscoverTabHref('guilds');

  useLayoutEffect(() => {
    if (!accountId) {
      setMyGuilds(null);
      setLoadError(null);
      return;
    }
    setMyGuilds(readMergedLauncherGuildMine(accountId));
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

    const loadMyGuilds = () => {
      void (async () => {
        try {
          const client = createReadOnlyOnSocialClient();
          const { items } = await client.query.groups.membershipsBy(
            accountId,
            {
              limit: GUILD_LAUNCHER_MINE_LIMIT,
            }
          );
          if (cancelled) return;
          const apiRows = items.map((row) =>
            guildSummaryCardFromMembership(row)
          );
          const next = mergeLauncherGuildMine(apiRows, accountId);
          setMyGuilds(next);
          setLoadError(null);

          const stillMissing = next.some(
            (card) =>
              !apiRows.some(
                (row) =>
                  row.groupId.trim().toLowerCase() ===
                  card.groupId.trim().toLowerCase()
              )
          );
          if (stillMissing && softRetry == null) {
            softRetry = window.setTimeout(() => {
              softRetry = undefined;
              loadMyGuilds();
            }, MY_GUILDS_SOFT_RETRY_MS);
          }
        } catch {
          if (cancelled) return;
          if (myGuildsRef.current != null) {
            setLoadError('Couldn’t refresh your guilds.');
            return;
          }
          setMyGuilds(null);
          setLoadError('Couldn’t load your guilds.');
        }
      })();
    };

    loadMyGuilds();
    return () => {
      cancelled = true;
      if (softRetry != null) window.clearTimeout(softRetry);
    };
  }, [accountId, retryKey]);

  const myGuildsReady = myGuilds !== null;
  const hasMineItems = (myGuilds?.length ?? 0) > 0;
  const showLatest = launcherHomeShowLatestSection({
    accountId,
    mineReady: myGuildsReady,
    hasMineItems,
    paintedMine: readMergedLauncherGuildMine(accountId),
  });

  useListScrollRestore(
    scrollRootRef,
    scrollMemoryRef,
    `${accountId ?? 'out'}:${myGuildsReady ? myGuilds.length : 'cold'}:${showLatest ? 'latest' : 'mine'}`
  );

  const headerActions = (
    <>
      <OsIconAction asChild ariaLabel="Discover Guilds">
        <Link href={discoverGuildsHref} scroll={false}>
          <SearchIcon aria-hidden className="glass-sheet-close-icon" />
        </Link>
      </OsIconAction>
      <OsRowAction
        className="os-header-commit"
        href={`${APP_GROUPS_PATH}/create`}
      >
        New guild
      </OsRowAction>
    </>
  );

  return (
    <OsAppScreen
      title="Guilds"
      dockBack
      backFallbackHref={OS_INDEX_LEAVE_HREF}
      glassChrome
      actions={headerActions}
      scrollRootRef={scrollRootRef}
    >
      <div className={LAUNCHER_HOME_PAGE_CLASS}>
        <LauncherHomeSection aria-label="My guilds">
          <LauncherHomeMineStatus
            connected={Boolean(accountId)}
            walletSettling={walletSettling}
            loading={!myGuildsReady}
            error={loadError}
            onRetry={() => setRetryKey((value) => value + 1)}
            emptyLoggedOut={launcherMineEmptyLoggedOut('guild')}
            emptyNone={launcherMineEmptyNone('guild')}
            loadingLabel="Loading your guilds…"
            loadingSkeleton={<LauncherMineRailSkeleton count={4} />}
            hasItems={hasMineItems}
          >
            <LauncherMineRail>
              {(myGuilds ?? []).map((guild) => {
                const title = guildDisplayName(guild.name, guild.groupId);
                return (
                  <LauncherMineCard
                    key={guild.groupId}
                    href={guildPath(guild.groupId)}
                    seedId={guild.groupId}
                    title={title}
                    bannerUrl={guild.bannerUrl}
                    markUrl={guild.badgeUrl}
                    markVariant="badge"
                    onIntent={() => {
                      writeGuildShellCache(guild.groupId, {
                        name: title,
                        bannerUrl: guild.bannerUrl,
                        badgeUrl: guild.badgeUrl,
                        accessGated: guild.accessGated,
                        memberDriven: guild.memberDriven,
                        description: guild.description ?? '',
                        topics: guild.topics ?? [],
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
              <GuildsLatestPostsPanel
                accountId={accountId}
                myGuilds={myGuilds}
              />
            </LauncherHomeSection>
          </>
        ) : null}
      </div>
    </OsAppScreen>
  );
}
