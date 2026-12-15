'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CoverPeekDropRow,
  CoverPeekList,
} from '@/components/cover-peek/cover-peek';
import { CoverPeekListSkeleton } from '@/components/cover-peek/cover-peek-skeleton';
import {
  LauncherHomeEmpty,
  LauncherHomeError,
  LauncherPeekSeeAll,
  launcherPeekHasOverflow,
  LAUNCHER_PEEK_DISPLAY_LIMIT,
} from '@/components/launcher-home';
import type { AppView } from '@/features/scarces/apps-data';
import { collectionCurrentRowToView } from '@/features/scarces/collections-data';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { appDiscoverTabHref } from '@/features/discover/discover-tabs';
import { collectionPath } from '@/lib/app-routes';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  HUB_LAUNCHER_MINE_LIMIT,
  HUB_LAUNCHER_PEEK_FETCH_LIMIT,
} from '@/lib/launcher-hubs-mine';
import {
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';
import { formatSocialPeekStamp } from '@/lib/post-display';

export type HubDropPeek = {
  key: string;
  appId: string;
  hubName: string;
  creatorId: string;
  collectionId: string;
  title: string;
  mediaUrl: string | null;
  createdAtMs: number;
  href: string;
};

/**
 * Membership-scoped drop peeks under Hubs Home (one batched catalog query).
 * Cover lead — same row language as Discover Moving scarce peeks.
 */
export function HubsLatestDropsPanel({
  accountId,
  myHubs,
}: {
  accountId: string | null;
  myHubs: AppView[] | null;
}) {
  const [peeks, setPeeks] = useState<HubDropPeek[] | null>(() =>
    readLauncherLatestSession('hubs', accountId)
  );
  const [pending, setPending] = useState(peeks == null);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const accountIdRef = useRef(accountId);
  const peeksRef = useRef(peeks);

  useEffect(() => {
    accountIdRef.current = accountId;
    peeksRef.current = peeks;
  }, [accountId, peeks]);

  useEffect(() => {
    return () => {
      writeLauncherLatestSession({
        kind: 'hubs',
        accountId: accountIdRef.current,
        items: peeksRef.current,
      });
    };
  }, []);

  const hubIds = useMemo(() => {
    if (!myHubs) return [];
    return myHubs
      .map((row) => row.appId.trim())
      .filter(Boolean)
      .slice(0, HUB_LAUNCHER_MINE_LIMIT);
  }, [myHubs]);

  const hubNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const hub of myHubs ?? []) {
      map.set(hub.appId, hub.title.trim() || hub.appId);
    }
    return map;
  }, [myHubs]);

  useEffect(() => {
    if (!accountId) {
      queueMicrotask(() => {
        setPeeks(null);
        setPending(false);
        setError(null);
      });
      return;
    }
    if (myHubs == null) {
      queueMicrotask(() => {
        const restored = readLauncherLatestSession<HubDropPeek>(
          'hubs',
          accountId
        );
        setPeeks(restored);
        setPending(restored == null);
        setError(null);
      });
      return;
    }
    if (hubIds.length === 0) {
      queueMicrotask(() => {
        setPeeks([]);
        writeLauncherLatestSession({
          kind: 'hubs',
          accountId,
          items: [],
        });
        setPending(false);
        setError(null);
      });
      return;
    }

    let cancelled = false;
    const restored = readLauncherLatestSession<HubDropPeek>('hubs', accountId);
    queueMicrotask(() => {
      if (cancelled) return;
      setPeeks(restored);
      setPending(restored == null);
      setError(null);
    });

    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const rows = await client.query.scarces.collectionsCurrent({
          appIds: hubIds,
          limit: HUB_LAUNCHER_PEEK_FETCH_LIMIT,
        });
        if (cancelled) return;
        const mapped = rows
          .map((row) => {
            const view = collectionCurrentRowToView(row);
            if (!view) return null;
            const appId = view.appId?.trim() || '';
            const creatorId = view.creatorId?.trim();
            if (!creatorId) return null;
            return {
              key: `${appId}:${view.collectionId}`,
              appId,
              hubName: hubNameById.get(appId) ?? (appId || 'Hub'),
              creatorId,
              collectionId: view.collectionId,
              title: (view.title || view.collectionId).trim().slice(0, 120),
              mediaUrl: view.mediaUrl ?? null,
              createdAtMs: view.createdAtMs || 0,
              href: collectionPath(view.collectionId),
            } satisfies HubDropPeek;
          })
          .filter((row): row is HubDropPeek => row != null);
        setPeeks(mapped);
        writeLauncherLatestSession({
          kind: 'hubs',
          accountId,
          items: mapped,
        });
        setPending(false);
        setError(null);
      } catch (cause) {
        if (cancelled) return;
        setPending(false);
        if (peeksRef.current != null) return;
        setPeeks(null);
        setError(
          cause instanceof Error ? cause.message : 'Could not load drops.'
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, hubIds, hubNameById, myHubs, retryKey]);

  const visiblePeeks = useMemo(
    () => (peeks ?? []).slice(0, LAUNCHER_PEEK_DISPLAY_LIMIT),
    [peeks]
  );

  const discoverHubsHref = appDiscoverTabHref('hubs');
  const showSeeAll = launcherPeekHasOverflow(peeks?.length ?? 0);
  const now = useMemo(() => new Date(), [peeks]);

  if (!accountId) {
    return null;
  }

  if (error && peeks == null) {
    return (
      <LauncherHomeError
        message={error}
        onRetry={() => setRetryKey((value) => value + 1)}
      />
    );
  }

  if (peeks == null && (myHubs == null || pending)) {
    return <CoverPeekListSkeleton count={LAUNCHER_PEEK_DISPLAY_LIMIT} />;
  }

  if (hubIds.length === 0) {
    return null;
  }

  if (!peeks || peeks.length === 0) {
    return <LauncherHomeEmpty>Nothing new right now.</LauncherHomeEmpty>;
  }

  return (
    <CoverPeekList
      aria-label="Latest drops from your hubs"
      footer={
        showSeeAll ? (
          <LauncherPeekSeeAll href={discoverHubsHref} destination="discover" />
        ) : null
      }
    >
      {visiblePeeks.map((peek) => {
        const stamp =
          peek.createdAtMs > 0
            ? formatSocialPeekStamp(peek.createdAtMs, now)
            : null;
        const meta = [peek.hubName, stamp?.label].filter(Boolean).join(' · ');
        const title = peek.title.trim() || peek.collectionId;

        return (
          <CoverPeekDropRow
            key={peek.key}
            href={peek.href}
            initial={seedCollectionViewFromPeek({
              collectionId: peek.collectionId,
              title: peek.title,
              coverUrl: peek.mediaUrl,
              appId: peek.appId,
              creatorId: peek.creatorId,
            })}
            title={title}
            coverUrl={peek.mediaUrl}
            seedId={peek.collectionId}
            meta={meta || null}
            metaDateTime={stamp?.dateTime}
            metaTitle={stamp?.title}
          />
        );
      })}
    </CoverPeekList>
  );
}
