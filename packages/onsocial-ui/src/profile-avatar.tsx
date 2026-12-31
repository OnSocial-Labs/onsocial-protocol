'use client';

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { cn } from './cn.js';
import { IpfsImg } from './ipfs-img.js';
import {
  markProfileAvatarSrcLoaded,
  profileAvatarCacheServerSnapshot,
  profileAvatarRequestUrl,
  profileAvatarListSrcIsLoaded,
  profileAvatarSrcIsLoaded,
  subscribeProfileAvatarCache,
  type ProfileAvatarPriority,
  type ProfileAvatarRung,
} from './profile-avatar-cache.js';

export type ProfileAvatarSize = 'sm' | 'md' | 'lg' | 'face';
export type ProfileAvatarShape = 'circle' | 'squircle' | 'square';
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

export function ProfileAvatar({
  src = null,
  fallbackInitial,
  shellLoading = false,
  size = 'md',
  shape = 'circle',
  rung,
  priority = 'lazy',
  className,
}: ProfileAvatarProps) {
  const imgRef = useRef<HTMLImageElement>(null);
  const resolvedRung = rungForSize(size, rung);
  const listSrc = profileAvatarRequestUrl(src, 'list');
  const targetSrc = profileAvatarRequestUrl(src, resolvedRung);
  const cached = useSyncExternalStore(
    subscribeProfileAvatarCache,
    () => profileAvatarSrcIsLoaded(src),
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
      if (resolvedRung === 'face') setFaceUpgradeReady(true);
    }
  }, [resolvedRung, src]);

  const hasSrc = Boolean(src) && !mediaError;
  const listCached = useSyncExternalStore(
    subscribeProfileAvatarCache,
    () => profileAvatarListSrcIsLoaded(src),
    profileAvatarCacheServerSnapshot
  );
  const reuseListOnFace =
    resolvedRung === 'face' &&
    Boolean(listSrc) &&
    listSrc !== targetSrc &&
    listCached &&
    !faceUpgradeReady;
  const paintedSrc = reuseListOnFace ? listSrc : targetSrc;
  const showCached = cached && hasSrc;
  const showShellLoading = shellLoading && !hasSrc;
  const showMediaLoading = hasSrc && !mediaLoaded && !showCached;
  const showShimmer = showShellLoading || showMediaLoading;
  const showFallback =
    !showShellLoading && !hasSrc && Boolean(fallbackInitial?.trim());
  const showEmptyFallback =
    !showShellLoading && !hasSrc && !showFallback && !shellLoading;
  const eager = priority === 'eager';

  return (
    <span
      className={cn(
        profileAvatarClassName,
        profileAvatarSizeClassName(size),
        profileAvatarShapeClassName(shape),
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
    >
      {showShimmer ? <span className="profile-avatar__shimmer" /> : null}
      {hasSrc && reuseListOnFace ? (
        <IpfsImg
          src={listSrc ?? undefined}
          alt=""
          className="profile-avatar__img"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onLoad={(event) => {
            markProfileAvatarSrcLoaded(
              event.currentTarget.currentSrc || listSrc || src
            );
            setMediaLoaded(true);
          }}
        />
      ) : null}
      {hasSrc && paintedSrc && !reuseListOnFace ? (
        <IpfsImg
          ref={imgRef}
          src={paintedSrc}
          alt=""
          className="profile-avatar__img"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          fetchPriority={eager ? 'high' : 'low'}
          onLoad={(event) => {
            markProfileAvatarSrcLoaded(
              event.currentTarget.currentSrc || paintedSrc || src
            );
            setMediaLoaded(true);
            if (resolvedRung === 'face') setFaceUpgradeReady(true);
          }}
          onError={() => setMediaError(true)}
        />
      ) : null}
      {hasSrc && reuseListOnFace && targetSrc ? (
        <IpfsImg
          ref={imgRef}
          src={targetSrc}
          alt=""
          className="profile-avatar__img profile-avatar__img--upgrade"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onLoad={(event) => {
            markProfileAvatarSrcLoaded(
              event.currentTarget.currentSrc || targetSrc || src
            );
            setMediaLoaded(true);
            setFaceUpgradeReady(true);
          }}
          onError={() => {
            setFaceUpgradeReady(true);
            setMediaLoaded(true);
          }}
        />
      ) : null}
      {showFallback ? (
        <span className="profile-avatar__fallback">
          <span className="profile-avatar__initial">
            {fallbackInitial!.trim().charAt(0).toUpperCase()}
          </span>
        </span>
      ) : null}
      {showEmptyFallback ? (
        <span className="profile-avatar__fallback profile-avatar__fallback--empty" />
      ) : null}
    </span>
  );
}
