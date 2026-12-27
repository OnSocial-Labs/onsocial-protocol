'use client';

import Link from 'next/link';
import { useMemo, useRef } from 'react';
import type { PostRow } from '@onsocial/sdk';
import { VideoPlayerIcon } from '@onsocial/ui';
import { CatalogCoverImage } from '@/components/ui/catalog-thumb-image';
import {
  FEED_WINDOW_MIN_COUNT,
  type FeedWindowSizeCache,
} from '@/features/home/feed-window';
import type { FeedAnchorQuery } from '@/features/home/home-feed-scroll-anchor';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { usePostVideoPlayback } from '@/hooks/use-post-list-video';
import { parseArticleSnapshot } from '@/lib/article-post-payload';
import { writingArticlePath } from '@/lib/overlay-routes';
import {
  parsePostText,
  postKey,
  truncatePostPreview,
} from '@/lib/post-display';
import {
  isRenderablePostVideo,
  parsePostMedia,
  postVisualMedia,
} from '@/lib/post-media';
import { postThreadPath } from '@/lib/post-routes';

const MEDIA_CAPTION_CHARS = 72;
/** Square cover plus one caption line on a phone drawer row. */
export const PROFILE_MEDIA_ROW_ESTIMATE_PX = 200;
/** Two covers share a grid row, so the window starts at six rows. */
export const PROFILE_MEDIA_WINDOW_MIN_ROWS = Math.ceil(
  FEED_WINDOW_MIN_COUNT / 2
);

export const MEDIA_ANCHOR_QUERY: FeedAnchorQuery = {
  rowSelector: '.page-drawer-media-row[data-feed-key]',
  rowKey: (el) => el.dataset.feedKey,
  rowSelectorForKey: (key) =>
    `.page-drawer-media-row[data-feed-key="${CSS.escape(key)}"]`,
};

/** One author-feed page while Media has no indexed column. */
export const PROFILE_MEDIA_PAGE_SIZE = 72;

/**
 * Next offset for the author feed. A short page is the end. A full page that
 * was already in the pool is also the end, so a repeated window cannot loop.
 */
export function profileMediaAdvance(opts: {
  offset: number;
  pageSize: number;
  itemCount: number;
  addedCount: number;
}): { offset: number; hasMore: boolean } {
  if (opts.itemCount < opts.pageSize || opts.addedCount <= 0) {
    return { offset: opts.offset, hasMore: false };
  }
  return { offset: opts.offset + opts.pageSize, hasMore: true };
}

export interface ProfileMediaCover {
  key: string;
  href: string;
  title: string;
  kind: 'Photo' | 'Video';
  coverUrl: string;
  count: number;
}

/** One scannable cover per post that has a photo or video. */
export function profileMediaCovers(
  posts: readonly PostRow[]
): ProfileMediaCover[] {
  const covers: ProfileMediaCover[] = [];
  for (const post of posts) {
    const visual = postVisualMedia(parsePostMedia(post.value));
    const first = visual[0];
    if (!first) continue;
    const video = isRenderablePostVideo(first);
    const kind = video ? 'Video' : 'Photo';
    const article = parseArticleSnapshot(post.value);
    const parsedText = parsePostText(post.value);
    const caption =
      parsedText && parsedText !== post.value.trim()
        ? truncatePostPreview(parsedText, MEDIA_CAPTION_CHARS)
        : '';
    covers.push({
      key: postKey(post),
      href: article
        ? writingArticlePath(post.accountId, post.postId)
        : postThreadPath(post),
      title: article?.title || caption || kind,
      kind,
      coverUrl: first.url,
      count: visual.length,
    });
  }
  return covers;
}

/** Pair covers into the two-column rows the window measures. */
export function profileMediaRows(
  covers: readonly ProfileMediaCover[]
): ProfileMediaCover[][] {
  const rows: ProfileMediaCover[][] = [];
  for (let index = 0; index < covers.length; index += 2) {
    rows.push(covers.slice(index, index + 2));
  }
  return rows;
}

export function profileMediaRowKey(row: readonly ProfileMediaCover[]): string {
  return `media:${row.map((cover) => cover.key).join('\0')}`;
}

function MediaCoverBox({ cover }: { cover: ProfileMediaCover }) {
  const isVideo = cover.kind === 'Video';
  const { containerRef, bindVideoEl, videoPreload, videoMounted } =
    usePostVideoPlayback(isVideo ? 'poster' : null);
  return (
    <span
      className="page-drawer-media-cover has-media"
      aria-hidden
      ref={containerRef}
    >
      {isVideo ? (
        // Poster gate: far-off covers unmount; the card box holds the grid.
        videoMounted ? (
          <video
            ref={bindVideoEl}
            src={cover.coverUrl}
            muted
            playsInline
            preload={videoPreload}
            aria-hidden
          />
        ) : null
      ) : (
        <CatalogCoverImage src={cover.coverUrl} />
      )}
      {isVideo ? (
        <span className="page-drawer-media-badge">
          <VideoPlayerIcon aria-hidden />
        </span>
      ) : null}
    </span>
  );
}

function MediaCoverCard({ cover }: { cover: ProfileMediaCover }) {
  const countLabel = cover.count > 1 ? `, ${cover.count} items` : '';
  const caption = cover.title === cover.kind ? '' : cover.title;
  const ariaLabel = caption
    ? `${caption}, ${cover.kind}${countLabel}`
    : `${cover.kind}${countLabel}`;
  return (
    <Link
      href={cover.href}
      scroll={false}
      className="page-drawer-media-card group"
      aria-label={ariaLabel}
    >
      <MediaCoverBox cover={cover} />
      {caption || cover.count > 1 ? (
        <span className="page-drawer-media-body">
          {caption ? (
            <span className="page-drawer-media-title">{caption}</span>
          ) : null}
          {cover.count > 1 ? (
            <span className="page-drawer-media-meta">
              <span className="page-drawer-media-editions">×{cover.count}</span>
            </span>
          ) : null}
        </span>
      ) : null}
    </Link>
  );
}

function MediaGridRow({
  row,
  rowKey,
  registerRow,
}: {
  row: readonly ProfileMediaCover[];
  rowKey: string;
  registerRow?: (key: string) => (el: HTMLElement | null) => void;
}) {
  return (
    <div
      className="page-drawer-media-row"
      data-feed-key={rowKey}
      ref={registerRow?.(rowKey)}
    >
      {row.map((cover) => (
        <MediaCoverCard key={cover.key} cover={cover} />
      ))}
    </div>
  );
}

/** Profile Media tab — cover cards. The link opens the post. */
export function PageDrawerMediaGrid({
  posts,
  sizeCache,
}: {
  posts: readonly PostRow[];
  sizeCache?: FeedWindowSizeCache;
}) {
  const covers = useMemo(() => profileMediaCovers(posts), [posts]);
  const rows = useMemo(() => profileMediaRows(covers), [covers]);
  const rowKeys = useMemo(() => rows.map(profileMediaRowKey), [rows]);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const feedWindow = useFeedWindow({
    keys: rowKeys,
    hostRef,
    sizeCache,
    anchorQuery: MEDIA_ANCHOR_QUERY,
    estimate: PROFILE_MEDIA_ROW_ESTIMATE_PX,
    minCount: PROFILE_MEDIA_WINDOW_MIN_ROWS,
  });
  if (covers.length === 0) return null;

  const start = feedWindow.windowed ? feedWindow.start : 0;
  const end = feedWindow.windowed ? feedWindow.end : rows.length;

  return (
    <div className="page-drawer-media-grid" aria-label="Media" ref={hostRef}>
      {feedWindow.windowed && feedWindow.topSpacer > 0 ? (
        <div
          style={{ height: feedWindow.topSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="top"
        />
      ) : null}
      {rows.slice(start, end).map((row, index) => {
        const rowKey = rowKeys[start + index]!;
        return (
          <MediaGridRow
            key={rowKey}
            row={row}
            rowKey={rowKey}
            registerRow={feedWindow.registerRow}
          />
        );
      })}
      {feedWindow.windowed && feedWindow.bottomSpacer > 0 ? (
        <div
          style={{ height: feedWindow.bottomSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="bottom"
        />
      ) : null}
    </div>
  );
}

/** Cover bones while the Media section fetch is in flight. */
export function PageDrawerMediaGridSkeleton({ cards = 4 }: { cards?: number }) {
  const placeholders = Array.from({ length: cards }, (_, index) => index);
  const rows = profileMediaRows(
    placeholders.map((index) => ({
      key: `skeleton-${index}`,
      href: '',
      title: '',
      kind: 'Photo' as const,
      coverUrl: '',
      count: 1,
    }))
  );
  return (
    <div className="page-drawer-media-grid" aria-hidden>
      {rows.map((row) => (
        <div
          key={row.map((cover) => cover.key).join('\0')}
          className="page-drawer-media-row"
        >
          {row.map((cover) => (
            <span key={cover.key} className="page-drawer-media-card">
              <span className="page-drawer-media-cover standing-row-shimmer" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
