import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import {
  peekPostAuthorProfile,
  seedPostAuthorProfiles,
  type PostAuthorProfile,
} from '@/hooks/use-post-author-profiles';

/** Cap settled warm roster reads so fans sheets do not retain every open forever. */
const PROFILE_LIST_ACCOUNTS_LIMIT = 32;

const profileListAccounts = createAppCache<ProfileListAccount[]>({
  name: 'profile-list-accounts',
  max: PROFILE_LIST_ACCOUNTS_LIMIT,
});

export function profileListAccountsCacheKey(
  accountIds: readonly string[],
  viewerAccountId: string | null
): string {
  const ids = [
    ...new Set(accountIds.map((id) => id.trim()).filter(Boolean)),
  ].sort((a, b) => a.localeCompare(b));
  const viewer = viewerAccountId?.trim() || '';
  return `${viewer}\0${ids.join('\n')}`;
}

async function fetchProfileListAccounts(
  accountIds: readonly string[],
  viewerAccountId: string | null
): Promise<ProfileListAccount[]> {
  const ids = [...new Set(accountIds.map((id) => id.trim()).filter(Boolean))];
  if (ids.length === 0) return [];

  const client = createReadOnlyOnSocialClient();
  const viewer = viewerAccountId?.trim() || '';
  const targets = viewer
    ? ids.filter((id) => !accountIdsEqual(id, viewer))
    : [];

  interface ViewerContext {
    viewerOutgoing: Array<{ targetAccount: string }>;
    viewerIncoming: Array<{ accountId: string }>;
    viewerEndorsements: Array<{ issuer: string }>;
    viewerOutgoingEndorsements: Array<{ target: string }>;
  }

  // Stats batch and viewer graph batch are independent — fire together.
  const [rows, viewerRes] = await Promise.all([
    client.query.profiles.statsForAccounts(ids),
    targets.length > 0
      ? client.query.graphql<ViewerContext>({
          query: `query FansRosterViewerContext($viewer: String!, $pageAccountIds: [String!]!) {
            viewerOutgoing: standingsCurrent(
              where: {
                accountId: {_eq: $viewer},
                targetAccount: {_in: $pageAccountIds}
              }
            ) { targetAccount }
            viewerIncoming: standingsCurrent(
              where: {
                targetAccount: {_eq: $viewer},
                accountId: {_in: $pageAccountIds}
              }
            ) { accountId }
            viewerEndorsements: endorsementsCurrent(
              where: {
                target: {_eq: $viewer},
                issuer: {_in: $pageAccountIds},
                operation: {_eq: "set"}
              }
            ) { issuer }
            viewerOutgoingEndorsements: endorsementsCurrent(
              where: {
                issuer: {_eq: $viewer},
                target: {_in: $pageAccountIds},
                operation: {_eq: "set"}
              }
            ) { target }
          }`,
          variables: { viewer, pageAccountIds: targets },
        })
      : Promise.resolve(null),
  ]);
  const byId = new Map(rows.map((row) => [row.accountId, row] as const));

  const viewerOutgoing = new Set(
    (viewerRes?.data?.viewerOutgoing ?? []).map((row) => row.targetAccount)
  );
  const viewerIncoming = new Set(
    (viewerRes?.data?.viewerIncoming ?? []).map((row) => row.accountId)
  );
  const endorsementIssuers = new Set(
    (viewerRes?.data?.viewerEndorsements ?? []).map((row) => row.issuer)
  );
  const endorsementTargets = new Set(
    (viewerRes?.data?.viewerOutgoingEndorsements ?? []).map((row) => row.target)
  );

  const seeds: PostAuthorProfile[] = [];
  const list = ids.map((accountId) => {
    const row = byId.get(accountId);
    const name = row?.name?.trim() || null;
    const avatarUrl = resolveProfileMediaUrl(row?.avatar ?? null);
    if (row) {
      seeds.push({
        accountId,
        displayName: name ?? '',
        avatarUrl,
        kind: row.kind,
        bio: row.bio,
        industry: row.industry,
      });
    }
    return {
      accountId,
      name,
      bio: row?.bio ?? null,
      avatarUrl,
      standingCount: Number(row?.standingCount ?? 0) || 0,
      standingWithCount: Number(row?.standingWithCount ?? 0) || 0,
      mutualStandingCount: Number(row?.mutualStandingCount ?? 0) || 0,
      endorsementsReceivedCount:
        Number(row?.endorsementsReceivedCount ?? 0) || 0,
      endorsementsGivenCount: Number(row?.endorsementsGivenCount ?? 0) || 0,
      viewerStanding: viewerOutgoing.has(accountId),
      theyStandWithViewer: viewerIncoming.has(accountId),
      targetEndorsedViewer: endorsementIssuers.has(accountId),
      viewerEndorsed: endorsementTargets.has(accountId),
      rowHydrated: true,
      kind: row?.kind ?? null,
      reputation:
        typeof row?.reputation === 'number' && row.reputation > 0
          ? row.reputation
          : undefined,
    } satisfies ProfileListAccount;
  });
  seedPostAuthorProfiles(seeds, { notify: true });
  return list;
}

/**
 * A copy of the stored row with the shared profile entity's name, avatar,
 * bio and kind, so an edit saved after this roster loaded still shows.
 */
function withProfileEntity(row: ProfileListAccount): ProfileListAccount {
  const entity = peekPostAuthorProfile(row.accountId);
  if (!entity) return { ...row };
  return {
    ...row,
    name: entity.displayName || null,
    avatarUrl: entity.avatarUrl,
    bio: entity.bio ?? null,
    kind: entity.kind ?? row.kind,
  };
}

/** Sync hit from a prior warm / open — null when nothing settled yet. */
export function peekProfileListAccounts(
  accountIds: readonly string[],
  viewerAccountId: string | null
): ProfileListAccount[] | null {
  const key = profileListAccountsCacheKey(accountIds, viewerAccountId);
  const hit = profileListAccounts.peek(key);
  return hit ? hit.map(withProfileEntity) : null;
}

/** pointerdown warm — fans / stands open with people already hydrated. */
export function warmProfileListAccounts(
  accountIds: readonly string[],
  viewerAccountId: string | null
): void {
  void loadProfileListAccounts(accountIds, viewerAccountId);
}

/**
 * Hydrate standing-style list rows for known account ids (one stats batch +
 * optional viewer graph batch). Same shape as Discover / standings lists.
 * Shares in-flight work and keeps a short settled warm cache.
 */
export async function loadProfileListAccounts(
  accountIds: readonly string[],
  viewerAccountId: string | null
): Promise<ProfileListAccount[]> {
  const key = profileListAccountsCacheKey(accountIds, viewerAccountId);
  const cached = profileListAccounts.get(key);
  if (cached) return cached.map(withProfileEntity);
  const rows = await profileListAccounts.load(key, () =>
    fetchProfileListAccounts(accountIds, viewerAccountId)
  );
  return rows.map(withProfileEntity);
}

/** Test helper — drop warm + in-flight profile roster reads. */
export function clearProfileListAccountsCache(): void {
  profileListAccounts.clear();
}
