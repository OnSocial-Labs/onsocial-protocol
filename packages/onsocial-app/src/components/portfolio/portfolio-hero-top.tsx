'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  IpfsBlurPreview,
  IpfsImg,
  markProfileBannerSrcLoaded,
  profileBannerCacheServerSnapshot,
  profileBannerRequestIsLoaded,
  profileBannerRequestUrl,
  subscribeProfileBannerCache,
} from '@onsocial/ui';
import type { ResolvedPageHero } from '@/lib/page-data';

interface PortfolioHeroTopProps {
  hero: ResolvedPageHero;
  layout: 'cover' | 'banner';
}

export function PortfolioHeroTop({ hero, layout }: PortfolioHeroTopProps) {
  const className =
    layout === 'cover' ? 'portfolio-avatar-cover' : 'portfolio-profile-banner';
  const mediaUrl = hero.kind === 'video' ? hero.poster?.trim() || '' : hero.url;
  const heroSrc = profileBannerRequestUrl(mediaUrl, 'hero') ?? mediaUrl;
  const cached = useSyncExternalStore(
    subscribeProfileBannerCache,
    () => profileBannerRequestIsLoaded(mediaUrl, 'hero'),
    profileBannerCacheServerSnapshot
  );
  const [ready, setReady] = useState(false);
  const mediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);
  const decoded = cached || ready;

  useEffect(() => {
    const node = mediaRef.current;
    if (!node) return;
    if (node instanceof HTMLVideoElement) {
      if (node.readyState >= 1) {
        markProfileBannerSrcLoaded(heroSrc);
        setReady(true);
      }
      return;
    }
    if (node.complete && node.naturalWidth > 0) {
      markProfileBannerSrcLoaded(node.currentSrc || heroSrc);
      setReady(true);
    }
  }, [heroSrc, hero.kind]);

  const wash =
    mediaUrl && !decoded ? (
      <IpfsBlurPreview src={mediaUrl} />
    ) : null;

  if (hero.kind === 'video') {
    const poster = heroSrc || undefined;
    return (
      <>
        {wash}
        <video
          ref={(node) => {
            mediaRef.current = node;
          }}
          className={`portfolio-hero-video ${className}${
            decoded ? ' is-decoded' : ''
          }`}
          data-banner-cached={cached ? 'true' : undefined}
          src={hero.url}
          poster={poster}
          muted
          loop
          playsInline
          autoPlay
          aria-hidden
          onLoadedData={() => {
            markProfileBannerSrcLoaded(heroSrc);
            setReady(true);
          }}
          onError={() => {
            setReady(true);
          }}
        />
      </>
    );
  }

  return (
    <>
      {wash}
      <IpfsImg
        ref={(node) => {
          mediaRef.current = node;
        }}
        className={`${className}${decoded ? ' is-decoded' : ''}`}
        data-banner-cached={cached ? 'true' : undefined}
        src={heroSrc || hero.url}
        alt=""
        aria-hidden="true"
        decoding="async"
        fetchPriority="high"
        onLoad={(event) => {
          markProfileBannerSrcLoaded(event.currentTarget.currentSrc || heroSrc);
          setReady(true);
        }}
        onError={() => {
          setReady(true);
        }}
      />
    </>
  );
}
