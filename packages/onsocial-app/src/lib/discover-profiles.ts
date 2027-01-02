import {
  PROFILE_INDUSTRY_MAX,
  discoverFaceSearchOptions,
  parseDiscoverFaceFilter,
  type DiscoverFaceFilter,
  type OnSocial,
  type PageMoodId,
  type ProfileDiscoverPageResult,
  type ProfileKind,
  type MaterialisedProfile,
  type ResolvedProfileMedia,
} from '@onsocial/sdk';
import type { PageAvatarMode, PageHeroSource } from '@/lib/page-data';
import {
  discoverProfileToProfileListAccount as toProfileListAccount,
  positiveListReputation,
  profileListAccountToStandingSummary,
  type ProfileListAccount,
} from '@/lib/profile-list-account';
import { PROFILE_EDITOR_MAX_TAG_LENGTH } from '@/lib/profile-tag-editor';

export const PROFILE_CRAFT_MAX = PROFILE_EDITOR_MAX_TAG_LENGTH;

export function normalizeDiscoverCraft(raw: string | null | undefined): string {
  return (raw ?? '')
    .trim()
    .replace(/^#+/, '')
    .toLowerCase()
    .slice(0, PROFILE_CRAFT_MAX);
}

/** People Discover filtered by About craft (`profile/tags`). */
export function discoverCraftPath(slug: string): string {
  const craft = normalizeDiscoverCraft(slug);
  const params = new URLSearchParams();
  params.set('tab', 'profiles');
  params.set('face', 'people');
  if (craft) params.set('craft', craft);
  return `/discover?${params.toString()}`;
}

/** House Discover — Orgs · industry or DAOs · industry, never Hiring. */
export function discoverIndustryPath(
  industry: string,
  kind: 'org' | 'dao' = 'org'
): string {
  const sector = industry.trim().slice(0, PROFILE_INDUSTRY_MAX);
  const params = new URLSearchParams();
  params.set('tab', 'profiles');
  params.set('face', kind === 'dao' ? 'daos' : 'orgs');
  if (sector) params.set('industry', sector);
  return `/discover?${params.toString()}`;
}

export interface DiscoverProfileSummary {
  accountId: string;
  name: string | null;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl?: string | null;
  avatarMedia?: ResolvedProfileMedia | null;
  bannerMedia?: ResolvedProfileMedia | null;
  avatarMode?: PageAvatarMode | null;
  heroSource?: PageHeroSource | null;
  linkNotes?: Record<string, string> | null;
  linkLines?: Record<string, string> | null;
  linkImages?: Record<string, string> | null;
  songId?: string | null;
  songStart?: number | null;
  bookId?: string | null;
  pinsKnown?: boolean;
  kind?: ProfileKind | null;
  industry?: string | null;
  openJobsCount?: number;
  offerCount?: number;
  /** Portfolio reputation score. Omitted at zero. */
  reputation?: number;
  /** Offer or role line on the Offers and Hiring faces. */
  faceLine?: string | null;
  standingCount: number;
  standingWithCount: number;
  mutualStandingCount: number;
  endorsementsReceivedCount: number;
  endorsementsGivenCount: number;
  moodId: PageMoodId;
  viewerStanding: boolean;
  theyStandWithViewer: boolean;
  targetEndorsedViewer: boolean;
  viewerEndorsed: boolean;
  /** Present when the viewer stands with this profile. */
  standingSince?: number | null;
  standingBlockTimestamp?: string | number | null;
}

export interface DiscoverProfilesResponse {
  query: string;
  face: DiscoverFaceFilter;
  industry: string;
  craft: string;
  limit: number;
  offset: number;
  hasMore: boolean;
  profiles: DiscoverProfileSummary[];
}

export interface DiscoverProfileFilters {
  face?: DiscoverFaceFilter;
  industry?: string;
  craft?: string;
}

export function parseDiscoverProfileFilters(params: {
  face?: string | null;
  industry?: string | null;
  craft?: string | null;
}): DiscoverProfileFilters {
  const craft = normalizeDiscoverCraft(params.craft);
  const face = craft ? 'people' : parseDiscoverFaceFilter(params.face);
  const industry =
    face === 'people' || face === 'offers'
      ? ''
      : (params.industry ?? '').trim().slice(0, PROFILE_INDUSTRY_MAX);
  return {
    face,
    ...(industry ? { industry } : {}),
    ...(craft ? { craft } : {}),
  };
}

export function applyDiscoverFilterParams(
  params: URLSearchParams,
  face: DiscoverFaceFilter,
  industry = '',
  craft = ''
): void {
  const craftTag = normalizeDiscoverCraft(craft);
  const nextFace = craftTag ? 'people' : face;
  if (nextFace === 'all') params.delete('face');
  else params.set('face', nextFace);
  const sector =
    nextFace === 'people' || nextFace === 'offers' ? '' : industry.trim();
  if (sector) params.set('industry', sector);
  else params.delete('industry');
  if (craftTag) params.set('craft', craftTag);
  else params.delete('craft');
}

export function discoverSearchOptionsFromFilters(
  filters: DiscoverProfileFilters = {}
) {
  return discoverFaceSearchOptions(
    filters.face ?? 'all',
    filters.industry,
    filters.craft
  );
}

export const DISCOVER_PAGE_SIZE = 24;

export async function fetchDiscoverProfiles(
  query: string,
  viewerAccountId: string | null,
  offset = 0,
  signal?: AbortSignal,
  filters: DiscoverProfileFilters = {}
): Promise<DiscoverProfilesResponse> {
  const params = new URLSearchParams();
  if (query.trim()) {
    params.set('q', query.trim());
  }
  if (viewerAccountId) {
    params.set('viewerAccountId', viewerAccountId);
  }
  applyDiscoverFilterParams(
    params,
    filters.face ?? 'all',
    filters.industry ?? '',
    filters.craft ?? ''
  );
  params.set('limit', String(DISCOVER_PAGE_SIZE));
  params.set('offset', String(offset));

  const response = await fetch(`/api/discover?${params.toString()}`, {
    signal,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error || `Discover failed (${response.status})`);
  }

  return (await response.json()) as DiscoverProfilesResponse;
}

export function discoverPageToProfileListAccounts(
  os: OnSocial,
  page: ProfileDiscoverPageResult
): ProfileListAccount[] {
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

  return page.profiles.map((row) => {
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
    return toProfileListAccount({
      accountId: row.accountId,
      name: row.name ?? null,
      bio: row.bio ?? null,
      avatarUrl: os.profiles.avatarUrl(profile),
      kind: profile.kind ?? null,
      industry: row.industry ?? null,
      openJobsCount: row.openJobsCount ?? 0,
      offerCount: row.offerCount,
      standingCount: row.standingCount,
      standingWithCount: row.standingWithCount,
      mutualStandingCount: row.mutualStandingCount,
      endorsementsReceivedCount: row.endorsementsReceivedCount,
      endorsementsGivenCount: row.endorsementsGivenCount,
      moodId: 'protocol',
      viewerStanding: Boolean(outgoing),
      theyStandWithViewer: viewerIncomingSet.has(row.accountId),
      targetEndorsedViewer: viewerEndorsementIssuerSet.has(row.accountId),
      viewerEndorsed: viewerEndorsementTargetSet.has(row.accountId),
      standingSince: outgoing?.since ?? null,
      standingBlockTimestamp: outgoing?.blockTimestamp ?? null,
      reputation: positiveListReputation(row.reputation),
    });
  });
}

export { toProfileListAccount as discoverProfileToProfileListAccount };

/** @deprecated Use {@link discoverProfileToProfileListAccount}. */
export function discoverProfileToStandingSummary(
  profile: DiscoverProfileSummary
) {
  return profileListAccountToStandingSummary(toProfileListAccount(profile));
}
