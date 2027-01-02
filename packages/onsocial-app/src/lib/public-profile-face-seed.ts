import type {
  OfferRecord,
  PageMoodId,
  ProfileAboutAlign,
  ProfileKind,
} from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import { isHeuristicDaoAccountId } from '@/lib/enrich-standing-with-dao';
import {
  queuePublicProfileFacePersist,
  queuePublicProfileFacesPersist,
  readPersistedPublicProfileFaces,
  registerPublicProfileFaceMemoryClear,
  resetPublicProfileFaceIdbForTests,
} from '@/lib/public-profile-face-idb';
import type {
  PageAvatarMode,
  PageHeroSource,
  ResolvedPageHero,
} from '@/lib/page-data';
import type { ProfileAboutPhoto } from '@/lib/profile-about-photos';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import type { ProfileSignals } from '@/lib/profile-signals';
import type { ProtocolDaoMemberships } from '@/lib/protocol-dao-memberships';
import { writeViewerRelationship } from '@/lib/viewer-relationship-cache';

/**
 * Viewer-agnostic public face. Lists, feeds, and a previous visit write it.
 * Private messages and drafts never land here.
 * Unknown layout, counts, and depth stay unknown — never a guessed default.
 */
export type PublicProfileFaceSeed = {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  kind: ProfileKind | null;
  isDao: boolean;
  moodId: PageMoodId | null;
  avatarMode: PageAvatarMode | null;
  heroSource: PageHeroSource | null;
  countsKnown: boolean;
  standingCount: number | null;
  standingWithCount: number | null;
  mutualStandingCount: number | null;
  endorsementsReceivedCount: number | null;
  endorsementsGivenCount: number | null;
  postCount: number | null;
  reputation: number | null;
  reputationRank: number | null;
  bannerUrl: string | null;
  bannerMedia: ResolvedPageHero | null;
  avatarMedia: ResolvedPageHero | null;
  links: unknown;
  linksKnown: boolean;
  linkNotes: Record<string, string> | null;
  linkLines: Record<string, string> | null;
  linkImages: Record<string, string> | null;
  location: string | null;
  industry: string | null;
  about: string | null;
  lead: string | null;
  aboutAlign: ProfileAboutAlign | null;
  tags: string[] | null;
  photoCount: number | null;
  photos: ProfileAboutPhoto[] | null;
  offers: OfferRecord[] | null;
  offersKnown: boolean;
  articlePresence: boolean | null;
  aboutKnown: boolean;
  memberships: ProtocolDaoMemberships | null;
  songId: string | null;
  songStart: number | null;
  bookId: string | null;
  pinsKnown: boolean;
  songHoldsCopy: boolean | null;
  bookHoldsCopy: boolean | null;
};

export type PublicProfileFaceSeedInput = {
  accountId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  bio?: string | null;
  kind?: ProfileKind | null;
  isDao?: boolean;
  moodId?: PageMoodId | null;
  avatarMode?: PageAvatarMode | null;
  heroSource?: PageHeroSource | null;
  standingCount?: number | null;
  standingWithCount?: number | null;
  mutualStandingCount?: number | null;
  endorsementsReceivedCount?: number | null;
  endorsementsGivenCount?: number | null;
  postCount?: number | null;
  reputation?: number | null;
  reputationRank?: number | null;
  bannerUrl?: string | null;
  bannerMedia?: ResolvedPageHero | null;
  avatarMedia?: ResolvedPageHero | null;
  links?: unknown;
  linkNotes?: Record<string, string> | null;
  linkLines?: Record<string, string> | null;
  linkImages?: Record<string, string> | null;
  location?: string | null;
  industry?: string | null;
  about?: string | null;
  lead?: string | null;
  aboutAlign?: ProfileAboutAlign | null;
  tags?: string[] | null;
  photoCount?: number | null;
  photos?: ProfileAboutPhoto[] | null;
  offers?: OfferRecord[] | null;
  offersKnown?: boolean;
  articlePresence?: boolean | null;
  aboutKnown?: boolean;
  memberships?: ProtocolDaoMemberships | null;
  songId?: string | null;
  songStart?: number | null;
  bookId?: string | null;
  pinsKnown?: boolean;
  songHoldsCopy?: boolean | null;
  bookHoldsCopy?: boolean | null;
};

const faces = createAppCache<PublicProfileFaceSeed>({
  name: 'public-profile-face',
  max: 400,
  idleMs: null,
  staleMs: 60_000,
});

function faceKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function knownCount(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function mergeCount(
  incoming: number | null | undefined,
  current: number | null | undefined
): number | null {
  if (knownCount(incoming)) return Math.max(0, Math.floor(incoming));
  return current ?? null;
}

function allCountsKnown(seed: {
  standingCount: number | null;
  standingWithCount: number | null;
  mutualStandingCount: number | null;
  endorsementsReceivedCount: number | null;
  endorsementsGivenCount: number | null;
}): boolean {
  return (
    knownCount(seed.standingCount) &&
    knownCount(seed.standingWithCount) &&
    knownCount(seed.mutualStandingCount) &&
    knownCount(seed.endorsementsReceivedCount) &&
    knownCount(seed.endorsementsGivenCount)
  );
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

function mergeOptionalText(
  incoming: string | null | undefined,
  current: string | null | undefined
): string | null {
  if (incoming === undefined) return current ?? null;
  const merged = mergePublicText(incoming, current);
  return merged || null;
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
  const avatarMode = input.avatarMode ?? current?.avatarMode ?? null;
  const heroSource = input.heroSource ?? current?.heroSource ?? null;
  const standingCount = mergeCount(input.standingCount, current?.standingCount);
  const standingWithCount = mergeCount(
    input.standingWithCount,
    current?.standingWithCount
  );
  const mutualStandingCount = mergeCount(
    input.mutualStandingCount,
    current?.mutualStandingCount
  );
  const endorsementsReceivedCount = mergeCount(
    input.endorsementsReceivedCount,
    current?.endorsementsReceivedCount
  );
  const endorsementsGivenCount = mergeCount(
    input.endorsementsGivenCount,
    current?.endorsementsGivenCount
  );
  const postCount = mergeCount(input.postCount, current?.postCount);
  const linksKnown = current?.linksKnown === true || input.links !== undefined;
  const offersKnown =
    input.offersKnown === true ||
    current?.offersKnown === true ||
    input.offers !== undefined;
  const aboutKnown =
    input.aboutKnown === true ||
    current?.aboutKnown === true ||
    input.about !== undefined ||
    input.lead !== undefined ||
    input.tags !== undefined ||
    input.photoCount !== undefined ||
    input.photos !== undefined;
  return {
    accountId,
    displayName,
    avatarUrl,
    bio,
    kind,
    isDao,
    moodId,
    avatarMode,
    heroSource,
    countsKnown: allCountsKnown({
      standingCount,
      standingWithCount,
      mutualStandingCount,
      endorsementsReceivedCount,
      endorsementsGivenCount,
    }),
    standingCount,
    standingWithCount,
    mutualStandingCount,
    endorsementsReceivedCount,
    endorsementsGivenCount,
    postCount,
    reputation:
      input.reputation !== undefined
        ? input.reputation
        : (current?.reputation ?? null),
    reputationRank:
      input.reputationRank !== undefined
        ? input.reputationRank
        : (current?.reputationRank ?? null),
    bannerUrl: mergePublicText(input.bannerUrl, current?.bannerUrl) || null,
    bannerMedia: input.bannerMedia ?? current?.bannerMedia ?? null,
    avatarMedia: input.avatarMedia ?? current?.avatarMedia ?? null,
    links: mergeLinks(input.links, current?.links),
    linksKnown,
    linkNotes: input.linkNotes ?? current?.linkNotes ?? null,
    linkLines: input.linkLines ?? current?.linkLines ?? null,
    linkImages: input.linkImages ?? current?.linkImages ?? null,
    location: mergeOptionalText(input.location, current?.location),
    industry: mergeOptionalText(input.industry, current?.industry),
    about: mergeOptionalText(input.about, current?.about),
    lead: mergeOptionalText(input.lead, current?.lead),
    aboutAlign: input.aboutAlign ?? current?.aboutAlign ?? null,
    tags: input.tags ?? current?.tags ?? null,
    photos:
      input.photos !== undefined ? input.photos : (current?.photos ?? null),
    photoCount:
      input.photos != null
        ? input.photos.length
        : input.photoCount !== undefined
          ? input.photoCount
          : (current?.photoCount ?? null),
    offers: input.offers ?? current?.offers ?? null,
    offersKnown,
    articlePresence:
      input.articlePresence !== undefined
        ? input.articlePresence
        : (current?.articlePresence ?? null),
    aboutKnown,
    memberships: input.memberships ?? current?.memberships ?? null,
    songId:
      input.songId !== undefined ? input.songId : (current?.songId ?? null),
    songStart:
      input.songStart !== undefined
        ? input.songStart
        : (current?.songStart ?? null),
    bookId:
      input.bookId !== undefined ? input.bookId : (current?.bookId ?? null),
    pinsKnown:
      input.pinsKnown === true ||
      current?.pinsKnown === true ||
      input.songId !== undefined ||
      input.bookId !== undefined,
    songHoldsCopy: mergePinHold(
      input.songId,
      current?.songId,
      input.songHoldsCopy,
      current?.songHoldsCopy
    ),
    bookHoldsCopy: mergePinHold(
      input.bookId,
      current?.bookId,
      input.bookHoldsCopy,
      current?.bookHoldsCopy
    ),
  };
}

function mergePinHold(
  nextId: string | null | undefined,
  currentId: string | null | undefined,
  incoming: boolean | null | undefined,
  current: boolean | null | undefined
): boolean | null {
  if (incoming !== undefined) return incoming;
  if (nextId !== undefined && nextId !== (currentId ?? null)) return null;
  return current ?? null;
}

let idbHydrationStarted = false;
let idbHydrationEpoch = 0;

function discardHydratedPublicProfileFaces(): void {
  idbHydrationEpoch += 1;
  faces.clear();
}

registerPublicProfileFaceMemoryClear(discardHydratedPublicProfileFaces);

/**
 * Hydrate previously visited public profile faces from IndexedDB on browser
 * boot. Existing in-memory entries (e.g. fresher SSR/feed seeds) always win.
 */
export function hydratePublicProfileFacesFromIdb(): Promise<number> {
  if (idbHydrationStarted) return Promise.resolve(0);
  idbHydrationStarted = true;
  const epoch = idbHydrationEpoch;
  return readPersistedPublicProfileFaces()
    .then((persisted) => {
      if (epoch !== idbHydrationEpoch) return 0;
      if (persisted.length === 0) return 0;
      const writes: Record<string, PublicProfileFaceSeed> = {};
      for (const seed of persisted) {
        const key = faceKey(seed.accountId);
        if (!key || faces.peek(key)) continue;
        writes[key] = seed;
      }
      const count = Object.keys(writes).length;
      if (count > 0) {
        faces.setMany(writes, { notify: false });
      }
      return count;
    })
    .catch(() => 0);
}

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  void hydratePublicProfileFacesFromIdb();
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
  queuePublicProfileFacePersist(next);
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
  const values = Object.values(writes);
  if (values.length === 0) return;
  faces.setMany(writes, { notify: options?.notify === true });
  queuePublicProfileFacesPersist(values);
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

export function publicProfileFaceIsStale(accountId: string): boolean {
  return faces.stale(faceKey(accountId));
}

export function publicProfileFaceCache(): typeof faces {
  return faces;
}

export function clearPublicProfileFaceCacheForTests(): void {
  faces.clear();
  idbHydrationStarted = false;
  resetPublicProfileFaceIdbForTests();
}

export function publicProfileFaceLayoutKnown(
  seed: PublicProfileFaceSeed
): boolean {
  if (seed.avatarMode == null || seed.heroSource == null) return false;
  if (seed.heroSource === 'none') return true;
  if (seed.heroSource === 'avatar' || seed.avatarMode === 'cover') {
    return seed.avatarMedia != null || seed.aboutKnown === true;
  }
  return seed.bannerMedia != null || seed.aboutKnown === true;
}

export function publicProfileFaceAboutKnown(
  seed: PublicProfileFaceSeed
): boolean {
  return seed.aboutKnown === true;
}

export function profileSignalsFromFaceSeed(
  seed: PublicProfileFaceSeed
): ProfileSignals | null {
  if (!seed.countsKnown) return null;
  return {
    standingCount: seed.standingCount ?? 0,
    standingWithCount: seed.standingWithCount ?? 0,
    mutualStandingCount: seed.mutualStandingCount ?? 0,
    endorsementsReceivedCount: seed.endorsementsReceivedCount ?? 0,
    endorsementsGivenCount: seed.endorsementsGivenCount ?? 0,
    postCount: seed.postCount ?? 0,
    reputation:
      seed.reputation != null && seed.reputation > 0
        ? {
            reputation: seed.reputation,
            rank: seed.reputationRank ?? 0,
            socialScore: 0,
            commitmentScore: 0,
            qualityScore: 0,
            consistencyScore: 0,
            scarcesScore: 0,
            confidenceScore: 0,
            totalPosts: seed.postCount ?? 0,
            paidSupportSpenders: 0,
            uniqueInboundPeers: 0,
            uniqueScarceFans: 0,
            amplifyEvents: 0,
            lockMonths: 0,
          }
        : null,
  };
}

function listAccountCountsKnown(account: ProfileListAccount): boolean {
  if (account.rowHydrated === false) return false;
  return (
    knownCount(account.standingCount) &&
    knownCount(account.standingWithCount) &&
    knownCount(account.mutualStandingCount) &&
    knownCount(account.endorsementsReceivedCount) &&
    knownCount(account.endorsementsGivenCount)
  );
}

/** One writer for list rows, peeks, messages, and catalog faces. */
export function seedPublicProfileFaceFromListAccount(
  account: ProfileListAccount,
  viewerAccountId?: string | null
): void {
  const countsKnown = listAccountCountsKnown(account);
  seedPublicProfileFace({
    accountId: account.accountId,
    displayName: account.name,
    avatarUrl: account.avatarUrl,
    bio: account.bio,
    kind: account.kind,
    isDao: account.isDao,
    moodId: account.moodId ?? null,
    industry: account.industry,
    standingCount: countsKnown ? account.standingCount : undefined,
    standingWithCount: countsKnown ? account.standingWithCount : undefined,
    mutualStandingCount: countsKnown ? account.mutualStandingCount : undefined,
    endorsementsReceivedCount: countsKnown
      ? account.endorsementsReceivedCount
      : undefined,
    endorsementsGivenCount: countsKnown
      ? account.endorsementsGivenCount
      : undefined,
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
    avatarMode: null,
    heroSource: null,
    countsKnown: false,
    standingCount: null,
    standingWithCount: null,
    mutualStandingCount: null,
    endorsementsReceivedCount: null,
    endorsementsGivenCount: null,
    postCount: null,
    reputation: null,
    reputationRank: null,
    bannerUrl: null,
    bannerMedia: null,
    avatarMedia: null,
    links: null,
    linksKnown: false,
    linkNotes: null,
    linkLines: null,
    linkImages: null,
    location: null,
    industry: null,
    about: null,
    lead: null,
    aboutAlign: null,
    tags: null,
    photoCount: null,
    photos: null,
    offers: null,
    offersKnown: false,
    articlePresence: null,
    aboutKnown: false,
    memberships: null,
    songId: null,
    songStart: null,
    bookId: null,
    pinsKnown: false,
    songHoldsCopy: null,
    bookHoldsCopy: null,
  };
}
