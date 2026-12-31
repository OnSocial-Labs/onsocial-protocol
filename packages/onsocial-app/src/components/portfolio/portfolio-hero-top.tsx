'use client';

import { useEffect, useRef, useState } from 'react';
import { IpfsImg, ipfsImgSrcSet, ipfsImgVariantUrl } from '@onsocial/ui';
import type { ResolvedPageHero } from '@/lib/page-data';

interface PortfolioHeroTopProps {
  hero: ResolvedPageHero;
  layout: 'cover' | 'banner';
}

/** Full-bleed hero band — app column caps at 36rem on sm+, 100vw below. */
const HERO_IMG_SIZES = '(max-width: 640px) 100vw, 576px';

export function PortfolioHeroTop({ hero, layout }: PortfolioHeroTopProps) {
  const className =
    layout === 'cover' ? 'portfolio-avatar-cover' : 'portfolio-profile-banner';
  const [ready, setReady] = useState(false);
  const mediaRef = useRef<HTMLImageElement | HTMLVideoElement | null>(null);

  useEffect(() => {
    const node = mediaRef.current;
    if (!node) return;
    if (node instanceof HTMLVideoElement) {
      if (node.readyState >= 1) setReady(true);
      return;
    }
    if (node.complete && node.naturalWidth > 0) setReady(true);
  }, [hero.url, hero.kind]);

  if (hero.kind === 'video') {
    const poster = hero.poster
      ? (ipfsImgVariantUrl(hero.poster, 1080) ?? hero.poster)
      : undefined;
    return (
      <>
        {ready ? null : <span className="profile-avatar__shimmer" />}
        <video
          ref={(node) => {
            mediaRef.current = node;
          }}
          className={`portfolio-hero-video ${className}${
            ready ? ' is-decoded' : ''
          }`}
          src={hero.url}
          poster={poster}
          muted
          loop
          playsInline
          autoPlay
          aria-hidden
          onLoadedData={() => setReady(true)}
        />
      </>
    );
  }

  /* No MIME on profile media — gif/svg banners stay correct because the CDN
   * passes them through byte-identical (IMGPROXY_SKIP_PROCESSING_FORMATS). */
  const srcSet = ipfsImgSrcSet(hero.url, [1080, 1920]);
  return (
    <>
      {ready ? null : <span className="profile-avatar__shimmer" />}
      <IpfsImg
        ref={(node) => {
          mediaRef.current = node;
        }}
        className={`${className}${ready ? ' is-decoded' : ''}`}
        src={hero.url}
        srcSet={srcSet}
        sizes={srcSet ? HERO_IMG_SIZES : undefined}
        alt=""
        aria-hidden="true"
        decoding="async"
        fetchPriority="high"
        onLoad={() => setReady(true)}
      />
    </>
  );
}
