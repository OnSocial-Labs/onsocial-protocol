import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';
import { BROWSER_GATEWAY_PROXY } from '@/lib/app-gateway-url';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { readE2eWalletAccountId } from '@/lib/e2e-wallet-account';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { fetchAuthorArticleWindow } from '@/lib/load-portfolio-writing';
import { fetchAccountOffers } from '@/lib/profile-offers';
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

const pageMainInflight = createAppCache<PublicPageConfig | null>({
  name: 'profile-place-page-main',
  max: 64,
  ttlMs: 30_000,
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
  pageConfig?: PublicPageConfig | null;
  offers?: OfferRecord[] | null;
  offersKnown?: boolean;
  articlePresence?: boolean | null;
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

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  throw new DOMException('The operation was aborted.', 'AbortError');
}

async function fetchPageMainUncached(
  accountId: string,
  signal?: AbortSignal
): Promise<PublicPageConfig | null> {
  throwIfAborted(signal);
  // Indexer-first read (pages_current); fall back to gateway RPC only when
  // the indexer client is unavailable or fails.
  try {
    const os = createReadOnlyOnSocialClient(signal ? { signal } : undefined);
    if (typeof os?.query?.pages?.getConfig === 'function') {
      const indexed = await os.query.pages.getConfig(accountId);
      throwIfAborted(signal);
      if (indexed != null) {
        return indexed as PublicPageConfig;
      }
      return {};
    }
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw error;
    }
    // Fall through to gateway proxy.
  }
  throwIfAborted(signal);
  const params = new URLSearchParams({ key: 'page/main', accountId });
  const response = await fetch(
    `${BROWSER_GATEWAY_PROXY}/data/get-one?${params}`,
    {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal,
    }
  );
  throwIfAborted(signal);
  if (!response.ok) return null;
  let entry: { value?: unknown } | null;
  try {
    entry = (await response.json()) as { value?: unknown } | null;
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) {
      throw error;
    }
    entry = null;
  }
  throwIfAborted(signal);
  return parsePageConfig(entry?.value);
}

async function fetchPageMain(
  accountId: string,
  signal?: AbortSignal
): Promise<PublicPageConfig | null> {
  const id = accountId.trim().toLowerCase();
  if (!id) return null;
  const cached = pageMainInflight.get(id);
  if (cached !== undefined) return cached;
  const value = await pageMainInflight.load(
    id,
    (loadSignal) => fetchPageMainUncached(id, loadSignal),
    signal ? { signal } : undefined
  );
  if (value == null) {
    pageMainInflight.delete(id);
  }
  return value;
}

async function fetchPrefetchOffers(
  accountId: string,
  signal?: AbortSignal
): Promise<OfferRecord[] | null> {
  try {
    return await fetchAccountOffers(accountId, signal);
  } catch {
    return null;
  }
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
  config: PublicPageConfig | null,
  extras: {
    offers: OfferRecord[] | null;
    articlePresence: boolean | null;
  }
): void {
  const hasConfig = config != null && Object.keys(config).length > 0;
  if (
    !shell &&
    !hasConfig &&
    extras.offers == null &&
    extras.articlePresence == null
  ) {
    return;
  }
  if (!shell && !hasConfig) {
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
  const configFields =
    config != null
      ? {
          linkNotes: config.linkNotes ?? null,
          linkLines: config.linkLines ?? null,
          linkImages: config.linkImages ?? null,
          moodId: resolvePortfolioMood(config)
            .id as PublicProfileFaceSeed['moodId'],
          avatarMode: resolvePageAvatarMode(config, null),
          heroSource: readPageHeroSourceExplicit(config),
          songId: readPinnedSongId(config),
          songStart: readPinnedSongStart(config),
          bookId: readPinnedBookId(config),
          pinsKnown: true,
        }
      : {};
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
      ...configFields,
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
  return Boolean(
    viewerAccountId && accountIdsEqual(viewerAccountId, accountId)
  );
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

/** Page config lives on page/main. Seed mood, layout hints, and pins before the slower shell read returns. */
async function seedPinsFromPageMain(
  id: string,
  signal?: AbortSignal
): Promise<PublicPageConfig | null> {
  const config = await fetchPageMain(id, signal);
  if (signal?.aborted) return config;
  if (!config) return config;
  seedPublicProfileFace(
    {
      accountId: id,
      moodId: resolvePortfolioMood(config)
        .id as PublicProfileFaceSeed['moodId'],
      avatarMode: resolvePageAvatarMode(config, null),
      heroSource: readPageHeroSourceExplicit(config),
      linkNotes: config.linkNotes ?? null,
      linkLines: config.linkLines ?? null,
      linkImages: config.linkImages ?? null,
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
  if (
    seed?.pinsKnown === true &&
    seed.moodId != null &&
    seed.avatarMode != null &&
    seed.heroSource != null &&
    pinHoldsKnown(seed)
  ) {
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
  const configKnown = Boolean(
    seed?.avatarMode &&
      seed?.heroSource &&
      seed?.moodId != null &&
      seed?.pinsKnown === true
  );
  const shellKnown = seed?.aboutKnown === true;
  const aboutPhotosMissing =
    Boolean(seed) && (seed?.photoCount ?? 0) > 0 && seed?.photos == null;
  const fresh = !publicProfileFaceIsStale(id);
  if (
    seed &&
    configKnown &&
    shellKnown &&
    pinHoldsKnown(seed) &&
    fresh &&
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
      seedFromFill(id, null, null, { offers, articlePresence });
    }
    if (signal?.aborted) return;
    await warmMedia(id);
    return;
  }
  // One round trip: /api/profile/shell?face=1 returns shell, signals,
  // pageConfig (pages_current), offers, and articlePresence together.
  const [shell, memberships] = await Promise.all([
    fetchShellFace(id, signal).catch(() => null),
    fetchDaoMembershipsClient(id).catch(() => null),
  ]);
  if (signal?.aborted) return;

  const shellHasConfig = Boolean(shell && 'pageConfig' in shell);
  const shellHasOffers = Boolean(
    shell && shell.offersKnown && Array.isArray(shell.offers)
  );
  const shellHasArticlePresence = Boolean(
    shell && typeof shell.articlePresence === 'boolean'
  );
  if (shellHasArticlePresence) {
    articlePresenceChecked.set(id, true);
  }

  // Fallback reads only when the shell payload did not supply a field.
  const [fallbackConfig, fallbackOffers, fallbackArticlePresence] =
    await Promise.all([
      shellHasConfig || (configKnown && fresh)
        ? Promise.resolve<PublicPageConfig | null>(null)
        : seedPinsFromPageMain(id, signal).catch(() => null),
      shellHasOffers || seed?.offersKnown
        ? Promise.resolve<OfferRecord[] | null>(null)
        : fetchPrefetchOffers(id, signal).catch(() => null),
      shellHasArticlePresence ||
      seed?.articlePresence != null ||
      articlePresenceChecked.has(id)
        ? Promise.resolve<boolean | null>(null)
        : fetchPrefetchArticlePresence(id),
    ]);
  if (signal?.aborted) return;

  const config: PublicPageConfig | null = shellHasConfig
    ? (shell?.pageConfig ?? {})
    : fallbackConfig;
  const offers = shellHasOffers ? (shell?.offers ?? null) : fallbackOffers;
  const articlePresence = shellHasArticlePresence
    ? (shell?.articlePresence ?? null)
    : fallbackArticlePresence;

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
  pageMainInflight.clear();
}
