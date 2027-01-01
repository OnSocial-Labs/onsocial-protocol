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
import { prefetchProfilePlaceHref } from '@/lib/profile-place-prefetch';

export type ProfilePlaceOpenDetail = {
  href: string;
  accountId: string;
  seed: PublicProfileFaceSeed;
};

export type ProfilePlaceRouter = {
  push: (href: string, options?: { scroll?: boolean }) => void;
  replace?: (href: string, options?: { scroll?: boolean }) => void;
};

let openPlace: ProfilePlaceOpenDetail | null = null;
const placeListeners = new Set<() => void>();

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
  seedHint?: PublicProfileFaceSeedInput
): boolean {
  if (typeof window === 'undefined') return false;
  if (!isProfilePlaceOpenHref(href)) return false;
  const accountId = profileFaceAccountId(href);
  if (!accountId) return false;
  if (seedHint) seedPublicProfileFace({ ...seedHint, accountId });
  const seed = resolveProfilePlaceSeed(accountId);
  openPlace = { href, accountId, seed };
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.profilePlaceOpen = accountId;
  }
  prefetchProfilePlaceHref(href);
  emitPlace();
  return true;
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
  requestProfilePlaceOpen(href, options?.seed);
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
  placeListeners.clear();
}
