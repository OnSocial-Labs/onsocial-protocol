'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  LauncherHomeEmpty,
  LauncherHomeError,
  LauncherSocialPeekList,
  LauncherSocialPeekRow,
  LauncherSocialPeekSkeleton,
  LAUNCHER_PEEK_DISPLAY_LIMIT,
} from '@/components/launcher-home';
import { profileAvatarPriorityForIndex } from '@onsocial/ui';
import {
  fetchProtocolProposalPeeks,
  type ProtocolProposalPeek,
} from '@/features/protocol/protocol-feed-client';
import { statusLabel } from '@/features/protocol/protocol-card-view';
import type { ProtocolDaoProposalStatus } from '@/features/protocol/types';
import type { MyDaoMembership } from '@/features/protocol/my-daos-client';
import {
  PROTOCOL_PROPOSAL_PEEK_DAO_LIMIT,
  PROTOCOL_PROPOSAL_PEEK_LIMIT,
} from '@/features/protocol/protocol-proposal-peek-limits';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { daoPortfolioPath } from '@/lib/app-routes';
import {
  formatPostTimestamp,
  formatRelativePostTimestamp,
} from '@/lib/post-display';
import {
  readLauncherLatestSession,
  writeLauncherLatestSession,
} from '@/lib/launcher-latest-session';

const EXPLORE_DAO_LIMIT = PROTOCOL_PROPOSAL_PEEK_DAO_LIMIT;
const EXPLORE_PEEK_LIMIT = PROTOCOL_PROPOSAL_PEEK_LIMIT;

/** Prefer recently updated memberships when the peek fan-in cap bites. */
export function daoIdsForProposalPeeks(
  myDaos: MyDaoMembership[] | null,
  limit = EXPLORE_DAO_LIMIT
): string[] {
  if (!myDaos?.length) return [];
  return [...myDaos]
    .sort((a, b) => {
      const aAt = Date.parse(a.updatedAt);
      const bAt = Date.parse(b.updatedAt);
      const aOk = Number.isFinite(aAt) ? aAt : 0;
      const bOk = Number.isFinite(bAt) ? bAt : 0;
      if (bOk !== aOk) return bOk - aOk;
      return a.daoAccountId
        .trim()
        .toLowerCase()
        .localeCompare(b.daoAccountId.trim().toLowerCase());
    })
    .map((row) => row.daoAccountId.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, limit);
}

export type DaosExplorePeek = {
  key: string;
  daoAccountId: string;
  daoName: string;
  proposer: string;
  proposalId: number;
  label: string;
  statusLabel: string;
  createdAtMs: number;
  href: string;
};

function mapPeek(row: ProtocolProposalPeek): DaosExplorePeek {
  const status = String(row.status || 'InProgress');
  const createdAtMs = row.createdAt ? Date.parse(row.createdAt) : 0;
  return {
    key: `${row.daoAccountId}:${row.proposalId}`,
    daoAccountId: row.daoAccountId,
    daoName: row.daoName || row.daoAccountId,
    proposer: row.proposer?.trim() || row.daoAccountId,
    proposalId: row.proposalId,
    label: (row.label || `Proposal #${row.proposalId}`).trim().slice(0, 120),
    statusLabel: statusLabel(status as ProtocolDaoProposalStatus),
    createdAtMs: Number.isFinite(createdAtMs) ? createdAtMs : 0,
    href: daoPortfolioPath(row.daoAccountId, {
      proposal: row.proposalId,
    }),
  };
}

function daoContextLabel(peek: DaosExplorePeek): string {
  const named =
    peek.daoName.trim().toLowerCase() !==
    peek.daoAccountId.trim().toLowerCase();
  if (named) {
    return `${peek.daoName} · ${peek.statusLabel}`;
  }
  return `${peek.daoAccountId} · ${peek.statusLabel}`;
}

/**
 * Membership-scoped proposal peeks under DAOs Home.
 * One multi-DAO snapshot query (not N× full governance feeds).
 */
export function DaosExplorePanel({
  accountId,
  myDaos,
}: {
  accountId: string | null;
  myDaos: MyDaoMembership[] | null;
}) {
  const [peeks, setPeeks] = useState<DaosExplorePeek[] | null>(() =>
    readLauncherLatestSession('daos', accountId)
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
        kind: 'daos',
        accountId: accountIdRef.current,
        items: peeksRef.current,
      });
    };
  }, []);

  const daoIds = useMemo(
    () => daoIdsForProposalPeeks(myDaos, EXPLORE_DAO_LIMIT),
    [myDaos]
  );

  useEffect(() => {
    if (!accountId) {
      queueMicrotask(() => {
        setPeeks(null);
        setPending(false);
        setError(null);
      });
      return;
    }
    if (myDaos == null) {
      queueMicrotask(() => {
        const restored = readLauncherLatestSession<DaosExplorePeek>(
          'daos',
          accountId
        );
        setPeeks(restored);
        setPending(restored == null);
        setError(null);
      });
      return;
    }
    if (daoIds.length === 0) {
      queueMicrotask(() => {
        setPeeks([]);
        writeLauncherLatestSession({
          kind: 'daos',
          accountId,
          items: [],
        });
        setPending(false);
        setError(null);
      });
      return;
    }

    let cancelled = false;
    const restored = readLauncherLatestSession<DaosExplorePeek>(
      'daos',
      accountId
    );
    queueMicrotask(() => {
      if (cancelled) return;
      setPeeks(restored);
      setPending(restored == null);
      setError(null);
    });

    void (async () => {
      try {
        const rows = await fetchProtocolProposalPeeks(
          daoIds,
          EXPLORE_PEEK_LIMIT
        );
        if (cancelled) return;
        const mapped = rows.map(mapPeek);
        setPeeks(mapped);
        writeLauncherLatestSession({
          kind: 'daos',
          accountId,
          items: mapped,
        });
        setError(null);
        setPending(false);
      } catch (cause) {
        if (cancelled) return;
        setPending(false);
        if (peeksRef.current != null) return;
        setPeeks(null);
        setError(
          cause instanceof Error ? cause.message : 'Couldn’t load proposals.'
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, daoIds, myDaos, retryKey]);

  const visiblePeeks = useMemo(
    () => (peeks ?? []).slice(0, LAUNCHER_PEEK_DISPLAY_LIMIT),
    [peeks]
  );

  const proposerIds = useMemo(
    () => visiblePeeks.map((peek) => peek.proposer),
    [visiblePeeks]
  );
  const proposerProfiles = usePostAuthorProfiles(proposerIds);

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

  if (peeks == null && (myDaos == null || pending)) {
    return <LauncherSocialPeekSkeleton count={5} />;
  }

  if (daoIds.length === 0) {
    return null;
  }

  if (!peeks || peeks.length === 0) {
    return <LauncherHomeEmpty>No proposals yet.</LauncherHomeEmpty>;
  }

  // No See all: there is no multi-DAO proposals inbox; Discover DAOs is catalog find.
  return (
    <LauncherSocialPeekList aria-label="Latest proposals from your DAOs">
      {visiblePeeks.map((peek, index) => {
        const profile = proposerProfiles[peek.proposer];
        const timeLabel =
          peek.createdAtMs > 0
            ? formatRelativePostTimestamp(peek.createdAtMs)
            : null;

        return (
          <LauncherSocialPeekRow
            key={peek.key}
            href={peek.href}
            accountId={peek.proposer}
            profileName={profile?.displayName}
            avatarUrl={profile?.avatarUrl}
            contextLabel={daoContextLabel(peek)}
            timeLabel={timeLabel}
            timeTitle={
              peek.createdAtMs > 0
                ? formatPostTimestamp(peek.createdAtMs)
                : undefined
            }
            excerpt={peek.label}
            showDivider={index > 0}
            priority={profileAvatarPriorityForIndex(index)}
          />
        );
      })}
    </LauncherSocialPeekList>
  );
}
