'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { cn } from './cn.js';
import { IpfsImg } from './ipfs-img.js';
import { ipfsImgOriginalUrl, ipfsImgVariantUrl } from './ipfs-img-variants.js';
import {
  markProfileAvatarSrcLoaded,
  profileAvatarCacheServerSnapshot,
  profileAvatarRequestIsLoaded,
  profileAvatarRequestUrl,
  subscribeProfileAvatarCache,
  type ProfileAvatarPriority,
  type ProfileAvatarRung,
} from './profile-avatar-cache.js';

export type ProfileAvatarSize = 'sm' | 'md' | 'lg' | 'face';
export type ProfileAvatarShape = 'circle' | 'squircle' | 'square';
/** `host` lets the surrounding surface own border, fill, size, and fallback. */
export type ProfileAvatarSeat = 'default' | 'host';
export type { ProfileAvatarPriority, ProfileAvatarRung };

export const profileAvatarClassName = 'profile-avatar';

export function profileAvatarSizeClassName(size: ProfileAvatarSize): string {
  return `profile-avatar--${size}`;
}

export function profileAvatarShapeClassName(
  shape: ProfileAvatarShape
): string | undefined {
  if (shape === 'circle') return undefined;
  return `profile-avatar--${shape}`;
}

export interface ProfileAvatarProps {
  src?: string | null;
  fallbackInitial?: string;
  /** Profile shell fetch in progress — show shimmer, not initials. */
  shellLoading?: boolean;
  size?: ProfileAvatarSize;
  /** Omit / circle keeps today’s look for renderers that do not know kind. */
  shape?: ProfileAvatarShape;
  /**
   * `list` requests the 128px rung. `face` requests 384px, and paints a
   * cached 128px first when that list image is already in this session.
   */
  rung?: ProfileAvatarRung;
  /** Eager + high fetch priority for the opening viewport. */
  priority?: ProfileAvatarPriority;
  /**
   * `host` drops the list chip chrome so a surface such as the portfolio
   * face or network map can paint its own frame.
   */
  seat?: ProfileAvatarSeat;
  /** Host fallback mark. Wins over initials when the photo is missing. */
  fallbackGlyph?: ReactNode;
  /** Host fallback letters. Wins over the first character of `fallbackInitial`. */
  fallbackText?: string;
  className?: string;
}

function imageReady(img: HTMLImageElement | null): boolean {
  return Boolean(img?.complete && img.naturalWidth > 0);
}

function rungForSize(
  size: ProfileAvatarSize,
  rung: ProfileAvatarRung | undefined
): ProfileAvatarRung {
  if (rung) return rung;
  return size === 'face' ? 'face' : 'list';
}

function decodeImageUrl(url: string): Promise<void> {
  const image = new Image();
  image.decoding = 'async';
  image.src = url;
  if (typeof image.decode === 'function') return image.decode();
  return new Promise((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error('avatar decode failed'));
  });
}

/** Decode the URL the face will paint, preferring the avif the picture asks for. */
export async function decodeProfileAvatarUrl(url: string): Promise<string> {
  const original = ipfsImgOriginalUrl(url);
  const widthMatch = /\/img\/(128|384)(?:\/(?:avif|webp))?\/ipfs\//.exec(url);
  const width =
    widthMatch?.[1] === '384' ? 384 : widthMatch?.[1] === '128' ? 128 : null;
  const candidates = [
    original && width
      ? ipfsImgVariantUrl(original, width, undefined, 'avif')
      : null,
    original && width
      ? ipfsImgVariantUrl(original, width, undefined, 'webp')
      : null,
    url,
  ].filter(
    (candidate, index, all): candidate is string =>
      Boolean(candidate) && all.indexOf(candidate) === index
  );
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      await decodeImageUrl(candidate);
      return candidate;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error('avatar decode failed');
}

export function ProfileAvatar({
  src = null,
  fallbackInitial,
  shellLoading = false,
  size = 'md',
  shape = 'circle',
  rung,
  priority = 'lazy',
  seat = 'default',
  fallbackGlyph,
  fallbackText,
  className,
}: ProfileAvatarProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const resolvedRung = rungForSize(size, rung);
  const listSrc = profileAvatarRequestUrl(src, 'list');
  const targetSrc = profileAvatarRequestUrl(src, resolvedRung);
  const listCached = useSyncExternalStore(
    subscribeProfileAvatarCache,
    () => profileAvatarRequestIsLoaded(src, 'list'),
    profileAvatarCacheServerSnapshot
  );
  const targetCached = useSyncExternalStore(
    subscribeProfileAvatarCache,
    () => profileAvatarRequestIsLoaded(src, resolvedRung),
    profileAvatarCacheServerSnapshot
  );
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [faceUpgradeReady, setFaceUpgradeReady] = useState(false);
  const prevSrcRef = useRef(src);

  useLayoutEffect(() => {
    const srcChanged = prevSrcRef.current !== src;
    prevSrcRef.current = src;
    if (srcChanged) {
      setMediaError(false);
      setMediaLoaded(false);
      setFaceUpgradeReady(false);
    }
    if (imageReady(imgRef.current)) {
      markProfileAvatarSrcLoaded(imgRef.current?.currentSrc || src);
      setMediaLoaded(true);
      if (
        resolvedRung === 'face' &&
        profileAvatarRequestIsLoaded(src, 'face')
      ) {
        setFaceUpgradeReady(true);
      }
    }
  }, [resolvedRung, src]);

  const reuseListOnFace =
    resolvedRung === 'face' &&
    Boolean(listSrc) &&
    listSrc !== targetSrc &&
    listCached &&
    !targetCached &&
    !faceUpgradeReady;
  const paintedSrc = reuseListOnFace ? listSrc : targetSrc;
  const paintedCached = reuseListOnFace ? listCached : targetCached;

  useEffect(() => {
    if (!reuseListOnFace || !targetSrc) return;
    let cancelled = false;
    void decodeProfileAvatarUrl(targetSrc).then(
      (loadedUrl) => {
        if (cancelled) return;
        markProfileAvatarSrcLoaded(loadedUrl);
        markProfileAvatarSrcLoaded(targetSrc);
        setFaceUpgradeReady(true);
        setMediaLoaded(true);
      },
      () => {
        /* Keep the sharp 128 until a later visit can load 384. */
      }
    );
    return () => {
      cancelled = true;
    };
  }, [reuseListOnFace, targetSrc]);

  const hasSrc = Boolean(src) && !mediaError;
  const showCached = paintedCached && hasSrc;
  const showShellLoading = shellLoading && !hasSrc;
  const showMediaLoading = hasSrc && !mediaLoaded && !showCached;
  const showShimmer = showShellLoading || showMediaLoading;
  const fallbackLetters = (fallbackText ?? fallbackInitial)?.trim() ?? '';
  const showGlyphFallback =
    !showShellLoading && !hasSrc && Boolean(fallbackGlyph);
  const showFallback =
    !showShellLoading &&
    !hasSrc &&
    !showGlyphFallback &&
    Boolean(fallbackLetters);
  const showEmptyFallback =
    !showShellLoading &&
    !hasSrc &&
    !showGlyphFallback &&
    !showFallback &&
    !shellLoading;
  const hostSeat = seat === 'host';
  const eager = priority === 'eager' || reuseListOnFace;

  return (
    <span
      className={cn(
        profileAvatarClassName,
        profileAvatarSizeClassName(size),
        profileAvatarShapeClassName(shape),
        hostSeat && 'profile-avatar--seat-host',
        showShimmer && 'is-media-loading',
        showShellLoading && 'is-shell-loading',
        (mediaLoaded || showCached) && 'is-loaded',
        showCached && 'is-cached',
        faceUpgradeReady && 'is-face-ready',
        className
      )}
      aria-hidden
      data-avatar-rung={resolvedRung}
      data-avatar-priority={priority}
      data-avatar-painted={reuseListOnFace ? 'list' : resolvedRung}
    >
      {showShimmer ? <span className="profile-avatar__shimmer" /> : null}
      {hasSrc && paintedSrc ? (
        <IpfsImg
          ref={imgRef}
          src={paintedSrc}
          alt=""
          className="profile-avatar__img"
          loading={eager ? 'eager' : 'lazy'}
          decoding={showCached ? 'sync' : 'async'}
          fetchPriority={eager ? 'high' : 'low'}
          onLoad={(event) => {
            markProfileAvatarSrcLoaded(
              event.currentTarget.currentSrc || paintedSrc || src
            );
            setMediaLoaded(true);
            if (!reuseListOnFace && resolvedRung === 'face') {
              setFaceUpgradeReady(true);
            }
          }}
          onError={() => setMediaError(true)}
        />
      ) : null}
      {showGlyphFallback ? (
        <span className="profile-avatar__fallback profile-avatar__fallback--glyph">
          {fallbackGlyph}
        </span>
      ) : null}
      {showFallback ? (
        <span className="profile-avatar__fallback">
          <span className="profile-avatar__initial">
            {fallbackText?.trim()
              ? fallbackText.trim()
              : fallbackLetters.charAt(0).toUpperCase()}
          </span>
        </span>
      ) : null}
      {showEmptyFallback ? (
        <span className="profile-avatar__fallback profile-avatar__fallback--empty" />
      ) : null}
    </span>
  );
}
