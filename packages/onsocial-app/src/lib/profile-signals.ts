import { cache } from 'react';
import { hasuraFloat, hasuraSafeInt } from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { loadPortfolioFaceBatch } from '@/lib/load-portfolio-face-batch';

export interface ProfileReputation {
  reputation: number;
  rank: number;
  socialScore: number;
  commitmentScore: number;
  qualityScore: number;
  consistencyScore: number;
  scarcesScore: number;
  confidenceScore: number;
  totalPosts: number;
  paidSupportSpenders: number;
  uniqueInboundPeers: number;
  uniqueScarceFans: number;
  amplifyEvents: number;
  lockMonths: number;
}

export interface ProfileSignals {
  /** Stand with them (incoming). */
  standingCount: number;
  /** They stand with (outgoing). */
  standingWithCount: number;
  /** Solidarity (mutual). */
  mutualStandingCount: number;
  endorsementsReceivedCount: number;
  endorsementsGivenCount: number;
  postCount: number;
  reputation: ProfileReputation | null;
}

/**
 * Quiet face line when the full signals row is all zeros.
 * Omits a zero standing count and a zero post count.
 */
export function compactPortfolioFaceLine(input: {
  standingCount: number;
  postCount: number;
}): string | null {
  const standing = Math.max(0, Math.floor(input.standingCount) || 0);
  const posts = Math.max(0, Math.floor(input.postCount) || 0);
  const parts: string[] = [];
  if (standing > 0) {
    parts.push(`${standing.toLocaleString()} standing`);
  }
  if (posts > 0) {
    parts.push(`${posts.toLocaleString()} ${posts === 1 ? 'post' : 'posts'}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/**
 * Indexed post total, lifted by posts the page has already loaded when the
 * index count has not caught up.
 */
export function shownPortfolioPostCount(input: {
  indexedCount: number;
  loadedCount?: number;
  loadedKnown?: boolean;
}): number {
  const indexed = Number.isFinite(input.indexedCount)
    ? Math.max(0, Math.floor(input.indexedCount))
    : 0;
  if (!input.loadedKnown) return indexed;
  const loaded = Number.isFinite(input.loadedCount)
    ? Math.max(0, Math.floor(input.loadedCount ?? 0))
    : 0;
  if (loaded > 0) return Math.max(indexed, loaded);
  return indexed;
}

export interface VisiblePortfolioFaceSignals {
  standingIn: boolean;
  standingOut: boolean;
  mutual: boolean;
  endorseIn: boolean;
  endorseOut: boolean;
  reputation: boolean;
}

/** Face metrics that are above zero — zeros stay off the row. */
export function visiblePortfolioFaceSignals(
  signals: ProfileSignals
): VisiblePortfolioFaceSignals {
  return {
    standingIn: signals.standingCount > 0,
    standingOut: signals.standingWithCount > 0,
    mutual: signals.mutualStandingCount > 0,
    endorseIn: signals.endorsementsReceivedCount > 0,
    endorseOut: signals.endorsementsGivenCount > 0,
    reputation: Boolean(
      signals.reputation && signals.reputation.reputation > 0
    ),
  };
}

/** Caption under the face metrics — only the groups that painted. */
export function portfolioFaceSignalsCaption(
  signals: ProfileSignals
): string {
  const visible = visiblePortfolioFaceSignals(signals);
  const parts: string[] = [];
  if (visible.standingIn || visible.standingOut) parts.push('STANDING');
  if (visible.mutual) parts.push('SOLIDARITY');
  if (visible.endorseIn || visible.endorseOut) parts.push('ENDORSEMENTS');
  if (visible.reputation) parts.push('REPUTATION');
  return parts.join('·');
}

/** True when the face signals row has something worth showing (hide all-zero dormant). */
export function profileSignalsHaveFaceMetrics(
  signals: ProfileSignals,
  options?: { isDao?: boolean }
): boolean {
  if (options?.isDao) {
    return (
      signals.standingCount > 0 ||
      signals.standingWithCount > 0 ||
      signals.mutualStandingCount > 0
    );
  }

  return (
    signals.standingCount > 0 ||
    signals.standingWithCount > 0 ||
    signals.mutualStandingCount > 0 ||
    signals.endorsementsReceivedCount > 0 ||
    signals.endorsementsGivenCount > 0 ||
    Boolean(signals.reputation && signals.reputation.reputation > 0)
  );
}

function coercedCount(value: unknown): number {
  return hasuraSafeInt(value) ?? 0;
}

interface ReputationRow {
  reputation: string | number | null;
  rank: number | null;
  socialScore: string | number | null;
  commitmentScore: string | number | null;
  qualityScore: string | number | null;
  consistencyScore: string | number | null;
  scarcesScore: string | number | null;
  confidenceScore: string | number | null;
  totalPosts: number | null;
  paidSupportSpenders: number | null;
  uniqueInboundPeers: number | null;
  uniqueScarceFans: number | null;
  amplifyEvents: number | null;
  lockMonths: number | null;
}

async function fetchReputationRow(
  os: ReturnType<typeof createServerOnSocialClient>,
  accountId: string
): Promise<ProfileReputation | null> {
  try {
    const res = await os.query.graphql<{ reputationScores: ReputationRow[] }>({
      query: `query ProfileReputation($id: String!) {
        reputationScores(where: {accountId: {_eq: $id}}, limit: 1) {
          reputation rank socialScore commitmentScore qualityScore
          consistencyScore scarcesScore confidenceScore totalPosts
          paidSupportSpenders uniqueInboundPeers uniqueScarceFans
          amplifyEvents lockMonths
        }
      }`,
      variables: { id: accountId },
    });
    const row = res.data?.reputationScores?.[0];
    if (!row) {
      return null;
    }
    return {
      reputation: hasuraFloat(row.reputation),
      rank: coercedCount(row.rank),
      socialScore: hasuraFloat(row.socialScore),
      commitmentScore: hasuraFloat(row.commitmentScore),
      qualityScore: hasuraFloat(row.qualityScore),
      consistencyScore: hasuraFloat(row.consistencyScore),
      scarcesScore: hasuraFloat(row.scarcesScore),
      confidenceScore: hasuraFloat(row.confidenceScore),
      totalPosts: coercedCount(row.totalPosts),
      paidSupportSpenders: coercedCount(row.paidSupportSpenders),
      uniqueInboundPeers: coercedCount(row.uniqueInboundPeers),
      uniqueScarceFans: coercedCount(row.uniqueScarceFans),
      amplifyEvents: coercedCount(row.amplifyEvents),
      lockMonths: coercedCount(row.lockMonths),
    };
  } catch {
    return null;
  }
}

export const loadProfileSearchRow = cache(async (accountId: string) => {
  try {
    const batch = await loadPortfolioFaceBatch(accountId);
    if (batch) {
      return batch.profileRow;
    }
    const os = createServerOnSocialClient();
    return await os.query.profiles.lookup(accountId);
  } catch {
    return null;
  }
});

/** Posts tab total — same filters as the portfolio drawer, not the score. */
async function fetchAuthorPostCount(
  os: ReturnType<typeof createServerOnSocialClient>,
  accountId: string
): Promise<number> {
  try {
    const res = await os.query.graphql<{
      postsCurrentAggregate: {
        aggregate?: { count?: number | null } | null;
      };
    }>({
      query: `query ProfilePostCount($id: String!) {
        postsCurrentAggregate(where: {
          accountId: {_eq: $id},
          parentPath: {_eq: ""},
          refType: {_neq: "repost"}
        }) {
          aggregate { count }
        }
      }`,
      variables: { id: accountId },
    });
    const count = res.data?.postsCurrentAggregate?.aggregate?.count;
    return typeof count === 'number' && Number.isFinite(count)
      ? Math.max(0, Math.floor(count))
      : 0;
  } catch {
    return 0;
  }
}

export const fetchProfileSignals = cache(
  async (
    accountId: string,
    fresh = false
  ): Promise<ProfileSignals | null> => {
    try {
      const batch = await loadPortfolioFaceBatch(accountId, { fresh });
      if (batch && batch.profileRow) {
        const row = batch.profileRow;
        return {
          standingCount: coercedCount(row.standingCount),
          standingWithCount: coercedCount(row.standingWithCount),
          mutualStandingCount: coercedCount(row.mutualStandingCount),
          endorsementsReceivedCount: coercedCount(
            row.endorsementsReceivedCount
          ),
          endorsementsGivenCount: coercedCount(row.endorsementsGivenCount),
          postCount: batch.postCount,
          reputation: batch.reputation,
        };
      }

      const os = createServerOnSocialClient();
      const [row, reputation, standingCounts, postCount] = batch
        ? [
            batch.profileRow,
            batch.reputation,
            await os.query.standings.counts(accountId),
            batch.postCount,
          ]
        : await Promise.all([
            fresh
              ? os.query.profiles.lookup(accountId)
              : loadProfileSearchRow(accountId),
            fetchReputationRow(os, accountId),
            os.query.standings.counts(accountId),
            fetchAuthorPostCount(os, accountId),
          ]);

      const hasStandingActivity =
        standingCounts.incoming > 0 || standingCounts.outgoing > 0;

      if (!row && !reputation && !hasStandingActivity && postCount === 0) {
        return null;
      }

      const mutualStandingCount = row
        ? coercedCount(row.mutualStandingCount)
        : await os.query.standings.mutualCount(accountId);

      return {
        standingCount: row
          ? coercedCount(row.standingCount)
          : standingCounts.incoming,
        standingWithCount: row
          ? coercedCount(row.standingWithCount)
          : standingCounts.outgoing,
        mutualStandingCount,
        endorsementsReceivedCount: coercedCount(row?.endorsementsReceivedCount),
        endorsementsGivenCount: coercedCount(row?.endorsementsGivenCount),
        postCount,
        reputation,
      };
    } catch {
      return null;
    }
  }
);

export const fetchProfileReputation = cache(
  async (accountId: string): Promise<ProfileReputation | null> => {
    try {
      const os = createServerOnSocialClient();
      return await fetchReputationRow(os, accountId);
    } catch {
      return null;
    }
  }
);
