import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import {
  hasuraFloat,
  hasuraSafeInt,
  materialiseProfileFromRows,
  profileAboutAlignFromMaterialised,
  profileIndustryFromMaterialised,
  profileKindFromMaterialised,
  profileLeadFromMaterialised,
  profileLocationFromMaterialised,
  type MaterialisedProfile,
  type OnSocial,
  type ProfileSearchRow,
} from '@onsocial/sdk';
import { ACTIVE_API_URL, ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { isArticlePost } from '@/lib/article-post-payload';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import { e2eGraphStubsAllowed } from '@/lib/e2e-graph-stubs';
import {
  PROFILE_EDGE_REVALIDATE_SECONDS,
  profileFaceCacheTag,
} from '@/lib/public-edge-cache';

type ProfileCurrentRow = Parameters<typeof materialiseProfileFromRows>[1][number];
import { profileAboutPhotosFromStored } from '@/lib/profile-about-photos';
import { resolveStoredProfileFaceAbout } from '@/lib/profile-bio-face';
import { profileIdentityTopics } from '@/lib/profile-identity-topics';
import { profilePinnedPostFromExtra } from '@/lib/profile-pinned-post';
import type { PublicPageConfig } from '@/lib/page-data';
import type { AppProfileShell } from '@/lib/profile-shell';
import type { ProfileReputation } from '@/lib/profile-signals';

interface PageCurrentRow {
  accountId: string;
  dataId: string;
  value: string;
  operation: string;
}

interface BatchReputationRow {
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

interface PortfolioFaceBatchResponse {
  profilesCurrent?: ProfileCurrentRow[];
  pagesCurrent?: PageCurrentRow[];
  profileSearch?: ProfileSearchRow[];
  reputationScores?: BatchReputationRow[];
  postsCurrentAggregate?: {
    aggregate?: { count?: number | null } | null;
  } | null;
  longformPosts?: Array<{ value: string }>;
}

export interface PortfolioFaceBatchResult {
  shell: AppProfileShell | null;
  pageConfig: PublicPageConfig | null;
  profileRow: ProfileSearchRow | null;
  reputation: ProfileReputation | null;
  postCount: number;
  articlePresence: boolean | null;
}

const LONGFORM_PRESENCE_SAMPLE = 8;

const PORTFOLIO_FACE_BATCH_QUERY = `query PortfolioFaceBatch($id: String!) {
  profilesCurrent(where: {accountId: {_eq: $id}}) {
    accountId field value blockHeight blockTimestamp operation
  }
  pagesCurrent(
    where: {accountId: {_eq: $id}, dataId: {_eq: "main"}}
    limit: 1
  ) {
    accountId dataId value operation
  }
  profileSearch(where: {accountId: {_eq: $id}}, limit: 1) {
    accountId name bio avatar banner industry openJobsCount
    standingCount standingWithCount mutualStandingCount
    endorsementsReceivedCount endorsementsGivenCount
    firstProfileTimestamp lastProfileBlock lastProfileTimestamp lastActivityBlock
  }
  reputationScores(where: {accountId: {_eq: $id}}, limit: 1) {
    reputation rank socialScore commitmentScore qualityScore
    consistencyScore scarcesScore confidenceScore totalPosts
    paidSupportSpenders uniqueInboundPeers uniqueScarceFans
    amplifyEvents lockMonths
  }
  postsCurrentAggregate(where: {
    accountId: {_eq: $id},
    parentPath: {_eq: ""},
    refType: {_neq: "repost"}
  }) {
    aggregate { count }
  }
  longformPosts: postsCurrent(
    where: {
      accountId: {_eq: $id},
      kind: {_eq: "longform"},
      parentPath: {_eq: ""},
      refType: {_neq: "repost"}
    }
    limit: ${LONGFORM_PRESENCE_SAMPLE}
    orderBy: [{blockHeight: DESC}]
  ) {
    value
  }
}`;

function coercedCount(value: unknown): number {
  return hasuraSafeInt(value) ?? 0;
}

function parsePageConfigRow(
  rows: PageCurrentRow[] | undefined
): PublicPageConfig | null {
  const row = rows?.[0];
  if (!row || row.operation !== 'set') return null;
  try {
    const parsed = JSON.parse(row.value) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as PublicPageConfig;
    }
  } catch {
    return {};
  }
  return {};
}

function parseReputationRow(
  rows: BatchReputationRow[] | undefined
): ProfileReputation | null {
  const row = rows?.[0];
  if (!row) return null;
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
}

export function buildProfileShellFromMaterialised(
  os: OnSocial,
  accountId: string,
  profile: MaterialisedProfile
): AppProfileShell {
  const location = profileLocationFromMaterialised(profile);
  const industry = profileIndustryFromMaterialised(profile);
  const kind = profileKindFromMaterialised(profile) ?? null;
  const lead = profileLeadFromMaterialised(profile);
  const aboutAlign = profileAboutAlignFromMaterialised(profile);
  const { face, about } = resolveStoredProfileFaceAbout(
    profile.bio,
    profile.about
  );
  return {
    accountId,
    name: profile.name ?? null,
    location: location || null,
    industry: industry || null,
    kind,
    bio: face.trim() || null,
    about: about.trim() || null,
    lead: lead || null,
    aboutAlign,
    avatarUrl: os.profiles.avatarUrl(profile),
    bannerUrl: os.profiles.bannerUrl(profile),
    avatarMedia: os.profiles.avatarMedia(profile),
    bannerMedia: os.profiles.bannerMedia(profile),
    links: profile.links,
    tags: profileIdentityTopics(profile.tags),
    photos: profileAboutPhotosFromStored(profile.photos, profile.extra.photos),
    hashtags: profile.hashtags ?? [],
    tickers: profile.tickers ?? [],
    mentions: profile.mentions ?? [],
    pinnedPost: profilePinnedPostFromExtra(profile.extra),
  };
}

class PortfolioFaceBatchEmptyError extends Error {}

async function fetchPortfolioFaceBatchUncached(
  id: string
): Promise<PortfolioFaceBatchResult | null> {
  try {
    const os = createServerOnSocialClient();
    const res = await os.query.graphql<PortfolioFaceBatchResponse>({
      query: PORTFOLIO_FACE_BATCH_QUERY,
      variables: { id },
    });
    const data = res.data;
    if (!data) return null;

    const profileRows = data.profilesCurrent ?? [];
    const materialised =
      profileRows.length > 0
        ? materialiseProfileFromRows(id, profileRows)
        : null;
    const shell = materialised
      ? buildProfileShellFromMaterialised(os, id, materialised)
      : null;

    const rawRow = data.profileSearch?.[0] ?? null;
    const profileRow = rawRow
      ? {
          ...rawRow,
          ...(shell?.kind ? { kind: shell.kind } : {}),
        }
      : null;

    const rawPostCount = data.postsCurrentAggregate?.aggregate?.count;
    const postCount =
      typeof rawPostCount === 'number' && Number.isFinite(rawPostCount)
        ? Math.max(0, Math.floor(rawPostCount))
        : 0;

    const longformRows = data.longformPosts ?? [];
    const articlePresence = longformRows.some((row) => isArticlePost(row))
      ? true
      : longformRows.length < LONGFORM_PRESENCE_SAMPLE
        ? false
        : null;

    return {
      shell,
      pageConfig: parsePageConfigRow(data.pagesCurrent),
      profileRow,
      reputation: parseReputationRow(data.reputationScores),
      postCount,
      articlePresence,
    };
  } catch {
    return null;
  }
}

async function readSharedPortfolioFaceBatch(
  id: string
): Promise<PortfolioFaceBatchResult | null> {
  try {
    const cachedRead = unstable_cache(
      async () => {
        const result = await fetchPortfolioFaceBatchUncached(id);
        if (!result) throw new PortfolioFaceBatchEmptyError();
        return result;
      },
      ['portfolio-face-batch-v1', ACTIVE_NEAR_NETWORK, ACTIVE_API_URL, id],
      {
        revalidate: PROFILE_EDGE_REVALIDATE_SECONDS,
        tags: [profileFaceCacheTag(id)],
      }
    );
    return await cachedRead();
  } catch (error) {
    if (error instanceof PortfolioFaceBatchEmptyError) {
      return null;
    }
    // Outside Next's incremental cache (e.g. unit tests / scripts), read live.
    return fetchPortfolioFaceBatchUncached(id);
  }
}

const loadPortfolioFaceBatchCached = cache(
  async (accountId: string): Promise<PortfolioFaceBatchResult | null> => {
    const id = accountId.trim();
    if (!id) return null;
    if (e2eGraphStubsAllowed()) {
      return fetchPortfolioFaceBatchUncached(id);
    }
    return readSharedPortfolioFaceBatch(id);
  }
);

/**
 * Fetch the full indexed portfolio face (shell, page/main config, search row,
 * reputation, root post count, and longform article presence) in ONE Hasura
 * round trip, memoized per React server request and shared across server
 * instances via Next's tagged data cache (`profile-face:<accountId>`).
 *
 * Returns `null` when the batched query fails so individual loaders can fall
 * back gracefully. Transient failures are never cached.
 */
export async function loadPortfolioFaceBatch(
  accountId: string,
  options?: { fresh?: boolean }
): Promise<PortfolioFaceBatchResult | null> {
  const id = accountId.trim();
  if (!id) return null;
  if (options?.fresh) {
    return fetchPortfolioFaceBatchUncached(id);
  }
  return loadPortfolioFaceBatchCached(id);
}
