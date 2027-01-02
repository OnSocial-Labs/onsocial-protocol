import type {
  MaterialisedProfile,
  OnSocial,
  PageConfig,
  PageMoodId,
} from '@onsocial/sdk';
import type {
  DiscoverProfileSummary,
  DiscoverProfilesResponse,
} from '@/lib/discover-profiles';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import {
  resolvePageAvatarMode,
  type PublicPageConfig,
} from '@/lib/page-data';
import {
  readPageHeroSourceExplicit,
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
} from '@/lib/page-face';

type DiscoverPageResult = Awaited<
  ReturnType<OnSocial['query']['profiles']['discoverPage']>
>;

export async function mapDiscoverPageToResponse(
  os: OnSocial,
  page: DiscoverPageResult,
  query: string,
  limit: number,
  offset: number
): Promise<DiscoverProfilesResponse> {
  const viewerOutgoingByTarget = new Map(
    (page.viewer?.outgoing ?? []).map((row) => [row.targetAccount, row])
  );
  const viewerIncomingSet = new Set(page.viewer?.incomingAccountIds ?? []);
  const viewerEndorsementIssuerSet = new Set(
    page.viewer?.endorsementIssuers ?? []
  );
  const viewerEndorsementTargetSet = new Set(
    page.viewer?.endorsementTargets ?? []
  );

  let pageConfigs: Partial<Record<string, PageConfig>> | null = null;
  let moodIds: Partial<Record<string, PageMoodId>> = {};
  const accountIds = page.profiles.map((row) => row.accountId);
  if (accountIds.length > 0) {
    try {
      if (typeof os.query.pages.getConfigsForAccounts === 'function') {
        pageConfigs = await os.query.pages.getConfigsForAccounts(accountIds);
      } else {
        moodIds = await os.query.pages.getMoodIdsForAccounts(accountIds);
      }
    } catch {
      // Page config hints are optional.
    }
  }

  const profiles: DiscoverProfileSummary[] = page.profiles.map((row) => {
    const profile: MaterialisedProfile = {
      accountId: row.accountId,
      name: row.name ?? undefined,
      bio: row.bio ?? undefined,
      avatar: row.avatar ?? undefined,
      banner: row.banner ?? undefined,
      kind: row.kind,
      extra: {},
    };

    const outgoing = viewerOutgoingByTarget.get(row.accountId);
    const config = pageConfigs
      ? ((pageConfigs[row.accountId] ?? {}) as PublicPageConfig)
      : null;

    return {
      accountId: row.accountId,
      name: row.name ?? null,
      bio: row.bio ?? null,
      avatarUrl: os.profiles.avatarUrl(profile),
      bannerUrl: os.profiles.bannerUrl(profile),
      avatarMedia: os.profiles.avatarMedia(profile),
      bannerMedia: os.profiles.bannerMedia(profile),
      ...(config != null
        ? {
            avatarMode: resolvePageAvatarMode(config, null),
            heroSource: readPageHeroSourceExplicit(config),
            linkNotes: config.linkNotes ?? null,
            linkLines: config.linkLines ?? null,
            linkImages: config.linkImages ?? null,
            songId: readPinnedSongId(config),
            songStart: readPinnedSongStart(config),
            bookId: readPinnedBookId(config),
            pinsKnown: true,
          }
        : {}),
      kind: profile.kind ?? null,
      industry: row.industry ?? null,
      openJobsCount: row.openJobsCount ?? 0,
      offerCount: row.offerCount,
      reputation:
        typeof row.reputation === 'number' && row.reputation > 0
          ? row.reputation
          : undefined,
      standingCount: row.standingCount,
      standingWithCount: row.standingWithCount,
      mutualStandingCount: row.mutualStandingCount,
      endorsementsReceivedCount: row.endorsementsReceivedCount,
      endorsementsGivenCount: row.endorsementsGivenCount,
      moodId:
        config != null
          ? (resolvePortfolioMood(config).id as PageMoodId)
          : (moodIds[row.accountId] ?? 'protocol'),
      viewerStanding: Boolean(outgoing),
      theyStandWithViewer: viewerIncomingSet.has(row.accountId),
      targetEndorsedViewer: viewerEndorsementIssuerSet.has(row.accountId),
      viewerEndorsed: viewerEndorsementTargetSet.has(row.accountId),
      standingSince: outgoing?.since ?? null,
      standingBlockTimestamp: outgoing?.blockTimestamp ?? null,
    };
  });

  return {
    query,
    face: 'all',
    industry: '',
    craft: '',
    limit,
    offset,
    hasMore: page.profiles.length === limit,
    profiles,
  };
}
