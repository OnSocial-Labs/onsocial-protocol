import { portfolioSwipeOpensPage } from '@/lib/portfolio-feed-reveal';
import {
  emptyPublicProfileFace,
  peekPublicProfileFace,
  readPublicProfileFace,
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
import { peekPostAuthorProfile } from '@/hooks/use-post-author-profiles';

export type ProfilePlaceOpenDetail = {
  href: string;
  accountId: string;
  seed: PublicProfileFaceSeed;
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
    });
  }
  return (
    peekPublicProfileFace(accountId) ??
    cached ??
    emptyPublicProfileFace(accountId)
  );
}

export function requestProfilePlaceOpen(href: string): boolean {
  if (typeof window === 'undefined') return false;
  if (!isProfilePlaceOpenHref(href)) return false;
  const accountId = profileFaceAccountId(href);
  if (!accountId) return false;
  const seed = resolveProfilePlaceSeed(accountId);
  openPlace = { href, accountId, seed };
  if (typeof document !== 'undefined' && document.documentElement?.dataset) {
    document.documentElement.dataset.profilePlaceOpen = accountId;
  }
  emitPlace();
  return true;
}

export function requestProfilePlaceClose(): void {
  closeProfilePlace();
}
