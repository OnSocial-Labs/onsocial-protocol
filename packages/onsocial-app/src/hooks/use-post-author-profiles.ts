'use client';

import { useEffect, useMemo, useState } from 'react';
import type { ProfileKind, ProfileSearchRow } from '@onsocial/sdk';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import {
  resolvePageAvatarMode,
  type PublicPageConfig,
  type ResolvedPageHero,
} from '@/lib/page-data';
import {
  readPageHeroSourceExplicit,
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
} from '@/lib/page-face';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import {
  peekPublicProfileFace,
  seedPublicProfileFaces,
  type PublicProfileFaceSeedInput,
} from '@/lib/public-profile-face-seed';

export interface PostAuthorProfile {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  kind?: ProfileKind | null;
  bio?: string | null;
  industry?: string | null;
  /** Set by the owner's save: until then, fetched rows cannot overwrite it. */
  pinnedUntil?: number;
}

/** Longer than the indexer takes to show a saved profile. */
export const PROFILE_SAVE_PIN_MS = 2 * 60_000;

export function isProfileEntityPinned(
  profile: PostAuthorProfile,
  now = Date.now()
): boolean {
  return (profile.pinnedUntil ?? 0) > now;
}

/**
 * SPA lifetime LRU. Deep feed + quotes can touch hundreds of authors; without
 * a cap the map grows for the whole session and re-renders get heavier.
 * Sized above one working-set of posts (~120) with quote/ref authors.
 */
export const POST_AUTHOR_PROFILE_CACHE_LIMIT = 400;

/*
 * `null` is a confirmed miss. `usePostAuthorProfiles` snapshots the stamps
 * of its own ids, so a render picks up fresh seeds immediately, a write to
 * another author does not wake it, and an unchanged id list returns the same
 * record identity — that identity is what lets memoized feed cards skip
 * re-rendering.
 */
const profileCache = createAppCache<PostAuthorProfile | null>({
  name: 'post-author-profiles',
  max: POST_AUTHOR_PROFILE_CACHE_LIMIT,
});
const faceSummaryCache = createAppCache<true>({
  name: 'post-author-face-summaries',
  max: POST_AUTHOR_PROFILE_CACHE_LIMIT,
  ttlMs: 5 * 60_000,
});
const EMPTY_PROFILE_RECORD: Record<string, PostAuthorProfile> = {};

/** Test hook — module state must not leak between specs. */
export function clearPostAuthorProfileCache(): void {
  profileCache.clear();
  faceSummaryCache.clear();
}

export function postAuthorProfileCacheSize(): number {
  return profileCache.size;
}

/** Any author write. Components use `usePostAuthorProfiles`, which watches only its ids. */
export const subscribePostAuthorProfiles = profileCache.subscribe;

function toPostAuthorProfile(
  accountId: string,
  name?: string | null,
  avatar?: string | null,
  kind?: ProfileKind | null,
  bio?: string | null,
  industry?: string | null
): PostAuthorProfile | null {
  const displayName = name?.trim() ?? '';
  const avatarUrl = resolveProfileMediaUrl(avatar);
  const bioText = bio?.trim() ?? '';
  const industryText = industry?.trim() ?? '';
  if (!displayName && !avatarUrl && !kind && !bioText && !industryText)
    return null;
  return {
    accountId,
    displayName,
    avatarUrl,
    kind: kind ?? null,
    bio: bioText || null,
    industry: industryText || null,
  };
}

function readCachedProfiles(
  accountIds: string[]
): Record<string, PostAuthorProfile> {
  const out: Record<string, PostAuthorProfile> = {};
  for (const accountId of accountIds) {
    const cached = profileCache.peek(accountId);
    if (cached) out[accountId] = cached;
  }
  return out;
}

/** True once each id has been fetched (profile or confirmed miss). */
export function arePostAuthorProfilesResolved(accountIds: string[]): boolean {
  if (accountIds.length === 0) return true;
  return accountIds.every((accountId) => profileCache.has(accountId));
}

/** The shared profile entity for one account, without touching recency. */
export function peekPostAuthorProfile(
  accountId: string
): PostAuthorProfile | null | undefined {
  return profileCache.peek(accountId);
}

/**
 * Profiles for this render.
 *
 * `fromCache` is false for the server and hydration snapshot, so markup
 * never paints a name or avatar the browser does not have yet. The cache is
 * the profile entity: it wins, so a saved edit replaces an older fetch.
 * `fetched` only fills ids the cache has since evicted.
 */
export function selectPostAuthorProfiles(
  accountIds: string[],
  fromCache: boolean,
  fetched: Record<string, PostAuthorProfile> = EMPTY_PROFILE_RECORD
): Record<string, PostAuthorProfile> {
  if (accountIds.length === 0) return EMPTY_PROFILE_RECORD;
  if (!fromCache) return fetched;
  return { ...fetched, ...readCachedProfiles(accountIds) };
}

/**
 * The profile to store, merged over the cached one, or `null` when nothing
 * would change (the cached object then keeps its identity).
 */
function mergeAuthorSeed(
  profile: PostAuthorProfile,
  replace = false
): PostAuthorProfile | null {
  const displayName = profile.displayName.trim();
  const avatarUrl = resolveProfileMediaUrl(profile.avatarUrl);
  const bioText = profile.bio?.trim() ?? '';
  const industryText = profile.industry?.trim() ?? '';
  if (
    !replace &&
    !displayName &&
    !avatarUrl &&
    !profile.kind &&
    !bioText &&
    !industryText
  )
    return null;
  const existing = profileCache.peek(profile.accountId);
  if (!replace && existing && isProfileEntityPinned(existing)) {
    // A fetch older than the owner's save would bring the old name back.
    profileCache.get(profile.accountId);
    return null;
  }
  // Never downgrade a partial seed — Hot re-sort / reconcile can reseed
  // name-only rows and would wipe avatars that already loaded. A replace is
  // the owner's own save: a cleared field stays cleared.
  const merged: PostAuthorProfile = replace
    ? {
        accountId: profile.accountId,
        displayName,
        avatarUrl,
        kind: profile.kind ?? null,
        bio: bioText || null,
        industry: industryText || null,
        pinnedUntil: Date.now() + PROFILE_SAVE_PIN_MS,
      }
    : {
        accountId: profile.accountId,
        displayName: displayName || existing?.displayName || '',
        avatarUrl: avatarUrl || existing?.avatarUrl || null,
        kind: profile.kind ?? existing?.kind ?? null,
        bio: bioText || existing?.bio || null,
        industry: industryText || existing?.industry || null,
      };
  if (
    existing &&
    existing.displayName === merged.displayName &&
    existing.avatarUrl === merged.avatarUrl &&
    existing.kind === merged.kind &&
    existing.bio === merged.bio &&
    existing.industry === merged.industry &&
    existing.pinnedUntil === merged.pinnedUntil
  ) {
    // Touch LRU without a write — hot authors stay ahead of one-offs.
    profileCache.get(profile.accountId);
    return null;
  }
  return merged;
}

type SeedOptions = {
  notify?: boolean;
  /** The owner's saved profile: written as given, clearing empty fields. */
  replace?: boolean;
};

export function seedPostAuthorProfile(
  profile: PostAuthorProfile,
  options?: SeedOptions
): void {
  seedPostAuthorProfiles([profile], options);
}

export function peekPostAuthorKind(
  accountId: string
): ProfileKind | null | undefined {
  return profileCache.peek(accountId)?.kind;
}

export function peekPostAuthorBio(
  accountId: string
): string | null | undefined {
  return profileCache.peek(accountId)?.bio ?? undefined;
}

export function peekPostAuthorIndustry(
  accountId: string
): string | null | undefined {
  return profileCache.peek(accountId)?.industry ?? undefined;
}

/**
 * Seed writes only notify when the caller passes `{ notify: true }` —
 * render-phase callers must not (their snapshot reads already pick up the
 * write in the same pass). One notification per call, not per profile.
 */
export function seedPostAuthorProfiles(
  profiles: PostAuthorProfile[],
  options?: SeedOptions
): void {
  const writes: Record<string, PostAuthorProfile> = {};
  for (const profile of profiles) {
    const merged = mergeAuthorSeed(profile, options?.replace === true);
    if (merged) writes[profile.accountId] = merged;
  }
  profileCache.setMany(writes, { notify: options?.notify === true });
  seedPublicProfileFaces(
    Object.values(writes).map((profile) => ({
      accountId: profile.accountId,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      kind: profile.kind,
      industry: profile.industry,
    })),
    { notify: options?.notify === true }
  );
}

type FeedAuthorSeed = {
  accountId: string;
  authorName?: string | null;
  authorAvatar?: string | null;
  refAuthor?: string | null;
  refAuthorName?: string | null;
  refAuthorAvatar?: string | null;
};

export function seedPostAuthorProfilesFromFeed(
  posts: FeedAuthorSeed[],
  options?: { notify?: boolean }
): void {
  const profiles: PostAuthorProfile[] = [];
  for (const post of posts) {
    const cached = peekPostAuthorProfile(post.accountId);
    const main = toPostAuthorProfile(
      post.accountId,
      post.authorName,
      post.authorAvatar,
      cached?.kind,
      cached?.bio,
      cached?.industry
    );
    if (main) profiles.push(main);

    if (post.refAuthor) {
      const quotedCached = peekPostAuthorProfile(post.refAuthor);
      const quoted = toPostAuthorProfile(
        post.refAuthor,
        post.refAuthorName,
        post.refAuthorAvatar,
        quotedCached?.kind,
        quotedCached?.bio,
        quotedCached?.industry
      );
      if (quoted) profiles.push(quoted);
    }
  }
  seedPostAuthorProfiles(profiles, options);
}

async function fetchPostAuthorProfilesBatch(
  accountIds: string[]
): Promise<Record<string, PostAuthorProfile>> {
  const uniqueIds = Array.from(new Set(accountIds.filter(Boolean))).sort();
  if (uniqueIds.length === 0) return {};

  const loaded = await profileCache.loadMany(
    uniqueIds,
    fetchMissingPostAuthorProfiles
  );
  const out: Record<string, PostAuthorProfile> = {};
  for (const [accountId, profile] of Object.entries(loaded)) {
    if (profile) out[accountId] = profile;
  }
  return out;
}

/*
 * One `setMany` per batch: merged profiles over any seed that landed while it
 * was in flight, and a miss only where nothing was seeded. It retires each
 * key's pending load and wakes each watching card once.
 */
function storeFetchedAuthors(
  found: Record<string, PostAuthorProfile | null>
): Record<string, PostAuthorProfile | null> {
  const writes: Record<string, PostAuthorProfile | null> = {};
  for (const [accountId, profile] of Object.entries(found)) {
    if (profile) {
      const merged = mergeAuthorSeed(profile);
      if (merged) writes[accountId] = merged;
    } else if (!profileCache.has(accountId)) {
      writes[accountId] = null;
    }
  }
  profileCache.setMany(writes);
  const next: Record<string, PostAuthorProfile | null> = {};
  for (const accountId of Object.keys(found)) {
    next[accountId] = profileCache.peek(accountId) ?? null;
  }
  return next;
}

function resolveSearchRowHeroMedia(
  client: ReturnType<typeof createReadOnlyOnSocialClient>,
  accountId: string,
  field: 'avatar' | 'banner',
  raw: string | null | undefined
): ResolvedPageHero | null {
  if (!raw) return null;
  if (field === 'avatar' && typeof client.profiles?.avatarMedia === 'function') {
    return client.profiles.avatarMedia({
      accountId,
      avatar: raw,
      extra: {},
    });
  }
  if (field === 'banner' && typeof client.profiles?.bannerMedia === 'function') {
    return client.profiles.bannerMedia({
      accountId,
      banner: raw,
      extra: {},
    });
  }
  const url = resolveProfileMediaUrl(raw);
  return url ? { kind: 'image', url } : null;
}

function faceSeedFromSearchRow(
  client: ReturnType<typeof createReadOnlyOnSocialClient>,
  row: ProfileSearchRow
): PublicProfileFaceSeedInput {
  const avatarMedia = resolveSearchRowHeroMedia(
    client,
    row.accountId,
    'avatar',
    row.avatar
  );
  const bannerMedia = resolveSearchRowHeroMedia(
    client,
    row.accountId,
    'banner',
    row.banner
  );
  const avatarUrl =
    avatarMedia?.kind === 'image'
      ? avatarMedia.url
      : resolveProfileMediaUrl(row.avatar);
  const bannerUrl =
    bannerMedia?.kind === 'image'
      ? bannerMedia.url
      : resolveProfileMediaUrl(row.banner);
  const config =
    row.pageConfig && typeof row.pageConfig === 'object'
      ? (row.pageConfig as PublicPageConfig)
      : null;

  return {
    accountId: row.accountId,
    displayName: row.name?.trim() || null,
    avatarUrl,
    bannerUrl,
    avatarMedia,
    bannerMedia,
    bio: row.bio?.trim() || null,
    kind: row.kind ?? null,
    industry: row.industry?.trim() || null,
    standingCount: row.standingCount,
    standingWithCount: row.standingWithCount,
    mutualStandingCount: row.mutualStandingCount,
    endorsementsReceivedCount: row.endorsementsReceivedCount,
    endorsementsGivenCount: row.endorsementsGivenCount,
    reputation:
      typeof row.reputation === 'number' && row.reputation > 0
        ? row.reputation
        : null,
    ...(config != null
      ? {
          moodId: resolvePortfolioMood(config)
            .id as PublicProfileFaceSeedInput['moodId'],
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
  };
}

async function fetchMissingPostAuthorProfiles(
  missing: string[]
): Promise<Record<string, PostAuthorProfile | null>> {
  const client = createReadOnlyOnSocialClient();
  const found: Record<string, PostAuthorProfile | null> = {};
  let rows: ProfileSearchRow[];
  try {
    rows = await client.query.profiles.statsForAccounts(missing);
  } catch {
    // Older Graph deployments may not expose profileSearch yet. The raw
    // profilesCurrent view still provides enough data for post bylines.
    let profiles: Record<string, { name?: string; avatar?: string }> = {};
    try {
      profiles = await client.profiles.getMany(missing);
    } catch {
      // Keep the feed usable even when both Graph profile views are stale.
    }
    for (const accountId of missing) {
      const profile = profiles[accountId];
      found[accountId] = profile
        ? toPostAuthorProfile(accountId, profile.name, profile.avatar)
        : null;
    }
    return storeFetchedAuthors(found);
  }
  const byId = new Map(rows.map((row) => [row.accountId, row] as const));
  const faceSeeds: PublicProfileFaceSeedInput[] = [];

  for (const accountId of missing) {
    const row = byId.get(accountId);
    faceSummaryCache.set(accountId, true);
    if (row) {
      faceSeeds.push(faceSeedFromSearchRow(client, row));
    }
    found[accountId] = row
      ? toPostAuthorProfile(
          accountId,
          row.name,
          row.avatar,
          row.kind,
          row.bio,
          row.industry
        )
      : null;
  }
  if (faceSeeds.length > 0) {
    seedPublicProfileFaces(faceSeeds, { notify: true });
  }
  return storeFetchedAuthors(found);
}

/**
 * Warm portfolio face summaries (banner, mood, avatarMode, heroSource, signals)
 * for authors that were already seeded by name/avatar only (e.g. feed SSR).
 * One batched `statsForAccounts` call per unseen set.
 */
export function prefetchPublicProfileFaceSummaries(
  accountIds: string[]
): Promise<void> {
  const missing = Array.from(
    new Set(
      accountIds.filter((id) => {
        if (!id) return false;
        if (faceSummaryCache.has(id)) return false;
        const seed = peekPublicProfileFace(id);
        return !(seed?.pinsKnown === true && seed.moodId != null);
      })
    )
  ).sort();
  if (missing.length === 0) return Promise.resolve();
  return faceSummaryCache
    .loadMany(missing, async (ids) => {
      await fetchMissingPostAuthorProfiles(ids);
      const done: Record<string, true> = {};
      for (const id of ids) done[id] = true;
      return done;
    })
    .then(() => undefined)
    .catch(() => undefined);
}

/** Warm the author cache before a reader opens. Joins the feed's batch. */
export function prefetchPostAuthorProfiles(
  accountIds: string[]
): Promise<void> {
  const missing = accountIds.filter((id) => id && !profileCache.has(id));
  if (missing.length === 0) return Promise.resolve();
  return fetchPostAuthorProfilesBatch(missing).then(() => undefined);
}

export function usePostAuthorProfiles(
  accountIds: string[]
): Record<string, PostAuthorProfile> {
  const accountIdsKey = Array.from(new Set(accountIds.filter(Boolean)))
    .sort()
    .join('\n');
  const [fetched, setFetched] =
    useState<Record<string, PostAuthorProfile>>(EMPTY_PROFILE_RECORD);
  const [fetchedKey, setFetchedKey] = useState('');

  useEffect(() => {
    if (!accountIdsKey) return;

    let cancelled = false;

    void fetchPostAuthorProfilesBatch(accountIdsKey.split('\n')).then(
      (next) => {
        if (cancelled) return;
        setFetched(next);
        setFetchedKey(accountIdsKey);
      }
    );

    return () => {
      cancelled = true;
    };
  }, [accountIdsKey]);

  const stamps = useAppCacheKeys(profileCache, accountIdsKey);
  return useMemo(() => {
    const ids = accountIdsKey ? accountIdsKey.split('\n') : [];
    const activeFetched =
      fetchedKey === accountIdsKey ? fetched : EMPTY_PROFILE_RECORD;
    return selectPostAuthorProfiles(ids, stamps !== '', activeFetched);
  }, [accountIdsKey, stamps, fetched, fetchedKey]);
}
