import type { PageMoodId, ProfileKind } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { isHeuristicDaoAccountId } from '@/lib/enrich-standing-with-dao';
import type { PageHeroSource, ResolvedPageHero } from '@/lib/page-data';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import type { ProfileSignals } from '@/lib/profile-signals';
import { writeViewerRelationship } from '@/lib/viewer-relationship-cache';

/**
 * Viewer-agnostic public face. Lists, feeds, and a previous visit write it.
 * Private messages and drafts never land here.
 */
export type PublicProfileFaceSeed = {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  kind: ProfileKind | null;
  isDao: boolean;
  moodId: PageMoodId | null;
  countsKnown: boolean;
  standingCount: number;
  standingWithCount: number;
  mutualStandingCount: number;
  endorsementsReceivedCount: number;
  endorsementsGivenCount: number;
  postCount: number;
  reputation: number | null;
  bannerUrl: string | null;
  bannerMedia: ResolvedPageHero | null;
  avatarMedia: ResolvedPageHero | null;
  links: unknown;
  linkNotes: Record<string, string> | null;
  linkLines: Record<string, string> | null;
  linkImages: Record<string, string> | null;
  heroSource: PageHeroSource | null;
};

export type PublicProfileFaceSeedInput = {
  accountId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  kind?: ProfileKind | null;
  isDao?: boolean;
  moodId?: PageMoodId | null;
  standingCount?: number;
  standingWithCount?: number;
  mutualStandingCount?: number;
  endorsementsReceivedCount?: number;
  endorsementsGivenCount?: number;
  postCount?: number;
  reputation?: number | null;
  bannerUrl?: string | null;
  bannerMedia?: ResolvedPageHero | null;
  avatarMedia?: ResolvedPageHero | null;
  links?: unknown;
  linkNotes?: Record<string, string> | null;
  linkLines?: Record<string, string> | null;
  linkImages?: Record<string, string> | null;
  heroSource?: PageHeroSource | null;
};

const faces = createAppCache<PublicProfileFaceSeed>({
  name: 'public-profile-face',
  max: 400,
  staleMs: 60_000,
});

function faceKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function knownCount(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Keep a richer stored string when a later write is a shorter subset of it. */
function mergePublicText(
  incoming: string | null | undefined,
  current: string | null | undefined
): string {
  const next = incoming?.trim() ?? '';
  const prev = current?.trim() ?? '';
  if (!next) return prev;
  if (!prev) return next;
  if (
    next.length < prev.length &&
    prev.toLowerCase().includes(next.toLowerCase())
  ) {
    return prev;
  }
  return next;
}

function mergeLinks(incoming: unknown, current: unknown): unknown {
  if (incoming == null) return current ?? null;
  if (Array.isArray(incoming) && incoming.length === 0) {
    return current ?? incoming;
  }
  if (
    typeof incoming === 'object' &&
    !Array.isArray(incoming) &&
    Object.keys(incoming as object).length === 0
  ) {
    return current ?? incoming;
  }
  return incoming;
}

function mergeFace(
  current: PublicProfileFaceSeed | undefined,
  input: PublicProfileFaceSeedInput
): PublicProfileFaceSeed | null {
  const accountId = faceKey(input.accountId);
  if (!accountId) return null;
  const displayName = mergePublicText(input.displayName, current?.displayName);
  const avatarUrl =
    mergePublicText(input.avatarUrl, current?.avatarUrl) || null;
  const bio = mergePublicText(input.bio, current?.bio) || null;
  const kind = input.kind ?? current?.kind ?? null;
  const isDao =
    input.isDao === true ||
    current?.isDao === true ||
    isHeuristicDaoAccountId(accountId);
  const moodId = input.moodId ?? current?.moodId ?? null;
  const countsKnown =
    current?.countsKnown === true ||
    knownCount(input.standingCount) ||
    knownCount(input.standingWithCount) ||
    knownCount(input.mutualStandingCount) ||
    knownCount(input.endorsementsReceivedCount) ||
    knownCount(input.endorsementsGivenCount) ||
    knownCount(input.postCount) ||
    input.reputation != null;
  return {
    accountId,
    displayName,
    avatarUrl,
    bio,
    kind,
    isDao,
    moodId,
    countsKnown,
    standingCount: knownCount(input.standingCount)
      ? Math.max(0, Math.floor(input.standingCount))
      : (current?.standingCount ?? 0),
    standingWithCount: knownCount(input.standingWithCount)
      ? Math.max(0, Math.floor(input.standingWithCount))
      : (current?.standingWithCount ?? 0),
    mutualStandingCount: knownCount(input.mutualStandingCount)
      ? Math.max(0, Math.floor(input.mutualStandingCount))
      : (current?.mutualStandingCount ?? 0),
    endorsementsReceivedCount: knownCount(input.endorsementsReceivedCount)
      ? Math.max(0, Math.floor(input.endorsementsReceivedCount))
      : (current?.endorsementsReceivedCount ?? 0),
    endorsementsGivenCount: knownCount(input.endorsementsGivenCount)
      ? Math.max(0, Math.floor(input.endorsementsGivenCount))
      : (current?.endorsementsGivenCount ?? 0),
    postCount: knownCount(input.postCount)
      ? Math.max(0, Math.floor(input.postCount))
      : (current?.postCount ?? 0),
    reputation:
      input.reputation !== undefined
        ? input.reputation
        : (current?.reputation ?? null),
    bannerUrl:
      mergePublicText(input.bannerUrl, current?.bannerUrl) || null,
    bannerMedia: input.bannerMedia ?? current?.bannerMedia ?? null,
    avatarMedia: input.avatarMedia ?? current?.avatarMedia ?? null,
    links: mergeLinks(input.links, current?.links),
    linkNotes: input.linkNotes ?? current?.linkNotes ?? null,
    linkLines: input.linkLines ?? current?.linkLines ?? null,
    linkImages: input.linkImages ?? current?.linkImages ?? null,
    heroSource: input.heroSource ?? current?.heroSource ?? null,
  };
}

export function seedPublicProfileFace(
  input: PublicProfileFaceSeedInput,
  options?: { notify?: boolean }
): void {
  const key = faceKey(input.accountId);
  if (!key) return;
  const next = mergeFace(faces.peek(key), input);
  if (!next) return;
  faces.set(key, next, { notify: options?.notify === true });
}

export function seedPublicProfileFaces(
  inputs: readonly PublicProfileFaceSeedInput[],
  options?: { notify?: boolean }
): void {
  const writes: Record<string, PublicProfileFaceSeed> = {};
  for (const input of inputs) {
    const key = faceKey(input.accountId);
    if (!key) continue;
    const next = mergeFace(writes[key] ?? faces.peek(key), input);
    if (next) writes[key] = next;
  }
  if (Object.keys(writes).length === 0) return;
  faces.setMany(writes, { notify: options?.notify === true });
}

export function peekPublicProfileFace(
  accountId: string
): PublicProfileFaceSeed | undefined {
  return faces.peek(faceKey(accountId));
}

export function readPublicProfileFace(
  accountId: string
): PublicProfileFaceSeed | undefined {
  return faces.get(faceKey(accountId));
}

export function publicProfileFaceCache(): typeof faces {
  return faces;
}

export function clearPublicProfileFaceCacheForTests(): void {
  faces.clear();
}

export function profileSignalsFromFaceSeed(
  seed: PublicProfileFaceSeed
): ProfileSignals {
  return {
    standingCount: seed.standingCount,
    standingWithCount: seed.standingWithCount,
    mutualStandingCount: seed.mutualStandingCount,
    endorsementsReceivedCount: seed.endorsementsReceivedCount,
    endorsementsGivenCount: seed.endorsementsGivenCount,
    postCount: seed.postCount,
    reputation:
      seed.reputation != null && seed.reputation > 0
        ? {
            reputation: seed.reputation,
            rank: 0,
            socialScore: 0,
            commitmentScore: 0,
            qualityScore: 0,
            consistencyScore: 0,
            scarcesScore: 0,
            confidenceScore: 0,
            totalPosts: seed.postCount,
            paidSupportSpenders: 0,
            uniqueInboundPeers: 0,
            uniqueScarceFans: 0,
            amplifyEvents: 0,
            lockMonths: 0,
          }
        : null,
  };
}

export function seedPublicProfileFaceFromListAccount(
  account: ProfileListAccount,
  viewerAccountId?: string | null
): void {
  seedPublicProfileFace({
    accountId: account.accountId,
    displayName: account.name,
    avatarUrl: account.avatarUrl,
    bio: account.bio,
    kind: account.kind,
    isDao: account.isDao,
    moodId: account.moodId ?? null,
    standingCount: account.standingCount,
    standingWithCount: account.standingWithCount,
    mutualStandingCount: account.mutualStandingCount,
    endorsementsReceivedCount: account.endorsementsReceivedCount,
    endorsementsGivenCount: account.endorsementsGivenCount,
    reputation: account.reputation ?? null,
  });
  const viewer = viewerAccountId?.trim() ?? '';
  const page = account.accountId.trim();
  if (!viewer || !page || viewer.toLowerCase() === page.toLowerCase()) return;
  writeViewerRelationship({
    pageAccountId: page,
    viewerAccountId: viewer,
    viewerStanding: Boolean(account.viewerStanding),
    theyStandWithViewer: Boolean(account.theyStandWithViewer),
    viewerEndorsed: Boolean(account.viewerEndorsed),
    viewerEndorsementTopics: [],
  });
}

export function emptyPublicProfileFace(
  accountId: string
): PublicProfileFaceSeed {
  const id = faceKey(accountId);
  return {
    accountId: id,
    displayName: '',
    avatarUrl: null,
    bio: null,
    kind: null,
    isDao: isHeuristicDaoAccountId(id),
    moodId: null,
    countsKnown: false,
    standingCount: 0,
    standingWithCount: 0,
    mutualStandingCount: 0,
    endorsementsReceivedCount: 0,
    endorsementsGivenCount: 0,
    postCount: 0,
    reputation: null,
    bannerUrl: null,
    bannerMedia: null,
    avatarMedia: null,
    links: null,
    linkNotes: null,
    linkLines: null,
    linkImages: null,
    heroSource: null,
  };
}
