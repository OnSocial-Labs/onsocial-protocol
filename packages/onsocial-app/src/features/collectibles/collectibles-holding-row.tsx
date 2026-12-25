'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  collectionIdFromTokenId,
  formatMarketVerbStamp,
  heldShelfStamp,
} from '@/features/market/market-listings';
import { OwnedShowPassSheet } from '@/features/scarces/owned-show-pass-sheet';
import { prefetchShowPass } from '@/features/scarces/show-pass-ahead';
import { HeldPostcardFace } from '@/features/scarces/held-postcard-face';
import { prefetchPostcardBack } from '@/features/scarces/postcard-back-ahead';
import { useHeldPostcardReturnResume } from '@/features/scarces/use-held-postcard-return';
import { heldPostcardFlipToken } from '@/features/scarces/held-postcard-flip';
import {
  appendEach,
  quantityMark,
} from '@/features/scarces/quantity-count-format';
import { heldEditionRowMark } from '@/features/collectibles/held-editions';
import { ScarceNoteMark } from '@/features/scarces/scarce-note-mark';
import {
  rememberCollectiblesManageFocus,
  restoreCollectiblesManageFocus,
} from '@/features/collectibles/collectibles-manage-focus';
import { ScarceNoteSheet } from '@/features/scarces/scarce-note-sheet';
import { ScarceTokenHistorySheet } from '@/features/scarces/scarce-token-history-sheet';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';
import { socialTimeProps } from '@/lib/post-display';
import {
  heldEditionDestination,
  holdingsPlayHref,
  type PortfolioHoldingPeek,
} from '@/lib/portfolio-holdings';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import {
  DropPlaceLink,
  useDropPlaceOpen,
} from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { collectionPath } from '@/lib/app-routes';
import { OsRowAction } from '@/lib/os-row-action';
import { scarceRowPartyLead } from '@/lib/scarce-row-kind';

interface CollectiblesHoldingRowProps {
  item: PortfolioHoldingPeek & { editions?: PortfolioHoldingPeek[] };
  /** Collapsed edition count when several tokens share one collection. */
  editionCount?: number;
  /** Grouped drop: the row opens the edition list instead of the drop. */
  onOpenEditions?: () => void;
  /** Owner-only manage menu — rendered beside the received time. */
  ownerMenu?: ReactNode;
  /** Hide the maker when the row already sits under a creator heading. */
  hideCreator?: boolean;
  authorDisplayName?: string | null;
  authorAvatarUrl?: string | null;
  /** Connected viewer holds this copy, so a lone postcard can flip. */
  viewerHolds?: boolean;
  /** Owner vault only. Visitors never see the note mark. */
  isSelf?: boolean;
}

function formatHoldingPrice(priceNear: string): string {
  const n = Number.parseFloat(priceNear);
  if (!Number.isFinite(n)) return priceNear;
  return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
}

/** Ask for the row. The dollar sticker wins; a zero NEAR ask stays quiet. */
export function collectiblesHoldingAsk(
  item: Pick<PortfolioHoldingPeek, 'listedPriceNear' | 'listedUsdE6'>
): string | null {
  const dollars = dollarStickerLabel(item.listedUsdE6);
  if (dollars) return dollars;
  const near = item.listedPriceNear?.trim() || '';
  if (!near || !Number.isFinite(Number.parseFloat(near))) return null;
  if (Number.parseFloat(near) <= 0) return null;
  return `${formatHoldingPrice(near)} NEAR`;
}

type HoldingSalePeek = Pick<
  PortfolioHoldingPeek,
  'listedPriceNear' | 'listedUsdE6' | 'listingKind'
>;

/** How many folded copies are on sale, and whether they share one ask. */
export function collectiblesFoldedSale(editions: readonly HoldingSalePeek[]): {
  listedCount: number;
  ask: string | null;
  allAuction: boolean;
} {
  const listed = editions.filter((entry) => entry.listingKind != null);
  const asks = new Set(
    listed.map((entry) => collectiblesHoldingAsk(entry) ?? '')
  );
  return {
    listedCount: listed.length,
    ask: asks.size === 1 ? [...asks][0] || null : null,
    allAuction:
      listed.length > 0 && listed.every((e) => e.listingKind === 'auction'),
  };
}

/**
 * Collapsed count, seat, and sale state on one meta line — never a second
 * title row. Kind lives on the party lead when the maker face is shown;
 * pass `omitKind` then so the fact line does not repeat it.
 * `lead` is kind and edition; `trail` is the listing price. The note mark
 * sits between them.
 */
export function collectiblesHoldingFactParts(
  item: Pick<PortfolioHoldingPeek, 'kindLabel' | 'tokenId'> & HoldingSalePeek,
  editionCount = 1,
  editions?: readonly HoldingSalePeek[],
  opts?: { omitKind?: boolean }
): { lead: string; trail: string } {
  const kind = opts?.omitKind ? '' : item.kindLabel.trim();
  const seatOrCount =
    heldEditionRowMark(item.tokenId, editionCount) ??
    quantityMark(editionCount) ??
    '';
  const lead = [kind, seatOrCount].filter(Boolean).join(' · ');
  const trailParts: string[] = [];
  if (editionCount > 1 && editions && editions.length > 1) {
    const folded = collectiblesFoldedSale(editions);
    if (folded.listedCount === 0) return { lead, trail: '' };
    const allListed = folded.listedCount === editionCount;
    if (allListed && folded.ask) {
      if (folded.allAuction) trailParts.push('Reserve');
      trailParts.push(appendEach(folded.ask, editionCount));
    } else {
      trailParts.push(
        folded.listedCount === 1 ? '1 listed' : `${folded.listedCount} listed`
      );
    }
    return { lead, trail: trailParts.filter(Boolean).join(' · ') };
  }
  const ask = collectiblesHoldingAsk(item);
  if (ask) {
    const amount = appendEach(ask, editionCount);
    if (item.listingKind === 'auction') trailParts.push('Reserve');
    trailParts.push(amount);
  }
  return { lead, trail: trailParts.filter(Boolean).join(' · ') };
}

/** Owned scarce in the Collectibles vault — use-first CTA (Read / Play / …). */
export function CollectiblesHoldingRow({
  item,
  editionCount = 1,
  onOpenEditions,
  ownerMenu = null,
  hideCreator = false,
  authorDisplayName = null,
  authorAvatarUrl = null,
  viewerHolds = false,
  isSelf = false,
}: CollectiblesHoldingRowProps) {
  const { accountId: viewerAccountId } = useAppWallet();
  const { openRead } = usePostThreadLayer();
  const creatorId = item.creatorId?.trim() || null;
  // A folded row is several copies. Oldest mint stays the stamp; each
  // copy in the editions list says when this holder got that one.
  const shelfStamp = heldShelfStamp(
    editionCount > 1 ? { mintedAtMs: item.mintedAtMs } : item
  );
  const mintedRel = shelfStamp
    ? formatMarketVerbStamp(shelfStamp.verb, shelfStamp.atMs)
    : '';
  const [brokenMediaUrl, setBrokenMediaUrl] = useState<string | null>(null);
  const [passOpen, setPassOpen] = useState(false);
  const [passMounted, setPassMounted] = useState(false);
  const [postcardOpen, setPostcardOpen] = useState(false);
  const [postcardMounted, setPostcardMounted] = useState(false);
  const [postcardResumeFace, setPostcardResumeFace] = useState<
    'front' | 'back'
  >('front');
  const [noteOpen, setNoteOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const openDrop = useDropPlaceOpen();
  const showThumb = Boolean(item.mediaUrl) && brokenMediaUrl !== item.mediaUrl;
  // Token fallback — missing collectionId must not fall through to ?pass=1.
  const collectionId =
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || '';
  const opensPass = isPassMediumKind(item.mediumKind) && Boolean(collectionId);
  /** Lone held postcard — Open opens the postcard face with the flip. */
  const heldPostcardToken = heldPostcardFlipToken({
    mediumKind: item.mediumKind,
    tokenId: item.tokenId,
    editionCount,
    viewerHolds,
  });
  // Warm schedule + status so Show pass opens without late Expired / title.
  useEffect(() => {
    if (!opensPass || !collectionId) return;
    void prefetchShowPass({
      collectionId,
      tokenId: item.tokenId,
    });
  }, [collectionId, item.tokenId, opensPass]);
  // Warm the transfer note so the postcard face paints it on open.
  useEffect(() => {
    if (!heldPostcardToken) return;
    void prefetchPostcardBack(heldPostcardToken);
  }, [heldPostcardToken]);
  const postcardReturn = useHeldPostcardReturnResume(
    'shelf',
    heldPostcardToken
  );
  if (
    postcardReturn &&
    (!postcardOpen || postcardResumeFace !== postcardReturn.face)
  ) {
    setPostcardResumeFace(postcardReturn.face);
    setPostcardMounted(true);
    setPostcardOpen(true);
  }
  // Browse the drop — never ?pass=1 or the Collectibles player.
  const dropHref = collectionId ? collectionPath(collectionId) : null;
  const opensDropPage = Boolean(dropHref);
  const playHref = holdingsPlayHref({
    tokenId: item.tokenId,
    collectionId,
    mediumKind: item.mediumKind,
  });
  const dropInitial =
    opensDropPage && collectionId
      ? seedCollectionViewFromPeek({
          collectionId,
          title: item.title,
          coverUrl: item.mediaUrl,
          creatorId: item.creatorId,
          kind: item.mediumKind,
          audioFormat: item.audioFormat ?? null,
        })
      : null;
  const dropCreator = collectionCreatorFaceSeed({
    displayName: authorDisplayName,
    avatarUrl: authorAvatarUrl,
  });
  const readDestination = heldEditionDestination({
    tokenId: item.tokenId,
    collectionId,
    sourcePostPath: item.sourcePostPath ?? undefined,
    mediumKind: item.mediumKind,
  });
  /** Folio reader on the vault page — same as Just sold / drop place Read. */
  const opensInPlaceRead =
    item.actionLabel === 'Read' &&
    Boolean(collectionId) &&
    (readDestination.type === 'reader' || readDestination.type === 'article');
  const showMaker = Boolean(creatorId) && !hideCreator;
  const factParts = collectiblesHoldingFactParts(
    item,
    editionCount,
    item.editions,
    { omitKind: showMaker }
  );
  const fact = [factParts.lead, factParts.trail].filter(Boolean).join(' · ');
  const groupedNotes =
    editionCount > 1 && item.editions && item.editions.length > 1
      ? item.editions.some((edition) => Boolean(edition.noteMemo?.trim()))
      : Boolean(item.noteMemo?.trim());
  const showNoteMark = isSelf && groupedNotes;
  const partyLead = scarceRowPartyLead({
    mediumKind: item.mediumKind,
    audioFormat: item.audioFormat ?? null,
  });
  const rowHref = opensDropPage ? dropHref : item.href;
  const opensHistory =
    !onOpenEditions &&
    !opensDropPage &&
    !opensPass &&
    !opensInPlaceRead &&
    !heldPostcardToken &&
    !playHref &&
    !rowHref;
  const thumbFace = showThumb ? (
    <CatalogThumbImage
      src={item.mediaUrl!}
      onError={() => setBrokenMediaUrl(item.mediaUrl ?? null)}
    />
  ) : (
    <span className="market-listing-thumb-fallback" />
  );

  return (
    <div
      className="market-listing-row collectibles-holding-row"
      role="listitem"
    >
      {onOpenEditions ? (
        <button
          type="button"
          className="market-listing-row-open"
          aria-label={`Choose an edition of ${item.title}`}
          onClick={onOpenEditions}
        />
      ) : opensDropPage && dropHref ? (
        <DropPlaceLink
          href={dropHref}
          initial={dropInitial}
          initialCreator={dropCreator}
          className="market-listing-row-open"
          aria-label={`Open drop for ${item.title}`}
        />
      ) : rowHref ? (
        <Link
          href={rowHref}
          scroll={false}
          className="market-listing-row-open"
          aria-label={item.title}
        />
      ) : opensHistory ? (
        <button
          type="button"
          className="market-listing-row-open"
          aria-label={`History for ${item.title}`}
          onClick={(event) => {
            rememberCollectiblesManageFocus(event.currentTarget);
            setHistoryOpen(true);
          }}
        />
      ) : null}
      <div
        className={`market-listing-thumb${showThumb ? ' has-media' : ''}`}
        aria-hidden
      >
        {thumbFace}
      </div>
      <div className="drops-discovery-body">
        <div className="drops-discovery-top">
          <div className="market-listing-head drops-discovery-head">
            <p className="market-listing-title">{item.title}</p>
          </div>
          <div className="market-listing-action-col drops-discovery-action-col collectibles-holding-action-col">
            <div className="drops-discovery-head-trail">
              {mintedRel && shelfStamp ? (
                <time
                  className="market-listing-meta-right"
                  {...socialTimeProps(shelfStamp.atMs)}
                >
                  {mintedRel}
                </time>
              ) : null}
              {ownerMenu}
            </div>
          </div>
        </div>
        <div className="drops-discovery-ledger">
          <div className="drops-discovery-stack">
            {showMaker && creatorId ? (
              <DiscoveryPartyStack
                accountId={creatorId}
                displayName={authorDisplayName}
                avatarUrl={authorAvatarUrl}
                lead={partyLead}
              />
            ) : null}
            {fact || showNoteMark ? (
              <p className="market-listing-meta market-listing-meta--price collectibles-holding-fact">
                {factParts.lead ? (
                  <span className="market-listing-own collectibles-holding-fact-lead">
                    {factParts.lead}
                  </span>
                ) : null}
                {showNoteMark ? (
                  <ScarceNoteMark
                    label={
                      editionCount > 1
                        ? `Notes for ${item.title}`
                        : `Note for ${item.title}`
                    }
                    onClick={() => {
                      if (editionCount > 1 && onOpenEditions) {
                        onOpenEditions();
                        return;
                      }
                      if (heldPostcardToken) {
                        setPostcardResumeFace('back');
                        setPostcardMounted(true);
                        setPostcardOpen(true);
                        return;
                      }
                      setNoteOpen(true);
                    }}
                  />
                ) : null}
                {factParts.trail ? (
                  <span className="market-listing-own collectibles-holding-fact-trail">
                    {factParts.lead || showNoteMark
                      ? ` · ${factParts.trail}`
                      : factParts.trail}
                  </span>
                ) : null}
              </p>
            ) : null}
          </div>
          <div className="market-listing-action-col drops-discovery-action-col collectibles-holding-action-col">
            {onOpenEditions ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
                onClick={onOpenEditions}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : opensPass ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
                onClick={() => {
                  setPassMounted(true);
                  setPassOpen(true);
                }}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : opensInPlaceRead ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
                onClick={() => {
                  if (!collectionId) return;
                  const seed = seedCollectionViewFromPeek({
                    collectionId,
                    title: item.title,
                    coverUrl: item.mediaUrl,
                    creatorId,
                    kind: item.mediumKind,
                  });
                  if (!seed) return;
                  openRead({
                    view: {
                      ...seed,
                      creatorId: creatorId ?? seed.creatorId,
                      sourcePostPath: item.sourcePostPath?.trim() || undefined,
                      createdAtMs:
                        item.mintedAtMs != null && item.mintedAtMs > 0
                          ? item.mintedAtMs
                          : seed.createdAtMs,
                    },
                    cover: item.mediaUrl,
                    editionToken: item.tokenId,
                    accountId: viewerAccountId,
                    historyHref: `${window.location.pathname}${window.location.search}`,
                  });
                }}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : heldPostcardToken ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
                onClick={() => {
                  setPostcardMounted(true);
                  setPostcardOpen(true);
                }}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : playHref ? (
              <OsRowAction
                href={playHref}
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : opensDropPage && dropHref ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
                onClick={() => {
                  openDrop({
                    href: dropHref,
                    initial: dropInitial,
                    initialCreator: dropCreator,
                  });
                }}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : item.href ? (
              <OsRowAction
                href={item.href}
                className="collectibles-holding-action"
                aria-label={`${item.actionLabel} ${item.title}`}
              >
                {item.actionLabel}
              </OsRowAction>
            ) : opensHistory ? (
              <OsRowAction
                className="collectibles-holding-action"
                aria-label={`History ${item.title}`}
                onClick={() => {
                  const active = document.activeElement;
                  rememberCollectiblesManageFocus(
                    active instanceof HTMLElement ? active : null
                  );
                  setHistoryOpen(true);
                }}
              >
                History
              </OsRowAction>
            ) : null}
          </div>
        </div>
      </div>
      {opensPass && passMounted ? (
        <OwnedShowPassSheet
          open={passOpen}
          onClose={() => setPassOpen(false)}
          title={item.title}
          cover={item.mediaUrl}
          collectionId={collectionId}
          tokenId={item.tokenId}
        />
      ) : null}
      {heldPostcardToken && postcardMounted ? (
        <HeldPostcardFace
          open={postcardOpen}
          onClose={() => {
            setPostcardOpen(false);
            setPostcardResumeFace('front');
            restoreCollectiblesManageFocus();
          }}
          resumeFace={postcardResumeFace}
          title={item.title}
          cover={item.mediaUrl}
          collectionId={collectionId || null}
          tokenId={heldPostcardToken}
          returnHost="shelf"
        />
      ) : null}
      {isSelf && editionCount <= 1 ? (
        <ScarceNoteSheet
          open={noteOpen}
          title={item.title}
          memo={item.noteMemo ?? ''}
          senderId={item.noteSenderId}
          sentAtMs={item.noteSentAtMs}
          onClose={() => {
            setNoteOpen(false);
            restoreCollectiblesManageFocus();
          }}
          onHistory={() => {
            setNoteOpen(false);
            setHistoryOpen(true);
          }}
        />
      ) : null}
      {(isSelf && editionCount <= 1) || opensHistory ? (
        <ScarceTokenHistorySheet
          open={historyOpen}
          onClose={() => {
            setHistoryOpen(false);
            restoreCollectiblesManageFocus();
          }}
          tokenId={item.tokenId}
          title={item.title}
        />
      ) : null}
    </div>
  );
}
