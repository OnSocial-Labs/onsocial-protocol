import { ensureBrowserHistoryPatch } from '@/lib/browser-path';
import { getPlaceHistoryGuard } from '@/lib/place-history';
import { portfolioSwipeOpensPage } from '@/lib/portfolio-feed-reveal';
import { protocolFacePairSibling } from '@/lib/protocol-face-pair';
import {
  emptyPublicProfileFace,
  peekPublicProfileFace,
  readPublicProfileFace,
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
  type PublicProfileFaceSeedInput,
} from '@/lib/public-profile-face-seed';
import { peekPostAuthorProfile } from '@/hooks/use-post-author-profiles';
import {
  profileFaceLayoutsMatch,
  profileFaceMediaDecoded,
} from '@/lib/profile-face-decode';
import {
  abortProfilePlacePrefetch,
  prefetchProfilePlaceHref,
} from '@/lib/profile-place-prefetch';

/** History state marker for a frame-0 profile cover seat before Next commits. */
export const PROFILE_PLACE_COVER_STATE_KEY = 'onsocialProfilePlaceCover';

/** Max window to rewind a late App Router commit after early Back. */
const CANCELLED_OPEN_TTL_MS = 10_000;

export type ProfilePlaceOpenDetail = {
  href: string;
  accountId: string;
  seed: PublicProfileFaceSeed;
  originHref: string | null;
  hasCoverHistorySeat: boolean;
};

export type CancelledProfilePlaceOpen = {
  accountId: string;
  originHref: string;
};

export type ProfilePlaceRouter = {
  push: (href: string, options?: { scroll?: boolean }) => void;
  replace?: (href: string, options?: { scroll?: boolean }) => void;
};

let openPlace: ProfilePlaceOpenDetail | null = null;
let cancelledOpen: (CancelledProfilePlaceOpen & { at: number }) | null = null;
/** Last in-app profile open. Survives cover close so Back can still rewind. */
let lastPlaceOpen: {
  accountId: string;
  originHref: string;
  settled: boolean;
} | null = null;
const placeListeners = new Set<() => void>();

function currentBrowserHref(): string | null {
  if (typeof window === 'undefined' || !window.location?.pathname) return null;
  return `${window.location.pathname}${window.location.search ?? ''}`;
}

function normalizeTargetHref(href: string): string {
  const trimmed = href.trim();
  if (typeof window !== 'undefined' && window.location?.origin) {
    try {
      const url = new URL(trimmed, window.location.origin);
      if (url.origin === window.location.origin) {
        return `${url.pathname}${url.search}${url.hash}`;
      }
    } catch {
      /* keep raw href */
    }
  }
  return trimmed;
}

function readCoverSeatAccountId(): string | null {
  if (typeof window === 'undefined' || !window.history) return null;
  const state = window.history.state;
  if (!state || typeof state !== 'object') return null;
  const value = (state as Record<string, unknown>)[
    PROFILE_PLACE_COVER_STATE_KEY
  ];
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** True while our frame-0 cover history entry is still on top (before Next replaces it). */
export function isProfilePlaceCoverSeatLive(accountId?: string): boolean {
  const live = readCoverSeatAccountId();
  if (!live) return false;
  if (!accountId) return true;
  return live === accountId.trim().toLowerCase();
}

function canPushProfilePlaceCoverSeat(targetHref: string): boolean {
  if (typeof window === 'undefined') return false;
  if (
    typeof window.history?.pushState !== 'function' ||
    typeof window.location?.pathname !== 'string'
  ) {
    return false;
  }
  const current = currentBrowserHref();
  if (!current || current === targetHref.split('#')[0]) return false;
  const state = window.history.state;
  if (state && typeof state === 'object') {
    const record = state as Record<string, unknown>;
    if (
      record.onsocialPostLayer ||
      record.onsocialMediaFace ||
      record.osBackStack
    ) {
      return false;
    }
  }
  if (typeof window.addEventListener === 'function') {
    if (getPlaceHistoryGuard().depth > 0) return false;
  }
  return true;
}

function pushProfilePlaceCoverSeat(href: string, accountId: string): boolean {
  const targetHref = normalizeTargetHref(href);
  if (!canPushProfilePlaceCoverSeat(targetHref)) return false;
  const prev = window.history.state;
  const base =
    prev && typeof prev === 'object' && !Array.isArray(prev)
      ? { ...(prev as Record<string, unknown>) }
      : {};
  delete base.onsocialPostLayer;
  delete base.onsocialPostLayerDepth;
  delete base.onsocialMediaFace;
  delete base.onsocialMediaFaceKey;
  delete base.osBackStack;
  const coverState = {
    ...base,
    // Next's pushState wrapper passes __NA entries straight through without
    // resetting usePathname, and Next's HistoryUpdater upgrades a matching URL
    // in place via replaceState once the RSC commits (stripping this marker).
    __NA: true,
    [PROFILE_PLACE_COVER_STATE_KEY]: accountId,
  };
  if (typeof window.addEventListener === 'function') {
    ensureBrowserHistoryPatch();
  }
  if (isProfilePlaceCoverSeatLive()) {
    window.history.replaceState(coverState, '', targetHref);
  } else {
    window.history.pushState(coverState, '', targetHref);
  }
  return true;
}

function emitPlace(): void {
  for (const listener of placeListeners) listener();
}

export function subscribeProfilePlace(listener: () => void): () => void {
  placeListeners.add(listener);
  return () => {
    placeListeners.delete(listener);
  };
}

export function readProfilePlace(): ProfilePlaceOpenDetail | null {
  return openPlace;
}

export function closeProfilePlace(): void {
  if (!openPlace) return;
  openPlace = null;
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    delete document.documentElement.dataset.profilePlaceOpen;
  }
  emitPlace();
}

export function profileFaceAccountId(
  href: string | null | undefined
): string | null {
  const raw = (href ?? '').trim();
  if (!raw || !portfolioSwipeOpensPage(raw)) return null;
  const path = raw.split(/[?#]/)[0] ?? '';
  const match = /^\/@([^/]+)$/.exec(path);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]).trim().toLowerCase() || null;
  } catch {
    return match[1].trim().toLowerCase() || null;
  }
}

/**
 * Pair switches stay on the protocol pager. Same-face taps stay put.
 * Every other in-app profile href opens the cover.
 */
export function profilePlaceClickShouldOpen(
  pathname: string,
  href: string
): boolean {
  if (!isProfilePlaceOpenHref(href)) return false;
  const nextId = profileFaceAccountId(href);
  if (!nextId) return false;
  const currentId = profileFaceAccountId(pathname);
  if (currentId && currentId === nextId) return false;
  if (currentId && protocolFacePairSibling(currentId) === nextId) return false;
  return true;
}

/** Writing hops land on the face with `shelf=`; that is not a profile tap. */
export function isProfilePlaceOpenHref(
  href: string | null | undefined
): boolean {
  const accountId = profileFaceAccountId(href);
  if (!accountId) return false;
  const query = (href ?? '').split('#')[0]?.split('?')[1] ?? '';
  if (!query) return true;
  const params = new URLSearchParams(query);
  return !params.has('shelf');
}

export function resolveProfilePlaceSeed(
  accountId: string
): PublicProfileFaceSeed {
  const cached = readPublicProfileFace(accountId);
  const author = peekPostAuthorProfile(accountId);
  if (author) {
    seedPublicProfileFace({
      accountId,
      displayName: author.displayName,
      avatarUrl: author.avatarUrl,
      bio: author.bio,
      kind: author.kind,
      industry: author.industry,
    });
  }
  return (
    peekPublicProfileFace(accountId) ??
    cached ??
    emptyPublicProfileFace(accountId)
  );
}

export function requestProfilePlaceOpen(
  href: string,
  seedHint?: PublicProfileFaceSeedInput,
  options?: { pushCoverSeat?: boolean }
): boolean {
  if (typeof window === 'undefined') return false;
  if (!isProfilePlaceOpenHref(href)) return false;
  const accountId = profileFaceAccountId(href);
  if (!accountId) return false;
  cancelledOpen = null;
  if (seedHint) seedPublicProfileFace({ ...seedHint, accountId });
  const seed = resolveProfilePlaceSeed(accountId);
  const sameOpen = openPlace?.accountId === accountId ? openPlace : null;
  if (openPlace && !sameOpen) {
    abortProfilePlacePrefetch(openPlace.accountId);
  }
  const originHref =
    sameOpen?.originHref ??
    (openPlace && isProfilePlaceCoverSeatLive(openPlace.accountId)
      ? openPlace.originHref
      : currentBrowserHref());
  let hasCoverHistorySeat =
    sameOpen?.hasCoverHistorySeat || isProfilePlaceCoverSeatLive(accountId);
  if (!hasCoverHistorySeat && options?.pushCoverSeat !== false) {
    hasCoverHistorySeat = pushProfilePlaceCoverSeat(href, accountId);
  }
  if (sameOpen) {
    // Keep the live place identity so a Back already in flight does not
    // tear down the cover popstate listener mid-cancel.
    sameOpen.href = href;
    sameOpen.seed = seed;
    sameOpen.originHref = originHref;
    sameOpen.hasCoverHistorySeat = hasCoverHistorySeat;
    if (typeof document !== 'undefined' && document.documentElement?.dataset) {
      document.documentElement.dataset.profilePlaceOpen = accountId;
    }
    prefetchProfilePlaceHref(href);
    return true;
  }
  openPlace = { href, accountId, seed, originHref, hasCoverHistorySeat };
  lastPlaceOpen = {
    accountId,
    originHref: originHref ?? currentBrowserHref() ?? href,
    settled: false,
  };
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.profilePlaceOpen = accountId;
  }
  prefetchProfilePlaceHref(href);
  emitPlace();
  return true;
}

/**
 * Dismiss an open cover on Back before the destination route commits,
 * aborting its client prefetch and arming a guard against late RSC commits.
 */
export function cancelProfilePlaceOpen(): {
  accountId: string;
  originHref: string | null;
  hadCoverSeat: boolean;
} | null {
  const active = openPlace;
  if (!active) return null;
  const hadCoverSeat =
    active.hasCoverHistorySeat || isProfilePlaceCoverSeatLive(active.accountId);
  abortProfilePlacePrefetch(active.accountId);
  if (active.originHref) {
    cancelledOpen = {
      accountId: active.accountId,
      originHref: active.originHref,
      at: Date.now(),
    };
  }
  closeProfilePlace();
  return {
    accountId: active.accountId,
    originHref: active.originHref,
    hadCoverSeat,
  };
}

/**
 * Back already returned to the underlay. A later profile commit is the
 * in-flight hop landing again, even if the cover had already closed.
 */
export function noteProfileHopReturned(
  accountId: string,
  originHref: string
): void {
  const normalized = accountId.trim().toLowerCase();
  const origin = originHref.trim();
  if (!normalized || !origin) return;
  cancelledOpen = {
    accountId: normalized,
    originHref: origin,
    at: Date.now(),
  };
  if (lastPlaceOpen?.accountId === normalized) {
    lastPlaceOpen = { ...lastPlaceOpen, settled: false };
  }
  emitPlace();
}

/** Cover closed onto the live profile. Later Back is a normal history pop. */
export function markProfilePlaceOpenSettled(accountId: string): void {
  const normalized = accountId.trim().toLowerCase();
  if (!normalized || lastPlaceOpen?.accountId !== normalized) return;
  lastPlaceOpen = { ...lastPlaceOpen, settled: true };
}

export function readLastProfilePlaceOpen(): {
  accountId: string;
  originHref: string;
  settled: boolean;
} | null {
  return lastPlaceOpen;
}

/**
 * Browser Back left a profile whose App Router commit had not settled.
 * Arm the rewind even if the cover had already closed.
 */
export function noteUnsettledProfilePlaceReturned(
  landedHref: string
): CancelledProfilePlaceOpen | null {
  if (!lastPlaceOpen || lastPlaceOpen.settled) return null;
  const landed = landedHref.trim();
  if (!landed) return null;
  noteProfileHopReturned(lastPlaceOpen.accountId, landed);
  return {
    accountId: lastPlaceOpen.accountId,
    originHref: landed,
  };
}

/** User moved forward onto the profile again. Stop rewinding that face. */
export function clearCancelledProfilePlaceCommit(): void {
  if (!cancelledOpen) return;
  cancelledOpen = null;
  emitPlace();
}

/** Account whose cover open was cancelled before commit, while within the rewind window. */
export function readCancelledProfilePlaceAccountId(): string | null {
  if (!cancelledOpen) return null;
  if (Date.now() - cancelledOpen.at > CANCELLED_OPEN_TTL_MS) {
    cancelledOpen = null;
    return null;
  }
  return cancelledOpen.accountId;
}

/**
 * Read a cancelled-open record if Next.js commits the cancelled profile
 * anyway after the user already backed out. The guard stays armed so a
 * second late commit cannot paint that profile again. Clears only when the
 * window expires or the user leaves for a different screen.
 */
export function consumeCancelledProfilePlaceCommit(
  pathname: string
): CancelledProfilePlaceOpen | null {
  if (!cancelledOpen) return null;
  if (Date.now() - cancelledOpen.at > CANCELLED_OPEN_TTL_MS) {
    cancelledOpen = null;
    return null;
  }
  const landedAccount = profileFaceAccountId(pathname);
  if (landedAccount === cancelledOpen.accountId) {
    return {
      accountId: cancelledOpen.accountId,
      originHref: cancelledOpen.originHref,
    };
  }
  const originPath = cancelledOpen.originHref.split('?')[0] ?? '';
  if (pathname !== originPath) {
    cancelledOpen = null;
  }
  return null;
}

/**
 * One in-app profile open: paint the seeded face, then navigate.
 * Links still reach this through the host click listener; programmatic
 * callers use this helper so they do not skip the cover.
 */
export function openProfilePlace(
  router: ProfilePlaceRouter,
  href: string,
  options?: {
    replace?: boolean;
    scroll?: boolean;
    seed?: PublicProfileFaceSeedInput;
  }
): void {
  requestProfilePlaceOpen(href, options?.seed, {
    pushCoverSeat: !options?.replace,
  });
  const navigate =
    options?.replace && router.replace ? router.replace : router.push;
  if (options?.scroll === false) {
    navigate(href, { scroll: false });
    return;
  }
  navigate(href);
}

/** Profile hrefs open the cover; every other href navigates as usual. */
export function navigateAppHref(
  router: ProfilePlaceRouter,
  href: string,
  options?: { replace?: boolean; scroll?: boolean }
): void {
  if (isProfilePlaceOpenHref(href)) {
    openProfilePlace(router, href, options);
    return;
  }
  const navigate =
    options?.replace && router.replace ? router.replace : router.push;
  if (options?.scroll === false) {
    navigate(href, { scroll: false });
    return;
  }
  navigate(href);
}

/**
 * Pathname stays on the origin route until the destination RSC commits.
 * Close only after the path actually leaves this open.
 */
export function profilePlaceLeftOpen(input: {
  originPath: string;
  pathname: string;
  accountId: string;
}): boolean {
  const faceId = profileFaceAccountId(input.pathname);
  if (faceId === input.accountId) return false;
  if (input.pathname === input.originPath) return false;
  return true;
}

function cssEscapeAccount(accountId: string): string {
  return accountId.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function profilePlaceServerFaceReady(
  accountId: string,
  root: ParentNode = document
): boolean {
  if (root.querySelector('[data-account-not-found="true"]')) return true;
  const frames = root.querySelectorAll<HTMLElement>(
    `.portfolio-frame[data-page-account="${cssEscapeAccount(accountId)}"]`
  );
  let server: HTMLElement | null = null;
  for (const frame of frames) {
    if (frame.closest('[data-profile-place="true"]')) continue;
    if (!frame.querySelector('.portfolio-identity')) continue;
    server = frame;
    break;
  }
  if (!server) return false;
  const sibling = protocolFacePairSibling(accountId);
  if (sibling) {
    const pairFrames = root.querySelectorAll<HTMLElement>(
      `.portfolio-frame[data-page-account="${cssEscapeAccount(sibling)}"]`
    );
    let pairReady = false;
    for (const frame of pairFrames) {
      if (frame.closest('[data-profile-place="true"]')) continue;
      if (frame.querySelector('.portfolio-identity')) {
        pairReady = true;
        break;
      }
    }
    if (!pairReady) return false;
  }
  if (server.getAttribute('data-hero-layout') === 'unknown') return false;
  if (
    server.getAttribute('data-has-banner') === 'true' &&
    !server.querySelector(
      '.portfolio-profile-banner, .portfolio-avatar-cover, .portfolio-hero-video'
    )
  ) {
    return false;
  }
  const faceMedia = server.getAttribute('data-face-media');
  if (
    faceMedia !== 'late' &&
    (faceMedia === 'waiting' || !profileFaceMediaDecoded(server))
  ) {
    return false;
  }
  const cover = root.querySelector<HTMLElement>(
    '[data-profile-place="true"] .portfolio-frame'
  );
  if (cover && !profileFaceLayoutsMatch(cover, server)) return false;
  if (
    cover &&
    !cover.querySelector(
      '.portfolio-handle-marks .protocol-identity-mark-cluster.is-pending'
    ) &&
    server.querySelector(
      '.portfolio-handle-marks .protocol-identity-mark-cluster.is-pending'
    )
  ) {
    return false;
  }
  return true;
}

export function resetProfilePlaceForTests(): void {
  openPlace = null;
  cancelledOpen = null;
  lastPlaceOpen = null;
  placeListeners.clear();
}
