'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ProfileSocialList } from '@/components/panels/profile-social-list';
import { useDiscoverPanel } from '@/features/discover/discover-panel-context';
import { isDiscoverPeopleSearchActive } from '@/features/discover/discover-omni-search';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  fetchStandingRecommendations,
  filterRecommendedPeek,
} from '@/lib/discover-recommended';
import { filterHiddenAuthors } from '@/lib/viewer-mute-block-filter';
import {
  getGlobalViewerBlockLedgerVersion,
  subscribeGlobalViewerBlockLedger,
} from '@/lib/viewer-block-global';
import {
  getGlobalViewerMuteLedgerVersion,
  subscribeGlobalViewerMuteLedger,
} from '@/lib/viewer-mute-global';
import { getGlobalViewerEndorsementLedger } from '@/lib/viewer-endorsement-global';
import { overlayViewerEndorsedOnAccounts } from '@/lib/viewer-endorsement-ledger';
import { useViewerEndorsement } from '@/hooks/use-viewer-endorsement';
import {
  loadDiscoverFaceTitles,
  withDiscoverFaceLines,
} from '@/lib/discover-face-line';
import type { ProfileListAccount } from '@/lib/profile-list-account';

export function DiscoverRecommendedPeek({
  onShownIdsChange,
}: {
  onShownIdsChange?: (accountIds: string[]) => void;
}) {
  const {
    viewerAccountId,
    isConnected,
    query,
    face,
    industry,
    isStandingPendingForTarget,
    handleUpdateStanding,
  } = useDiscoverPanel();
  const { endorsementSyncVersion } = useViewerEndorsement(
    'discover-recommended'
  );
  const [muteBlockSyncVersion, setMuteBlockSyncVersion] = useState(
    () =>
      getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
  );
  const [hydrated, setHydrated] = useState<{
    viewerId: string;
    rows: ProfileListAccount[];
  } | null>(null);
  const [faceTitles, setFaceTitles] = useState<{
    face: 'offers' | 'hiring';
    titles: Record<string, string>;
  } | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);
  const enabled =
    isConnected &&
    Boolean(viewerAccountId) &&
    !isDiscoverPeopleSearchActive(query);
  const rowsForViewer =
    hydrated && viewerAccountId && hydrated.viewerId === viewerAccountId
      ? hydrated.rows
      : null;

  useEffect(() => {
    const bump = () => {
      setMuteBlockSyncVersion(
        getGlobalViewerMuteLedgerVersion() + getGlobalViewerBlockLedgerVersion()
      );
    };
    const unsubMute = subscribeGlobalViewerMuteLedger(bump);
    const unsubBlock = subscribeGlobalViewerBlockLedger(bump);
    return () => {
      unsubMute();
      unsubBlock();
    };
  }, []);

  useEffect(() => {
    if (!enabled || !viewerAccountId) return;

    let cancelled = false;
    const client = createReadOnlyOnSocialClient();
    void fetchStandingRecommendations(client, viewerAccountId).then((rows) => {
      if (cancelled) return;
      setHydrated({ viewerId: viewerAccountId, rows });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, viewerAccountId]);

  const visible = useMemo(() => {
    void endorsementSyncVersion;
    void muteBlockSyncVersion;
    if (!enabled || rowsForViewer == null) return [];
    return filterRecommendedPeek(
      overlayViewerEndorsedOnAccounts(
        filterHiddenAuthors(rowsForViewer),
        getGlobalViewerEndorsementLedger()
      ),
      face,
      industry
    );
  }, [
    enabled,
    endorsementSyncVersion,
    face,
    industry,
    muteBlockSyncVersion,
    rowsForViewer,
  ]);
  const directoryLine = face === 'offers' || face === 'hiring' ? face : null;
  /*
   * Offers/Hiring filter already requires offerCount / openJobsCount from
   * hydrate — a post-filter count soft-fetch never sees null rows.
   */
  const listed = useMemo(() => {
    if (!directoryLine) return visible;
    const titles = faceTitles?.face === directoryLine ? faceTitles.titles : {};
    return withDiscoverFaceLines(visible, titles, directoryLine);
  }, [directoryLine, faceTitles, visible]);
  const directoryTitlesReady =
    !directoryLine ||
    visible.length === 0 ||
    (faceTitles != null && faceTitles.face === directoryLine);

  useEffect(() => {
    if (!directoryLine || visible.length === 0) {
      setFaceTitles(null);
      return;
    }
    setFaceTitles(null);
    let cancelled = false;
    const client = createReadOnlyOnSocialClient();
    void loadDiscoverFaceTitles(
      client,
      visible.map((row) => row.accountId),
      directoryLine
    )
      .then((titles) => {
        if (!cancelled) setFaceTitles({ face: directoryLine, titles });
      })
      .catch(() => {
        if (!cancelled) setFaceTitles({ face: directoryLine, titles: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [directoryLine, visible]);

  useEffect(() => {
    if (!directoryTitlesReady) {
      onShownIdsChange?.([]);
      return () => {
        onShownIdsChange?.([]);
      };
    }
    onShownIdsChange?.(listed.map((row) => row.accountId));
    return () => {
      onShownIdsChange?.([]);
    };
  }, [directoryTitlesReady, listed, onShownIdsChange]);

  // Pending / empty — never reserve flow (chrome spacing contract).
  if (
    !enabled ||
    rowsForViewer == null ||
    listed.length === 0 ||
    !directoryTitlesReady
  ) {
    return null;
  }
  return (
    <section
      className="discover-trending-section discover-recommended-peek"
      aria-label="Recommended"
    >
      <div className="discover-trending-section-head">
        <h2 className="discover-trending-heading">Recommended</h2>
      </div>
      <ProfileSocialList
        accounts={listed}
        listKey={`discover-recommended:${face}:${industry || '__any__'}`}
        viewerAccountId={viewerAccountId}
        showSolidarityBadge
        standingTimeMode="viewer-only"
        viewerRelationshipsLoading={false}
        canUpdateStandingFor={(account) =>
          isConnected &&
          Boolean(viewerAccountId) &&
          viewerAccountId !== account.accountId
        }
        isPendingFor={isStandingPendingForTarget}
        onUpdateStanding={(account, shouldStand) => {
          if (!viewerAccountId || viewerAccountId === account.accountId) {
            return;
          }
          if (shouldStand) {
            setHydrated((current) =>
              current == null
                ? current
                : {
                    viewerId: current.viewerId,
                    rows: current.rows.filter(
                      (row) => row.accountId !== account.accountId
                    ),
                  }
            );
          }
          void handleUpdateStanding(account, shouldStand);
        }}
        loadMoreSentinelRef={loadMoreRef}
        footerSummary={null}
        isLoadingMore={false}
        showLoadMoreSentinel={false}
        directoryLine={directoryLine ?? undefined}
      />
    </section>
  );
}
