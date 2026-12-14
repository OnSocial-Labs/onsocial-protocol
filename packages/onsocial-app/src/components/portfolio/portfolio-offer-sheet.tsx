'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OfferRecord } from '@onsocial/sdk';
import {
  Divider,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  OsSheetFooter,
} from '@onsocial/ui';
import { OfferAddedTime } from '@/components/portfolio/offer-added-time';
import { PortfolioBioBlocks } from '@/components/portfolio/portfolio-bio-blocks';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { DmComposeSheet } from '@/features/messages/dm-compose-sheet';
import { useViewerMute } from '@/hooks/use-viewer-mute';
import { accountIdsEqual } from '@/lib/account-match';
import { messagesPath } from '@/lib/app-routes';
import {
  isBlockEitherWay,
  isViewerMuting,
} from '@/lib/viewer-mute-block-filter';
import { profileBioPlainPreview } from '@/lib/profile-bio-rich';
import { PortfolioHiringListSkeleton } from '@/components/portfolio/portfolio-hiring-list-skeleton';
import { SHEET_Z } from '@/lib/sheet-z';

function offerHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function OfferDetailSheet({
  open,
  onClose,
  onMessage,
  messageDisabled = false,
  profileName,
  offer,
  zIndex,
}: {
  open: boolean;
  onClose: () => void;
  onMessage: () => void;
  messageDisabled?: boolean;
  profileName: string;
  offer: OfferRecord | null;
  zIndex: number;
}) {
  if (!offer) return null;
  const description = offer.description?.trim() || '';
  const url = offer.url?.trim() || '';

  return (
    <OsHugSheet
      open={open}
      onClose={onClose}
      label={offer.title}
      copy={profileName}
      closeAriaLabel="Close offer"
      backdropLabel="Close offer"
      zIndex={zIndex}
      footer={
        <OsSheetFooter>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready={!messageDisabled}
              disabled={messageDisabled}
              onClick={onMessage}
            >
              Message
            </OsSheetAction>
          </OsSheetActions>
        </OsSheetFooter>
      }
    >
      {description ? (
        <div className="portfolio-hiring-detail-copy">
          <PortfolioBioBlocks text={description} headingAs="p" />
        </div>
      ) : null}
      {url ? (
        <a
          className="portfolio-hiring-meta portfolio-hiring-detail-meta portfolio-offer-link"
          href={url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {offerHost(url)}
        </a>
      ) : null}
      {offer.since ? (
        <>
          {description || url ? (
            <Divider
              variant="detail"
              className="portfolio-hiring-detail-divider"
            />
          ) : null}
          <OfferAddedTime
            since={offer.since}
            labeled
            className="portfolio-hiring-meta portfolio-hiring-detail-meta"
          />
        </>
      ) : null}
    </OsHugSheet>
  );
}

/**
 * Visitor offer drawer. One offer opens on its title. Several open as a
 * list titled Offers, then the same detail. Message sits above that detail.
 */
export function PortfolioOffersSheet({
  open,
  onClose,
  offers,
  bodyLoading = false,
  profileName,
  pageAccountId,
  avatarUrl = null,
  zIndex = SHEET_Z.list,
}: {
  open: boolean;
  onClose: () => void;
  offers: OfferRecord[];
  /** Rows still loading — in-sheet skeleton, not empty copy. */
  bodyLoading?: boolean;
  profileName: string;
  pageAccountId: string;
  avatarUrl?: string | null;
  zIndex?: number;
}) {
  const router = useRouter();
  const { accountId, isConnected } = useAppWallet();
  const { isMuting } = useViewerMute();
  const isSelf = accountId != null && accountIdsEqual(accountId, pageAccountId);
  const messagingBlocked =
    isBlockEitherWay(pageAccountId) ||
    isMuting(pageAccountId) ||
    isViewerMuting(pageAccountId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [messageOpen, setMessageOpen] = useState(false);

  if (!open && selectedId !== null) setSelectedId(null);

  const single = offers.length === 1 ? offers[0]! : null;
  const selected =
    single ?? offers.find((offer) => offer.offerId === selectedId) ?? null;
  const show = open;
  const listOpen = show && (bodyLoading || offers.length > 1);
  const detailOpen = show && !bodyLoading && selected != null;
  const detailZ = Math.max(zIndex + 2, SHEET_Z.nested);

  return (
    <>
      <OsHugSheet
        open={listOpen}
        onClose={() => {
          if (detailOpen) return;
          onClose();
        }}
        label="Offers"
        copy={profileName}
        closeAriaLabel="Close offers"
        backdropLabel="Close offers"
        zIndex={zIndex}
      >
        {bodyLoading ? (
          <PortfolioHiringListSkeleton rows={2} />
        ) : offers.length === 0 ? (
          <p className="app-storage-meta">No offers yet.</p>
        ) : (
          <ul className="portfolio-hiring-list">
            {offers.map((offer, index) => (
              <li key={offer.offerId} className="portfolio-hiring-item">
                {index > 0 ? <Divider variant="item" /> : null}
                <button
                  type="button"
                  className="portfolio-hiring-row"
                  onClick={() => setSelectedId(offer.offerId)}
                >
                  <span className="portfolio-hiring-title-row">
                    <p className="portfolio-hiring-title">{offer.title}</p>
                    <OfferAddedTime since={offer.since} />
                  </span>
                  {offer.description ? (
                    <p className="portfolio-hiring-teaser">
                      {profileBioPlainPreview(offer.description, {
                        maxBlocks: 1,
                      })}
                    </p>
                  ) : null}
                  {offer.url ? (
                    <p className="portfolio-hiring-meta">
                      {offerHost(offer.url)}
                    </p>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </OsHugSheet>
      <OfferDetailSheet
        open={detailOpen}
        onClose={() => {
          if (single) onClose();
          else setSelectedId(null);
        }}
        messageDisabled={messagingBlocked}
        onMessage={() => {
          if (messagingBlocked) return;
          if (!isConnected || isSelf) {
            router.push(
              isSelf ? messagesPath() : messagesPath({ peer: pageAccountId })
            );
            return;
          }
          setMessageOpen(true);
        }}
        profileName={profileName}
        offer={selected}
        zIndex={detailZ}
      />
      <DmComposeSheet
        open={messageOpen && !isSelf && !messagingBlocked}
        pageAccountId={pageAccountId}
        profileName={profileName}
        avatarUrl={avatarUrl}
        onOpenChange={setMessageOpen}
        zIndex={detailZ + 2}
      />
    </>
  );
}
