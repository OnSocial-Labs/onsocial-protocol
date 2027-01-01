'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { IpfsImg, ipfsImgSrcSet, ipfsImgVariantUrl } from '@onsocial/ui';
import {
  communityCoverClassName,
  communityCoverStyle,
} from '@/components/community-cards/community-cover';
import type { CommunityMarkVariant } from '@/components/community-cards/community-discover-row';
import { communityMonogram } from '@/components/community-cards/community-monogram';
import { onPressIntent } from '@/lib/press-intent';

/**
 * Matches capped mine track (`--os-launcher-mine-col-cap` ≈ 10.5rem).
 */
const MINE_BANNER_SIZES = '(max-width: 640px) 42vw, 168px';

export function LauncherMineRail({ children }: { children: ReactNode }) {
  return <ul className="launcher-mine-rail os-scrollbar-none">{children}</ul>;
}

/** Horizontal card shimmer while mine membership loads. */
export function LauncherMineRailSkeleton({ count = 4 }: { count?: number }) {
  return (
    <ul
      className="launcher-mine-rail launcher-mine-rail--skeleton os-scrollbar-none"
      aria-busy="true"
      aria-label="Loading your spaces"
    >
      {Array.from({ length: count }, (_, index) => (
        <li key={index} aria-hidden>
          <div className="launcher-mine-card launcher-mine-card--skeleton">
            <span className="launcher-mine-banner standing-row-shimmer" />
            <span className="launcher-mine-rule" aria-hidden />
            <span className="launcher-mine-foot">
              <span className="launcher-mine-mark standing-row-shimmer" />
              <span className="launcher-mine-foot-copy launcher-mine-foot-copy--title-only">
                <span className="standing-row-shimmer standing-row-shimmer-line launcher-mine-title-shimmer" />
              </span>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/**
 * Mine home place card — banner plane, hairline, footer mark + title.
 * Foot height is shared; subtitle only paints when real (no blank @id seat).
 * No members / description (those live on Discover).
 * Unset mark uses a letter monogram; unset banner keeps a seeded wash only.
 */
export function LauncherMineCard({
  href,
  seedId,
  title,
  subtitle,
  bannerUrl,
  markUrl,
  markVariant = 'crest',
  ariaLabel,
  priority = 'lazy',
  onIntent,
}: {
  href: string;
  /** Stable id for seeded banner wash when no image. */
  seedId: string;
  title: string;
  /** Quiet second line (e.g. DAO `@accountId`). */
  subtitle?: string | null;
  bannerUrl?: string | null;
  markUrl?: string | null;
  markVariant?: CommunityMarkVariant;
  ariaLabel?: string;
  priority?: 'eager' | 'lazy';
  /** Hover / touch press-intent / keyboard focus — seed destination chrome before navigation. */
  onIntent?: () => void;
}) {
  const cover = bannerUrl ?? null;
  const mono = communityMonogram(title);
  const bannerSrcSet = ipfsImgSrcSet(cover, [384, 1080]);
  const markSrc = markUrl ? (ipfsImgVariantUrl(markUrl, 128) ?? markUrl) : null;
  const meta = subtitle?.trim() || '';

  return (
    <li>
      <Link
        href={href}
        className="launcher-mine-card"
        scroll={false}
        aria-label={ariaLabel ?? title}
        onPointerEnter={onIntent}
        onPointerDown={
          onIntent
            ? (event) => {
                onPressIntent(event.nativeEvent, onIntent);
              }
            : undefined
        }
        onFocus={onIntent}
      >
        <span className="launcher-mine-banner" aria-hidden>
          <span
            className={communityCoverClassName(cover, 'mine')}
            style={communityCoverStyle(cover, seedId)}
          >
            {cover ? (
              <IpfsImg
                src={cover}
                srcSet={bannerSrcSet}
                sizes={bannerSrcSet ? MINE_BANNER_SIZES : undefined}
                alt=""
                loading={priority}
                decoding="async"
              />
            ) : null}
          </span>
        </span>
        <span className="launcher-mine-rule" aria-hidden />
        <span className="launcher-mine-foot">
          <span
            className={`launcher-mine-mark launcher-mine-mark--${markVariant}${
              markUrl ? ' has-media' : ''
            }`}
            aria-hidden
          >
            {markSrc ? (
              <IpfsImg
                src={markSrc}
                alt=""
                loading={priority}
                decoding="async"
              />
            ) : (
              <span className="community-mark-mono">{mono}</span>
            )}
          </span>
          <span
            className={
              meta
                ? 'launcher-mine-foot-copy'
                : 'launcher-mine-foot-copy launcher-mine-foot-copy--title-only'
            }
          >
            <span className="launcher-mine-card-title">{title}</span>
            {meta ? (
              <span className="launcher-mine-card-meta">{meta}</span>
            ) : null}
          </span>
        </span>
      </Link>
    </li>
  );
}
