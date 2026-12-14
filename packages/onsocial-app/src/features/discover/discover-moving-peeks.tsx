'use client';

import Link from 'next/link';
import type { PostRow } from '@onsocial/sdk';
import { IpfsImg, ipfsImgSrcSet } from '@onsocial/ui';
import {
  LauncherSocialPeekList,
  LauncherSocialPeekRow,
  LauncherSocialPeekSkeleton,
} from '@/components/launcher-home/launcher-peek-row';
import {
  DiscoverCoverPeekListSkeleton,
  DiscoverCoverPeekSectionSkeleton,
  DiscoverTrendingChipSectionSkeleton,
} from '@/features/discover/discover-loading-skeleton';
import type { DiscoverScarcePeek } from '@/features/discover/discover-scarce-peeks';
import { communityMonogram } from '@/components/community-cards/community-monogram';
import { placeFallbackCoverStyle } from '@/components/community-cards/community-cover';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import { appPath, collectionPath } from '@/lib/app-routes';
import { emptyCopy } from '@/lib/empty-copy';
import { portfolioPath } from '@/lib/overlay-routes';
import type { DiscoverTrendingHub } from '@/lib/discover-trending-server';
import {
  MOVING_SECTION_LIMIT,
  movingChipCountLabel,
  talkedAboutOverlayRoot,
  talkedAboutThreadHref,
  type MovingActivePeek,
} from '@/lib/discover-moving';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import {
  formatPostPeekExcerpt,
  formatSocialPeekStamp,
} from '@/lib/post-display';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import { postThreadPath } from '@/lib/post-routes';

export function MovingSectionHead({
  heading,
  meta,
  reserveMeta = false,
  seeAll,
}: {
  heading: string;
  meta?: string | null;
  /** Keep the meta seat even when empty (Active density). */
  reserveMeta?: boolean;
  seeAll?: { href?: string; onClick?: () => void } | null;
}) {
  const showMeta = reserveMeta || Boolean(meta?.trim());
  return (
    <div className="discover-trending-section-head">
      <div className="discover-trending-heading-row">
        <h2 className="discover-trending-heading">{heading}</h2>
        {showMeta ? (
          <p className="discover-trending-meta">{meta?.trim() || '\u00a0'}</p>
        ) : null}
      </div>
      {seeAll?.href ? (
        <Link href={seeAll.href} className="discover-trending-see-all">
          See all
        </Link>
      ) : seeAll?.onClick ? (
        <button
          type="button"
          className="discover-trending-see-all"
          onClick={seeAll.onClick}
        >
          See all
        </button>
      ) : null}
    </div>
  );
}

function MovingStripQuiet() {
  return (
    <p className="discover-trending-strip-empty">{emptyCopy.stripQuiet}</p>
  );
}

/** Always the full cover box — art when present, seeded mark when not. */
function MovingCoverThumb({
  src,
  label,
  seedId,
}: {
  src?: string | null;
  label: string;
  seedId: string;
}) {
  const art = src?.trim() || '';
  if (art) {
    const srcSet = ipfsImgSrcSet(art, [128, 384]);
    return (
      <span className="discover-cover-peek-thumb market-listing-thumb has-media">
        <IpfsImg
          src={art}
          srcSet={srcSet}
          sizes={srcSet ? '56px' : undefined}
          alt=""
          loading="lazy"
          decoding="async"
        />
      </span>
    );
  }
  return (
    <span
      className="discover-cover-peek-thumb market-listing-thumb discover-cover-peek-thumb--mark"
      style={placeFallbackCoverStyle(seedId)}
    >
      <span className="discover-cover-peek-mark">
        {communityMonogram(label)}
      </span>
    </span>
  );
}

function MovingPeekHeadSkeleton({
  seeAll,
  meta,
}: {
  seeAll?: boolean;
  meta?: boolean;
}) {
  return (
    <div className="discover-trending-section-head">
      <div className="discover-trending-heading-row">
        <span className="standing-row-shimmer standing-row-shimmer-line discover-trending-shimmer-heading" />
        {meta ? (
          <span className="standing-row-shimmer standing-row-shimmer-line discover-trending-shimmer-meta" />
        ) : null}
      </div>
      {seeAll ? (
        <span className="standing-row-shimmer standing-row-shimmer-line discover-trending-shimmer-see-all" />
      ) : null}
    </div>
  );
}

export function MovingPostPeekSection({
  heading,
  why,
  rows,
  now,
}: {
  heading: string;
  why: 'hot' | 'talk';
  rows: PostRow[] | null;
  /** Shared Moving clock — keeps strip stamps in sync. */
  now: Date;
}) {
  const { safeMode } = useViewerSafeMode();
  if (rows === null) {
    return (
      <section className="discover-trending-section" aria-hidden>
        <MovingPeekHeadSkeleton />
        <LauncherSocialPeekSkeleton count={MOVING_SECTION_LIMIT} />
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead heading={heading} />
        <MovingStripQuiet />
      </section>
    );
  }
  return (
    <section
      className="discover-trending-section"
      aria-label={heading}
      data-why={why}
    >
      <MovingSectionHead heading={heading} />
      <LauncherSocialPeekList aria-label={heading}>
        {rows.slice(0, MOVING_SECTION_LIMIT).map((post, index) => {
          const stamp = formatSocialPeekStamp(post.blockTimestamp, now);
          return (
            <LauncherSocialPeekRow
              key={`${heading}-${post.accountId}-${post.postId}`}
              href={
                why === 'talk'
                  ? talkedAboutThreadHref(post)
                  : postThreadPath(post)
              }
              accountId={post.accountId}
              profileName={post.authorName}
              avatarUrl={resolveProfileMediaUrl(post.authorAvatar)}
              timeLabel={stamp?.label ?? null}
              timeTitle={stamp?.title ?? null}
              timeDateTime={stamp?.dateTime ?? null}
              reserveTime
              excerpt={formatPostPeekExcerpt(post.value, {
                kind: post.kind,
                postId: post.postId,
                safeMode,
              })}
              overlayRoot={
                why === 'hot'
                  ? post
                  : why === 'talk'
                    ? talkedAboutOverlayRoot(post)
                    : null
              }
              showDivider={index > 0}
            />
          );
        })}
      </LauncherSocialPeekList>
    </section>
  );
}

export function MovingFacePeekSection({
  heading,
  rows,
  meta,
  now,
  onSeeAll,
}: {
  heading: string;
  rows: MovingActivePeek[] | null;
  meta?: string | null;
  now: Date;
  onSeeAll: () => void;
}) {
  if (rows === null) {
    return (
      <section className="discover-trending-section" aria-hidden>
        <MovingPeekHeadSkeleton seeAll meta />
        <LauncherSocialPeekSkeleton
          count={MOVING_SECTION_LIMIT}
          variant="face"
        />
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead
          heading={heading}
          meta={meta}
          reserveMeta
          seeAll={{ onClick: onSeeAll }}
        />
        <MovingStripQuiet />
      </section>
    );
  }
  return (
    <section className="discover-trending-section" aria-label={heading}>
      <MovingSectionHead
        heading={heading}
        meta={meta}
        reserveMeta
        seeAll={{ onClick: onSeeAll }}
      />
      <LauncherSocialPeekList aria-label={heading}>
        {rows.slice(0, MOVING_SECTION_LIMIT).map((person, index) => {
          const stamp = formatSocialPeekStamp(person.lastPostTimestamp, now);
          return (
            <LauncherSocialPeekRow
              key={`${heading}-${person.accountId}`}
              href={portfolioPath(person.accountId)}
              accountId={person.accountId}
              profileName={person.name}
              avatarUrl={person.avatarUrl}
              timeLabel={stamp?.label ?? null}
              timeTitle={stamp?.title ?? null}
              timeDateTime={stamp?.dateTime ?? null}
              reserveTime
              showDivider={index > 0}
            />
          );
        })}
      </LauncherSocialPeekList>
    </section>
  );
}

export function MovingChipPeekSection({
  heading,
  rows,
  seeAll,
}: {
  heading: string;
  rows: Array<{
    key: string;
    href: string;
    label: string;
    count?: number;
    time?: string;
    timeTitle?: string;
    timeDateTime?: string;
    ticker?: boolean;
  }> | null;
  seeAll?: { href?: string; onClick?: () => void } | null;
}) {
  if (rows === null) {
    return (
      <DiscoverTrendingChipSectionSkeleton
        showSeeAll={Boolean(seeAll)}
        count={MOVING_SECTION_LIMIT}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead heading={heading} seeAll={seeAll} />
        <MovingStripQuiet />
      </section>
    );
  }
  return (
    <section className="discover-trending-section" aria-label={heading}>
      <MovingSectionHead heading={heading} seeAll={seeAll} />
      <div className="discover-trending-chips">
        {rows.slice(0, MOVING_SECTION_LIMIT).map((item) => (
          <Link
            key={item.key}
            href={item.href}
            className={
              item.ticker
                ? 'discover-trending-chip discover-trending-chip--ticker'
                : 'discover-trending-chip'
            }
          >
            <span className="discover-trending-chip-label">{item.label}</span>
            {item.time && item.timeDateTime ? (
              <time
                className="discover-trending-chip-time"
                dateTime={item.timeDateTime}
                title={item.timeTitle}
              >
                {item.time}
              </time>
            ) : item.time ? (
              <span
                className="discover-trending-chip-time"
                title={item.timeTitle}
              >
                {item.time}
              </span>
            ) : item.count != null && item.count > 0 ? (
              <span className="discover-trending-chip-count">
                {movingChipCountLabel(item.count)}
              </span>
            ) : null}
          </Link>
        ))}
      </div>
    </section>
  );
}

export function MovingCoverPeekSection({
  heading,
  seeAllHref,
  seeAll,
  rows,
  now,
}: {
  heading: string;
  seeAllHref?: string;
  seeAll?: { href?: string; onClick?: () => void } | null;
  rows: DiscoverScarcePeek[] | null;
  now: Date;
}) {
  const resolvedSeeAll = seeAll ?? (seeAllHref ? { href: seeAllHref } : null);
  if (rows === null) {
    return (
      <DiscoverCoverPeekSectionSkeleton
        showSeeAll={Boolean(resolvedSeeAll)}
        count={MOVING_SECTION_LIMIT}
      />
    );
  }
  if (rows.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead heading={heading} seeAll={resolvedSeeAll} />
        <MovingStripQuiet />
      </section>
    );
  }
  return (
    <section className="discover-trending-section" aria-label={heading}>
      <MovingSectionHead heading={heading} seeAll={resolvedSeeAll} />
      <ul className="discover-cover-peeks">
        {rows.map((scarce) => {
          const title = scarce.title?.trim() || scarce.collectionId;
          const stamp = formatSocialPeekStamp(scarce.lastSaleTimestamp, now);
          const href = collectionPath(scarce.collectionId);
          // Same open seed as Drops: solid catalog view when hydrated.
          const initial =
            scarce.view ??
            seedCollectionViewFromPeek({
              collectionId: scarce.collectionId,
              title: scarce.title,
              coverUrl: scarce.coverUrl,
              appId: scarce.appId,
              creatorId: scarce.creatorId,
              kind: scarce.kind,
            });
          return (
            <li key={`${heading}-${scarce.collectionId}`}>
              <DropPlaceLink
                href={href}
                initial={initial}
                className="discover-cover-peek"
              >
                <MovingCoverThumb
                  src={scarce.coverUrl}
                  label={title}
                  seedId={scarce.collectionId}
                />
                <span className="discover-cover-peek-copy">
                  <span className="discover-cover-peek-title">{title}</span>
                  {stamp ? (
                    <time
                      className="discover-cover-peek-meta"
                      dateTime={stamp.dateTime}
                      title={stamp.title}
                    >
                      {stamp.label}
                    </time>
                  ) : null}
                </span>
              </DropPlaceLink>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MovingHubPeekSection({
  heading,
  rows,
  now,
  onSeeAll,
}: {
  heading: string;
  rows: DiscoverTrendingHub[] | null;
  now: Date;
  onSeeAll: () => void;
}) {
  if (rows === null) {
    return (
      <section className="discover-trending-section" aria-hidden>
        <MovingPeekHeadSkeleton seeAll />
        <DiscoverCoverPeekListSkeleton count={MOVING_SECTION_LIMIT} />
      </section>
    );
  }
  if (rows.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead heading={heading} seeAll={{ onClick: onSeeAll }} />
        <MovingStripQuiet />
      </section>
    );
  }
  return (
    <section className="discover-trending-section" aria-label={heading}>
      <MovingSectionHead heading={heading} seeAll={{ onClick: onSeeAll }} />
      <ul className="discover-cover-peeks">
        {rows.map((hub) => {
          const title = hub.title?.trim() || hub.appId;
          const stamp = formatSocialPeekStamp(hub.lastActivityTimestamp, now);
          return (
            <li key={hub.appId}>
              <Link href={appPath(hub.appId)} className="discover-cover-peek">
                <MovingCoverThumb
                  src={hub.markUrl}
                  label={title}
                  seedId={hub.appId}
                />
                <span className="discover-cover-peek-copy">
                  <span className="discover-cover-peek-title">{title}</span>
                  {stamp ? (
                    <time
                      className="discover-cover-peek-meta"
                      dateTime={stamp.dateTime}
                      title={stamp.title}
                    >
                      {stamp.label}
                    </time>
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
