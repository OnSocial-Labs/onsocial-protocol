'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import { autolinkDisplayHost } from '@/features/home/post-rich-segments';
import { OsAutolinkChip } from '@/features/home/os-autolink-chip';
import {
  fetchPostLinkPreview,
  linkPreviewImageSrc,
  postLinkPreviewCache,
} from '@/features/home/post-link-preview';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';

function stopCardOpen(event: MouseEvent<HTMLElement>) {
  event.stopPropagation();
}

export function PostLinkSeat({
  href,
  compact = false,
  interactive = true,
}: {
  href: string;
  compact?: boolean;
  /** Compose keeps the preview on screen and does not leave the draft. */
  interactive?: boolean;
}) {
  const host = autolinkDisplayHost(href);
  useAppCacheKeys(postLinkPreviewCache, compact ? '' : href);
  const preview = compact ? undefined : postLinkPreviewCache.peek(href);
  const [failedImageHref, setFailedImageHref] = useState<string | null>(null);
  const [missHref, setMissHref] = useState<string | null>(null);

  useEffect(() => {
    if (compact) return;
    if (postLinkPreviewCache.peek(href)) return;
    const abort = new AbortController();
    void postLinkPreviewCache
      .load(href, (signal) => fetchPostLinkPreview(href, signal), {
        signal: abort.signal,
        finish: true,
      })
      .catch(() => {
        /* Host row stays; a miss is not stored. */
      })
      .finally(() => {
        if (!abort.signal.aborted && !postLinkPreviewCache.peek(href)) {
          setMissHref(href);
        }
      });
    return () => abort.abort();
  }, [compact, href]);

  if (compact) {
    return (
      <div className="post-card-link-seat post-card-link-seat--chip">
        <OsAutolinkChip
          href={href}
          as={interactive ? 'a' : 'span'}
          showIcon={false}
        />
      </div>
    );
  }

  const title = preview?.title?.trim() || '';
  const description = preview?.description?.trim() || '';
  const image =
    preview?.image && failedImageHref !== href ? preview.image : null;
  const rich = Boolean(title || description || image);
  const pending = !preview && missHref !== href;
  const titleLabel = title || host;
  /** Site name on the card — same ink as an in-body link. */
  const titleIsHost = titleLabel === host;
  const cardClass = `post-card-link-seat post-card-link-card${
    rich ? '' : ' is-host-only'
  }${pending ? ' is-pending' : ''}`;

  const copy = rich ? (
    <>
      {image ? (
        <span className="post-card-link-card-media">
          {/* Same-origin proxy; reserved square so decode cannot shove the row. */}
          <img
            src={linkPreviewImageSrc(image)}
            alt=""
            width={72}
            height={72}
            onError={() => setFailedImageHref(href)}
          />
        </span>
      ) : null}
      <span className="post-card-link-card-copy">
        <span
          className={`post-card-link-card-title${titleIsHost ? ' is-host' : ''}`}
        >
          {titleLabel}
        </span>
        {description ? (
          <span className="post-card-link-card-desc">{description}</span>
        ) : null}
        {title && title !== host ? (
          <span className="post-card-link-card-host">{host}</span>
        ) : null}
      </span>
    </>
  ) : (
    <span className="post-card-link-card-title is-host">{host}</span>
  );

  if (!interactive) {
    return <div className={cardClass}>{copy}</div>;
  }

  return (
    <a
      className={cardClass}
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      onClick={stopCardOpen}
    >
      {copy}
    </a>
  );
}
