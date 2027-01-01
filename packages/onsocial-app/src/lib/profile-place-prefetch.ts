import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';
import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { readE2eWalletAccountId } from '@/lib/e2e-wallet-account';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { fetchAuthorArticleWindow } from '@/lib/load-portfolio-writing';
import { profileFaceAccountId } from '@/lib/profile-place-open';
import {
  decodeProfileFaceAvatar,
  decodeProfileHero,
} from '@/lib/profile-face-decode';
import {
  peekPublicProfileFace,
  publicProfileFaceIsStale,
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { fetchDaoMembershipsClient } from '@/lib/fetch-dao-roles-client';
import { preloadOwnerPayoutMarks } from '@/lib/owner-payout-marks-cache';
import { fetchCollectionPreferIndexer } from '@/features/scarces/collections-data';
import { rememberCollectionView } from '@/features/scarces/collection-view-cache';
import { resolvePinnedDropHold } from '@/lib/portfolio-pin-hold';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import {
  readPageHeroSourceExplicit,
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
} from '@/lib/page-face';
import { resolvePageAvatarMode } from '@/lib/page-data';
import type { PublicPageConfig } from '@/lib/page-data';
import type { ProfileAboutPhoto } from '@/lib/profile-about-photos';
import type { ProfileSignals } from '@/lib/profile-signals';
import type { ResolvedPageHero } from '@/lib/page-data';
import type { OfferRecord, ProfileAboutAlign } from '@onsocial/sdk';

const prefetchInflight = createAppCache<true>({
  name: 'profile-place-prefetch',
  max: 64,
  idleMs: null,
});

const pinPrefetchInflight = createAppCache<true>({
  name: 'profile-place-pin-prefetch',
  max: 64,
  idleMs: null,
});

const articlePresenceChecked = createAppCache<true>({
  name: 'profile-article-presence-checked',
  max: 256,
  ttlMs: 60_000,
});

export function clearProfileArticlePresenceCheckedForTests(): void {
  articlePresenceChecked.clear();
}

/** Active AbortControllers for in-flight profile prefetches (cleared on settle). */
const activePrefetchControllers = createAppCache<AbortController>({
  name: 'profile-place-prefetch-abort',
  max: 64,
  idleMs: null,
});

type ShellFacePayload = {
  displayName?: string;
  avatarUrl?: string | null;
  bio?: string | null;
  kind?: PublicProfileFaceSeed['kind'];
  bannerUrl?: string | null;
  bannerMedia?: ResolvedPageHero | null;
  avatarMedia?: ResolvedPageHero | null;
  links?: unknown;
  location?: string | null;
  industry?: string | null;
  about?: string | null;
  lead?: string | null;
  aboutAlign?: ProfileAboutAlign | null;
  tags?: string[] | null;
  photoCount?: number | null;
  photos?: ProfileAboutPhoto[] | null;
  signals?: ProfileSignals | null;
};

function parsePageConfig(value: unknown): PublicPageConfig {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as PublicPageConfig;
      }
    } catch {
      return {};
    }
    return {};
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as PublicPageConfig;
  }
  return {};
}

async function fetchShellFace(
  accountId: string,
  signal?: AbortSignal
): Promise<ShellFacePayload | null> {
  const response = await fetch(
    `/api/profile/shell?accountId=${encodeURIComponent(accountId)}&face=1`,
    { cache: 'no-store', signal }
  );
  if (!response.ok) return null;
  return (await response.json().catch(() => null)) as ShellFacePayload | null;
}

async function fetchPageMain(
  accountId: string,
  signal?: AbortSignal
): Promise<PublicPageConfig> {
  const params = new URLSearchParams({ key: 'page/main', accountId });
  const response = await fetch(
    `${BROWSER_GATEWAY_PROXY}/data/get-one?${params}`,
    {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    }
  );
  if (!response.ok) return {};
  const entry = (await response.json().catch(() => null)) as {
    value?: unknown;
  } | null;
  return parsePageConfig(entry?.value);
}

async function fetchPrefetchOffers(
  accountId: string,
  signal?: AbortSignal
): Promise<OfferRecord[] | null> {
  const params = new URLSearchParams({ accountId });
  const response = await fetch(`/api/offers?${params.toString()}`, {
    cache: 'no-store',
    signal,
  });
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as {
    offers?: OfferRecord[];
  } | null;
  return Array.isArray(body?.offers) ? body.offers : null;
}

async function fetchPrefetchArticlePresence(
  accountId: string
): Promise<boolean | null> {
  const id = accountId.trim().toLowerCase();
  try {
    const os = createReadOnlyOnSocialClient();
    const page = await fetchAuthorArticleWindow(os, accountId);
    articlePresenceChecked.set(id, true);
    if (page.articles.length > 0) return true;
    if (page.hasMore) return null;
    return false;
  } catch {
    return null;
  }
}

function seedFromFill(
  accountId: string,
  shell: ShellFacePayload | null,
  config: PublicPageConfig,
  extras: {
    offers: OfferRecord[] | null;
    articlePresence: boolean | null;
  }
): void {
  if (
    !shell &&
    Object.keys(config).length === 0 &&
    extras.offers == null &&
    extras.articlePresence == null
  ) {
    return;
  }
  if (!shell && Object.keys(config).length === 0) {
    seedPublicProfileFace(
      {
        accountId,
        ...(extras.offers ? { offers: extras.offers, offersKnown: true } : {}),
        ...(extras.articlePresence !== null
          ? { articlePresence: extras.articlePresence }
          : {}),
      },
      { notify: true }
    );
    return;
  }
  // Empty page/main is still a finished read. The server face paints the
  // same defaults, so the cover must learn them or it never lifts.
  const avatarMode = resolvePageAvatarMode(config, null);
  const heroSource = readPageHeroSourceExplicit(config);
  const moodId = resolvePortfolioMood(config)
    .id as PublicProfileFaceSeed['moodId'];
  seedPublicProfileFace(
    {
      accountId,
      displayName: shell?.displayName,
      avatarUrl: shell?.avatarUrl,
      bio: shell?.bio,
      kind: shell?.kind,
      bannerUrl: shell?.bannerUrl,
      bannerMedia: shell?.bannerMedia ?? null,
      avatarMedia: shell?.avatarMedia ?? null,
      links: shell ? (shell.links ?? null) : undefined,
      linkNotes: config.linkNotes ?? null,
      linkLines: config.linkLines ?? null,
      linkImages: config.linkImages ?? null,
      moodId,
      avatarMode,
      heroSource,
      songId: readPinnedSongId(config),
      songStart: readPinnedSongStart(config),
      bookId: readPinnedBookId(config),
      pinsKnown: true,
      location: shell?.location,
      industry: shell?.industry,
      about: shell?.about,
      lead: shell?.lead,
      aboutAlign: shell?.aboutAlign,
      tags: shell?.tags,
      photoCount: shell?.photoCount,
      photos: shell?.photos,
      aboutKnown: Boolean(shell),
      standingCount: shell?.signals?.standingCount,
      standingWithCount: shell?.signals?.standingWithCount,
      mutualStandingCount: shell?.signals?.mutualStandingCount,
      endorsementsReceivedCount: shell?.signals?.endorsementsReceivedCount,
      endorsementsGivenCount: shell?.signals?.endorsementsGivenCount,
      postCount: shell?.signals?.postCount,
      reputation: shell?.signals?.reputation?.reputation ?? null,
      reputationRank: shell?.signals?.reputation?.rank ?? null,
      ...(extras.offers ? { offers: extras.offers, offersKnown: true } : {}),
      ...(extras.articlePresence !== null
        ? { articlePresence: extras.articlePresence }
        : {}),
    },
    { notify: true }
  );
}

function readKnownViewerAccountId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const stored = window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY)?.trim();
    if (stored) return stored;
  } catch {
    // ignore storage access errors
  }
  return readE2eWalletAccountId();
}

export function shouldPreloadOwnerPayoutMarks(accountId: string): boolean {
  const viewerAccountId = readKnownViewerAccountId();
  return Boolean(viewerAccountId && accountIdsEqual(viewerAccountId, accountId));
}

async function warmMedia(accountId: string): Promise<void> {
  const seed = peekPublicProfileFace(accountId);
  if (!seed) return;
  if (shouldPreloadOwnerPayoutMarks(accountId)) {
    preloadOwnerPayoutMarks(accountId);
  }
  if (seed.songId) {
    const songId = seed.songId;
    void fetchCollectionPreferIndexer(songId)
      .then(async (view) => {
        if (!view) return;
        rememberCollectionView(view);
        const holds = await resolvePinnedDropHold(
          accountId,
          songId,
          view.creatorId
        );
        if (holds == null) return;
        seedPublicProfileFace(
          { accountId, songHoldsCopy: holds },
          { notify: true }
        );
      })
      .catch(() => undefined);
  }
  if (seed.bookId) {
    const bookId = seed.bookId;
    void fetchCollectionPreferIndexer(bookId)
      .then(async (view) => {
        if (!view) return;
        rememberCollectionView(view);
        const holds = await resolvePinnedDropHold(
          accountId,
          bookId,
          view.creatorId
        );
        if (holds == null) return;
        seedPublicProfileFace(
          { accountId, bookHoldsCopy: holds },
          { notify: true }
        );
      })
      .catch(() => undefined);
  }
  const hero =
    seed.heroSource === 'avatar'
      ? seed.avatarMedia
      : seed.heroSource === 'banner'
        ? seed.bannerMedia
        : seed.heroSource === 'none'
          ? null
          : (seed.bannerMedia ?? seed.avatarMedia);
  await Promise.all([
    decodeProfileFaceAvatar(seed.avatarUrl).catch(() => undefined),
    decodeProfileHero(hero).catch(() => undefined),
  ]);
}

function pinHoldsKnown(seed: PublicProfileFaceSeed | undefined): boolean {
  return (
    (!seed?.songId || seed.songHoldsCopy != null) &&
    (!seed?.bookId || seed.bookHoldsCopy != null)
  );
}

/** Pins live on page/main. Seed them before the slower shell read returns. */
async function seedPinsFromPageMain(
  id: string,
  signal?: AbortSignal
): Promise<PublicPageConfig> {
  const config = await fetchPageMain(id, signal);
  if (signal?.aborted) return config;
  seedPublicProfileFace(
    {
      accountId: id,
      songId: readPinnedSongId(config),
      songStart: readPinnedSongStart(config),
      bookId: readPinnedBookId(config),
      pinsKnown: true,
    },
    { notify: true }
  );
  void warmMedia(id);
  return config;
}

async function fillProfilePlacePins(id: string): Promise<void> {
  const seed = peekPublicProfileFace(id);
  if (seed?.pinsKnown === true && pinHoldsKnown(seed)) {
    await warmMedia(id);
    return;
  }
  await seedPinsFromPageMain(id);
  await warmMedia(id);
}

async function fillProfilePlace(
  id: string,
  signal?: AbortSignal
): Promise<void> {
  if (signal?.aborted) return;
  const seed = peekPublicProfileFace(id);
  const layoutKnown = Boolean(seed?.avatarMode && seed?.heroSource);
  const moodKnown = seed?.moodId != null;
  const aboutPhotosMissing =
    Boolean(seed) && (seed?.photoCount ?? 0) > 0 && seed?.photos == null;
  const pinsKnown = seed?.pinsKnown === true;
  if (
    seed &&
    layoutKnown &&
    moodKnown &&
    pinsKnown &&
    pinHoldsKnown(seed) &&
    !publicProfileFaceIsStale(id) &&
    !aboutPhotosMissing
  ) {
    const needsArticlePresence =
      seed.articlePresence == null && !articlePresenceChecked.has(id);
    if (!seed.offersKnown || needsArticlePresence) {
      const [offers, articlePresence] = await Promise.all([
        seed.offersKnown
          ? Promise.resolve(null)
          : fetchPrefetchOffers(id, signal).catch(() => null),
        needsArticlePresence
          ? fetchPrefetchArticlePresence(id)
          : Promise.resolve(null),
      ]);
      if (signal?.aborted) return;
      seedFromFill(id, null, {}, { offers, articlePresence });
    }
    if (signal?.aborted) return;
    await warmMedia(id);
    return;
  }
  const pageMain = seedPinsFromPageMain(id, signal);
  const [shell, config, memberships, offers, articlePresence] =
    await Promise.all([
      fetchShellFace(id, signal).catch(() => null),
      pageMain.catch(() => ({}) as PublicPageConfig),
      fetchDaoMembershipsClient(id).catch(() => null),
      fetchPrefetchOffers(id, signal).catch(() => null),
      fetchPrefetchArticlePresence(id),
    ]);
  if (signal?.aborted) return;
  seedFromFill(id, shell, config, { offers, articlePresence });
  if (memberships) {
    seedPublicProfileFace({ accountId: id, memberships }, { notify: true });
  }
  await warmMedia(id);
}

/** Cancel an in-flight profile place prefetch when the user backs out early. */
export function abortProfilePlacePrefetch(accountId: string): void {
  const id = accountId.trim().toLowerCase();
  if (!id) return;
  const controller = activePrefetchControllers.get(id);
  if (controller) {
    activePrefetchControllers.delete(id);
    controller.abort();
  }
  prefetchInflight.delete(id);
}

/** Warm the public face, page config, and known hero/avatar URLs. */
export function prefetchProfilePlace(accountId: string): Promise<void> {
  const id = accountId.trim().toLowerCase();
  if (!id) return Promise.resolve();
  let ownedController: AbortController | null = null;
  return prefetchInflight
    .load(id, async () => {
      const controller = new AbortController();
      ownedController = controller;
      activePrefetchControllers.set(id, controller);
      try {
        await fillProfilePlace(id, controller.signal);
      } finally {
        if (activePrefetchControllers.get(id) === controller) {
          activePrefetchControllers.delete(id);
        }
      }
      return true as const;
    })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      if (
        !ownedController ||
        activePrefetchControllers.get(id) === ownedController ||
        !activePrefetchControllers.has(id)
      ) {
        prefetchInflight.delete(id);
      }
    });
}

export function prefetchProfilePlaceHref(href: string): void {
  const accountId = profileFaceAccountId(href);
  if (!accountId) return;
  void prefetchProfilePlace(accountId);
}

/** Warm only the pin and hold a visible profile link will need for Play. */
export function prefetchProfilePlacePins(accountId: string): Promise<void> {
  const id = accountId.trim().toLowerCase();
  if (!id) return Promise.resolve();
  return pinPrefetchInflight
    .load(id, async () => {
      await fillProfilePlacePins(id);
      return true as const;
    })
    .then(() => undefined)
    .catch(() => undefined)
    .finally(() => {
      pinPrefetchInflight.delete(id);
    });
}

export function prefetchProfilePlacePinsHref(href: string): void {
  const accountId = profileFaceAccountId(href);
  if (!accountId) return;
  void prefetchProfilePlacePins(accountId);
}

export function resetProfilePlacePrefetchForTests(): void {
  for (const key of activePrefetchControllers.keys()) {
    activePrefetchControllers.peek(key)?.abort();
  }
  activePrefetchControllers.clear();
  prefetchInflight.clear();
  pinPrefetchInflight.clear();
}
