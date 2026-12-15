'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { IpfsImg, ipfsImgSrcSet } from '@onsocial/ui';
import { communityMonogram } from '@/components/community-cards/community-monogram';
import { placeFallbackCoverStyle } from '@/components/community-cards/community-cover';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import type { CollectionView } from '@/features/scarces/collections-data';

/** Always the full cover box — art when present, seeded mark when not. */
export function CoverPeekThumb({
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

export function CoverPeekCopy({
  title,
  meta,
  metaDateTime,
  metaTitle,
}: {
  title: string;
  meta?: string | null;
  metaDateTime?: string;
  metaTitle?: string;
}) {
  const line = meta?.trim() || '';
  return (
    <span className="discover-cover-peek-copy">
      <span className="discover-cover-peek-title">{title}</span>
      {line ? (
        metaDateTime ? (
          <time
            className="discover-cover-peek-meta"
            dateTime={metaDateTime}
            title={metaTitle}
          >
            {line}
          </time>
        ) : (
          <span className="discover-cover-peek-meta" title={metaTitle}>
            {line}
          </span>
        )
      ) : null}
    </span>
  );
}

export function CoverPeekList({
  children,
  'aria-label': ariaLabel,
  footer,
}: {
  children: ReactNode;
  'aria-label': string;
  footer?: ReactNode;
}) {
  return (
    <div className="cover-peek-block">
      <ul className="discover-cover-peeks" aria-label={ariaLabel}>
        {children}
      </ul>
      {footer}
    </div>
  );
}

/** Drop / scarce row — cover lead, warm place open. */
export function CoverPeekDropRow({
  href,
  initial,
  title,
  coverUrl,
  seedId,
  meta,
  metaDateTime,
  metaTitle,
}: {
  href: string;
  initial: CollectionView | null;
  title: string;
  coverUrl?: string | null;
  seedId: string;
  meta?: string | null;
  metaDateTime?: string;
  metaTitle?: string;
}) {
  return (
    <li>
      <DropPlaceLink
        href={href}
        initial={initial}
        className="discover-cover-peek"
      >
        <CoverPeekThumb src={coverUrl} label={title} seedId={seedId} />
        <CoverPeekCopy
          title={title}
          meta={meta}
          metaDateTime={metaDateTime}
          metaTitle={metaTitle}
        />
      </DropPlaceLink>
    </li>
  );
}

/** Hub / place row — cover lead, plain navigation. */
export function CoverPeekNavRow({
  href,
  title,
  coverUrl,
  seedId,
  meta,
  metaDateTime,
  metaTitle,
}: {
  href: string;
  title: string;
  coverUrl?: string | null;
  seedId: string;
  meta?: string | null;
  metaDateTime?: string;
  metaTitle?: string;
}) {
  return (
    <li>
      <Link href={href} className="discover-cover-peek">
        <CoverPeekThumb src={coverUrl} label={title} seedId={seedId} />
        <CoverPeekCopy
          title={title}
          meta={meta}
          metaDateTime={metaDateTime}
          metaTitle={metaTitle}
        />
      </Link>
    </li>
  );
}
