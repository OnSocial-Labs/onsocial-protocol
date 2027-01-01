'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { ListLoadError } from '@/components/panels/list-load-error';
import {
  CoverPeekDropRow,
  CoverPeekNavRow,
} from '@/components/cover-peek/cover-peek';
import { CoverPeekListSkeleton } from '@/components/cover-peek/cover-peek-skeleton';
import {
  LauncherSocialPeekList,
  LauncherSocialPeekRow,
  LauncherSocialPeekSkeleton,
} from '@/components/launcher-home/launcher-peek-row';
import { profileAvatarPriorityForIndex } from '@onsocial/ui';
import {
  DiscoverCoverPeekSectionSkeleton,
  DiscoverTrendingChipSectionSkeleton,
} from '@/features/discover/discover-loading-skeleton';
import type { DiscoverScarcePeek } from '@/features/discover/discover-scarce-peeks';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { appPath, collectionPath } from '@/lib/app-routes';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { resolveLauncherPostPeekOpen } from '@/lib/launcher-post-peek';
import type { AnsweredPostRow } from '@/lib/thread-page';
import { portfolioPath } from '@/lib/overlay-routes';
import type { DiscoverTrendingHub } from '@/lib/discover-trending-server';
import {
  MOVING_SECTION_LIMIT,
  movingChipCountLabel,
  talkedAboutKey,
  type MovingActivePeek,
} from '@/lib/discover-moving';
import { useWithoutHiddenAuthors } from '@/hooks/use-hidden-authors';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import {
  formatPostPeekExcerpt,
  formatSocialPeekStamp,
} from '@/lib/post-display';
import { postRelationContext } from '@/lib/post-relation';
import { resolveProfileMediaUrl } from '@/lib/profile-display';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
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

const NO_POSTS: AnsweredPostRow[] = [];

export function MovingPostPeekSection({
  heading,
  why,
  rows,
  now,
  onRetry,
}: {
  heading: string;
  why: 'hot' | 'talk';
  rows: AnsweredPostRow[] | null;
  /** Shared Moving clock — keeps strip stamps in sync. */
  now: Date;
  /** Set when this strip's read failed. */
  onRetry?: () => void;
}) {
  const { safeMode } = useViewerSafeMode();
  const shown = useWithoutHiddenAuthors(rows ?? NO_POSTS);
  if (rows === null) {
    return (
      <section className="discover-trending-section" aria-hidden>
        <MovingPeekHeadSkeleton />
        <LauncherSocialPeekSkeleton count={MOVING_SECTION_LIMIT} />
      </section>
    );
  }
  if (shown.length === 0) {
    return (
      <section className="discover-trending-section" aria-label={heading}>
        <MovingSectionHead heading={heading} />
        {onRetry ? (
          <ListLoadError
            message={emptyCopyWhenOffline(emptyCopy.couldntLoadPosts)}
            onRetry={onRetry}
          />
        ) : (
          <MovingStripQuiet />
        )}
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
        {shown.slice(0, MOVING_SECTION_LIMIT).map((post, index) => {
          const stamp = formatSocialPeekStamp(post.blockTimestamp, now);
          const talk = why === 'talk';
          const open = talk
            ? resolveLauncherPostPeekOpen({
                peek: post,
                displayHref: postThreadPath(post),
              })
            : {
                href: postThreadPath(post),
                overlayRoot: post,
                seedReplies: null,
              };
          return (
            <LauncherSocialPeekRow
              key={
                talk
                  ? `${heading}-${talkedAboutKey(post)}`
                  : `${heading}-${post.accountId}-${post.postId}`
              }
              href={open.href}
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
              relation={
                talk
                  ? postRelationContext(post, {
                      authorName: post.authorName,
                    })
                  : null
              }
              relationTargetProfileName={post.answered?.authorName}
              overlayRoot={open.overlayRoot}
              seedReplies={open.seedReplies}
              showDivider={index > 0}
              priority={profileAvatarPriorityForIndex(index)}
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
  useEffect(() => {
    if (!rows || rows.length === 0) return;
    for (const person of rows.slice(0, MOVING_SECTION_LIMIT)) {
      seedPublicProfileFace({
        accountId: person.accountId,
        displayName: person.name,
        avatarUrl: person.avatarUrl,
      });
    }
  }, [rows]);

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
              priority={profileAvatarPriorityForIndex(index)}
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
            <CoverPeekDropRow
              key={`${heading}-${scarce.collectionId}`}
              href={href}
              initial={initial}
              title={title}
              coverUrl={scarce.coverUrl}
              seedId={scarce.collectionId}
              meta={stamp?.label}
              metaDateTime={stamp?.dateTime}
              metaTitle={stamp?.title}
            />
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
        <CoverPeekListSkeleton count={MOVING_SECTION_LIMIT} />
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
            <CoverPeekNavRow
              key={hub.appId}
              href={appPath(hub.appId)}
              title={title}
              coverUrl={hub.markUrl}
              seedId={hub.appId}
              meta={stamp?.label}
              metaDateTime={stamp?.dateTime}
              metaTitle={stamp?.title}
            />
          );
        })}
      </ul>
    </section>
  );
}
