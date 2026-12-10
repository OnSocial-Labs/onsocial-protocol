'use client';

import { useState } from 'react';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import {
  collectionMintedCountLabel,
  collectionStatusLabel,
  collectionStatusTone,
  deriveCollectionStatus,
  type CollectionView,
} from '@/features/scarces/collections-data';
import {
  DropPlaceLink,
  useDropPlaceOpen,
} from '@/features/scarces/drop-place-open';
import {
  seriesShopActionLabel,
  seriesShopClock,
  shopRowCreatorLabel,
} from '@/features/scarces/series-page-view';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import { collectionPath } from '@/lib/app-routes';
import { socialTimeProps } from '@/lib/post-display';
import { OsRowAction } from '@/lib/os-row-action';
import { scarceRowFormatLabel } from '@/lib/scarce-row-kind';

/** Unheld series drop — Collect when live; otherwise the row opens the drop. */
export function SeriesShopRow({
  view,
  nowMs,
  showCreator = false,
}: {
  view: CollectionView;
  nowMs?: number;
  /** Hub catalogs are multi-creator; Series already has one maker in the hero. */
  showCreator?: boolean;
}) {
  const [brokenMediaUrl, setBrokenMediaUrl] = useState<string | null>(null);
  const showThumb = Boolean(view.mediaUrl) && brokenMediaUrl !== view.mediaUrl;
  const status = deriveCollectionStatus(view, nowMs);
  const clock =
    typeof nowMs === 'number'
      ? seriesShopClock(
          {
            status,
            startTimeMs: view.startTimeMs,
            endTimeMs: view.endTimeMs,
          },
          nowMs
        )
      : null;
  const action = seriesShopActionLabel(status);
  const href = collectionPath(view.collectionId);
  const openDrop = useDropPlaceOpen();
  const creatorLabel = showCreator ? shopRowCreatorLabel(view.creatorId) : '';
  const price =
    dollarStickerLabel(view.usdE6) ??
    (view.priceNear != null && view.priceNear !== '0'
      ? `${view.priceNear} NEAR`
      : 'Free');
  const supply =
    view.totalSupply > 0
      ? collectionMintedCountLabel(view.minted, view.totalSupply)
      : null;
  const formatLabel = scarceRowFormatLabel({
    mediumKind: view.kind,
    audioFormat: view.audioFormat,
    writingFormat: view.writingFormat,
  });
  const statusLabel = clock ? null : collectionStatusLabel(status);
  const trailing = [formatLabel, creatorLabel, price, supply].filter(
    (bit): bit is string => Boolean(bit)
  );

  return (
    <div className="market-listing-row series-shop-row" role="listitem">
      <DropPlaceLink
        href={href}
        initial={view}
        className="market-listing-row-open"
        aria-label={
          action === 'Collect'
            ? `Open ${view.title}`
            : `Open drop for ${view.title}`
        }
      />
      <div
        className={`market-listing-thumb${showThumb ? ' has-media' : ''}`}
        aria-hidden
      >
        {showThumb ? (
          <CatalogThumbImage
            src={view.mediaUrl!}
            onError={() => setBrokenMediaUrl(view.mediaUrl ?? null)}
          />
        ) : (
          <span className="market-listing-thumb-fallback" />
        )}
      </div>
      <div className="market-listing-copy">
        <div className="market-listing-head">
          <p className="market-listing-title">{view.title}</p>
        </div>
        <p className="market-listing-meta">
          {statusLabel ? (
            <span
              className={`collection-product-status ${collectionStatusTone(status)}`}
            >
              {statusLabel}
            </span>
          ) : null}
          {statusLabel && trailing.length > 0 ? ' · ' : null}
          {trailing.join(' · ')}
        </p>
      </div>
      <div
        className={`market-listing-action-col collectibles-holding-action-col${
          !clock && action !== 'Collect' ? ' is-empty' : ''
        }`}
      >
        {clock ? (
          <time
            className="market-listing-meta-right"
            {...socialTimeProps(clock.atMs)}
          >
            {clock.label}
          </time>
        ) : null}
        {action === 'Collect' ? (
          <OsRowAction
            className="collectibles-holding-action"
            aria-label={`Collect ${view.title}`}
            onClick={() => openDrop({ href, initial: view })}
          >
            Collect
          </OsRowAction>
        ) : null}
      </div>
    </div>
  );
}
