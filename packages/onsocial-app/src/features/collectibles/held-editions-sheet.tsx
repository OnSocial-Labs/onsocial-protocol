'use client';

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';

import {
  DirectionUpRightIcon,
  Divider,
  DotsVerticalIcon,
  InformationCircleIcon,
  OsHugSheet,
  replaceSheet,
  ShareIcon,
  SheetFactRow,
  stashHandoffRestoreTarget,
  TagIcon,
  TimeIcon,
} from '@onsocial/ui';
import {
  rememberCollectiblesManageFocus,
  restoreCollectiblesManageFocus,
} from '@/features/collectibles/collectibles-manage-focus';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import {
  heldEditionFactRows,
  heldEditionLabel,
  heldEditionListedState,
  heldEditionMark,
  heldEditionSheetTitle,
} from '@/features/collectibles/held-editions';
import {
  formatMarketVerbStamp,
  heldShelfStamp,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { ScarceTokenHistorySheet } from '@/features/scarces/scarce-token-history-sheet';
import { ownedScarceCanTransfer } from '@/features/scarces/scarce-transfer';
import { heldPostcardFlipToken } from '@/features/scarces/held-postcard-flip';
import { HeldPostcardFace } from '@/features/scarces/held-postcard-face';
import { useHeldPostcardReturnResume } from '@/features/scarces/use-held-postcard-return';
import { ScarceNoteMark } from '@/features/scarces/scarce-note-mark';
import { ScarceNoteSheet } from '@/features/scarces/scarce-note-sheet';
import { OsRowAction } from '@/lib/os-row-action';
import { heldEditionHref, holdingsActionLabel } from '@/lib/portfolio-holdings';
import { socialTimeProps } from '@/lib/post-display';
import { shareUrl } from '@/lib/share-url';
import { SHEET_Z } from '@/lib/sheet-z';

function absoluteAppUrl(path: string): string {
  const href = path.trim();
  if (!href) return '';
  if (/^https?:\/\//.test(href)) return href;
  if (typeof window === 'undefined') return href;
  return `${window.location.origin}${href.startsWith('/') ? href : `/${href}`}`;
}

/** Per-edition face. A missing file leaves the label, with no empty tile. */
function HeldEditionCover({ src }: { src: string }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    <img
      className="held-edition-cover"
      src={src}
      alt=""
      onError={() => setBroken(true)}
    />
  );
}

let heldEditionMenuClosedAt = 0;

function HeldEditionMenu({
  label,
  menuLabel,
  onTransfer,
  onSell,
  onShare,
  onHistory,
  onFacts,
}: {
  /** Row mark under the drop title, such as `#4`. */
  label: string;
  /** Copy name for the menu, such as `Edition #4`, where the title is gone. */
  menuLabel?: string;
  onTransfer?: () => void;
  onSell?: () => void;
  onShare?: () => void;
  onHistory?: () => void;
  onFacts?: () => void;
}) {
  const menu = menuLabel?.trim() || label;
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const choose = useCallback((action?: () => void) => {
    // The sheet leaves under the pointer, so this tap can land on More and reopen it.
    heldEditionMenuClosedAt = Date.now();
    setOpen(false);
    action?.();
  }, []);
  const handoff = useCallback(
    (action?: () => void) => {
      replaceSheet();
      const trigger = triggerRef.current;
      if (trigger) {
        stashHandoffRestoreTarget(trigger);
        rememberCollectiblesManageFocus(trigger);
      }
      choose(action);
    },
    [choose]
  );
  const items = useMemo<ActionDrawerItem[]>(() => {
    const list: ActionDrawerItem[] = [];
    if (onTransfer) {
      list.push({
        id: 'transfer',
        label: 'Transfer',
        leading: (
          <DirectionUpRightIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: () => handoff(onTransfer),
      });
    }
    if (onSell) {
      list.push({
        id: 'sell',
        label: 'List for sale',
        leading: <TagIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => handoff(onSell),
      });
    }
    if (onShare) {
      list.push({
        id: 'share',
        label: 'Share',
        leading: <ShareIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => choose(onShare),
      });
    }
    if (onHistory) {
      list.push({
        id: 'history',
        label: 'History',
        leading: <TimeIcon className="os-action-drawer-icon" aria-hidden />,
        onSelect: () => handoff(onHistory),
      });
    }
    if (onFacts) {
      list.push({
        id: 'facts',
        label: 'Facts',
        leading: (
          <InformationCircleIcon
            className="os-action-drawer-icon"
            aria-hidden
          />
        ),
        onSelect: () => handoff(onFacts),
      });
    }
    return list;
  }, [choose, handoff, onFacts, onHistory, onSell, onShare, onTransfer]);

  if (items.length === 0) return null;

  return (
    <div className="held-edition-menu">
      <button
        ref={triggerRef}
        type="button"
        className={`post-card-menu-trigger${open ? ' is-open' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`More for ${label}`}
        onClick={() => {
          if (Date.now() - heldEditionMenuClosedAt < 400) return;
          setOpen(true);
        }}
      >
        <DotsVerticalIcon className="post-card-menu-icon" aria-hidden />
      </button>
      <ActionDrawer
        open={open}
        onClose={() => setOpen(false)}
        label={menu}
        listAriaLabel={`Actions for ${menu}`}
        closeAriaLabel="Close more"
        zIndex={SHEET_Z.nested}
        items={items}
      />
    </div>
  );
}

/** Id, mint date, and a sale line for this copy. The edition list stays open. */
function HeldEditionFactsSheet({
  item,
  onClose,
}: {
  item: OwnedScarceItem | null;
  onClose: () => void;
}) {
  const label = item
    ? heldEditionLabel(item.tokenId, item.mediumKind)
    : 'Edition';
  const rows = item ? heldEditionFactRows(item) : [];
  return (
    <OsHugSheet
      open={item != null}
      onClose={onClose}
      chrome="facts"
      label="Facts"
      copy={label}
      closeAriaLabel="Close facts"
      backdropLabel="Close facts"
      zIndex={SHEET_Z.overShell}
      panelClassName="guild-facts-sheet-panel os-sheet-cap-standard"
      bodyClassName="guild-facts-sheet-body"
    >
      <div className="guild-facts held-edition-facts">
        {rows.map((row) => (
          <SheetFactRow key={row.label} label={row.label} value={row.value} />
        ))}
      </div>
    </OsHugSheet>
  );
}

/**
 * Editions of one drop. Face opens the drop (or sends when transferring).
 * The use pill (Show pass / Play / Read) mirrors the vault row.
 * Transfer, Sell, Share, History, and Facts sit in one menu — with icons.
 * Every copy keeps a shelf stamp when known: Minted, or Received after a transfer.
 */
export function HeldEditionList({
  editions,
  choose,
  onChoose,
  onUse,
  onTransfer,
  onSell,
  onShare,
  onHistory,
  onFacts,
  onOpenNote,
  renderOwnerMenu,
}: {
  editions: OwnedScarceItem[];
  /** Face opens the drop, or sends when the sheet was opened to transfer. */
  choose: 'open' | 'send';
  onChoose?: (item: OwnedScarceItem) => void;
  /** Use pill — Show pass / Play / Read for that copy. */
  onUse?: (item: OwnedScarceItem) => void;
  onTransfer?: (item: OwnedScarceItem) => void;
  onSell?: (item: OwnedScarceItem) => void;
  onShare?: (item: OwnedScarceItem) => void;
  onHistory?: (item: OwnedScarceItem) => void;
  onFacts?: (item: OwnedScarceItem) => void;
  /** Envelope on a copy whose latest transfer carried a personal note. */
  onOpenNote?: (item: OwnedScarceItem) => void;
  /** Listed copies swap the row menu for the owner's sale manage menu. */
  renderOwnerMenu?: (item: OwnedScarceItem) => ReactNode;
}) {
  const { accountId: viewerAccountId } = useAppWallet();
  const ownerView = editions.some(
    (item) =>
      Boolean(viewerAccountId) &&
      Boolean(item.ownerId) &&
      accountIdsEqual(item.ownerId!, viewerAccountId!)
  );

  if (editions.length === 0) {
    return <p className="held-edition-empty">Nothing to choose.</p>;
  }

  const showCovers = editions.length > 1;

  return (
    <div className="held-edition-list">
      {editions.map((item, index) => {
        const listed = item.listingKind != null;
        const canTransfer = Boolean(onTransfer) && ownedScarceCanTransfer(item);
        const canSell = Boolean(onSell) && !listed;
        const named = heldEditionLabel(item.tokenId, item.mediumKind);
        const label = heldEditionMark(item.tokenId) ?? named;
        const cover = item.mediaUrl?.trim() || '';
        const shelfStamp = heldShelfStamp(item);
        const mintedRel = shelfStamp
          ? formatMarketVerbStamp(shelfStamp.verb, shelfStamp.atMs)
          : '';
        const listedState = heldEditionListedState(item);
        const canShare = Boolean(onShare) && Boolean(heldEditionHref(item));
        const canChoose = choose === 'send' ? canTransfer : Boolean(onChoose);
        const useLabel = holdingsActionLabel(item.mediumKind);
        const viewerHolds = Boolean(
          viewerAccountId &&
            item.ownerId &&
            accountIdsEqual(item.ownerId, viewerAccountId)
        );
        /** Held postcard copy — the use pill opens its face with the flip. */
        const heldPostcardToken =
          choose === 'open'
            ? heldPostcardFlipToken({
                mediumKind: item.mediumKind,
                tokenId: item.tokenId,
                viewerHolds,
              })
            : '';
        const showUse =
          choose === 'open' &&
          Boolean(onUse) &&
          (useLabel !== 'Open' || Boolean(heldPostcardToken));
        const chooseVerb = choose === 'send' ? 'Send' : 'Open drop for';
        const chooseState = listedState
          ? `, ${listedState.badge === 'Auction' ? 'on auction' : 'listed'}${listedState.ask ? ` at ${listedState.ask}` : ''}`
          : '';
        const chooseName = `${chooseVerb} ${label}${chooseState}`;
        const coverFace = showCovers ? <HeldEditionCover src={cover} /> : null;
        const showNoteMark =
          ownerView &&
          viewerHolds &&
          Boolean(item.noteMemo?.trim()) &&
          Boolean(onOpenNote);
        const face = (
          <>
            {coverFace}
            <span className="held-edition-label-block">
              <span className="held-edition-label">{label}</span>
              {listedState?.ask ? (
                <span className="held-edition-listed">{listedState.ask}</span>
              ) : null}
            </span>
          </>
        );
        return (
          <div key={item.tokenId}>
            {index > 0 ? <Divider variant="item" /> : null}
            <div className="held-edition-row">
              <div className="held-edition-choose-cluster">
                {canChoose ? (
                  <button
                    type="button"
                    className="held-edition-choose"
                    aria-label={chooseName}
                    onClick={() =>
                      (choose === 'send'
                        ? (onChoose ?? onTransfer)
                        : onChoose)?.(item)
                    }
                  >
                    {face}
                  </button>
                ) : (
                  <span className="held-edition-choose">{face}</span>
                )}
                {showNoteMark ? (
                  <ScarceNoteMark
                    label={`Note for ${named}`}
                    onClick={() => onOpenNote?.(item)}
                  />
                ) : null}
                {listedState ? (
                  <span className="os-surface-row-badge held-edition-listed-badge">
                    {listedState.badge}
                  </span>
                ) : null}
              </div>
              <div className="held-edition-aside">
                <div className="drops-discovery-head-trail">
                  {mintedRel && shelfStamp ? (
                    <time
                      className="market-listing-meta-right"
                      {...socialTimeProps(shelfStamp.atMs)}
                    >
                      {mintedRel}
                    </time>
                  ) : null}
                  {listed && renderOwnerMenu ? (
                    renderOwnerMenu(item)
                  ) : (
                    <HeldEditionMenu
                      label={label}
                      menuLabel={named}
                      onTransfer={
                        canTransfer ? () => onTransfer?.(item) : undefined
                      }
                      onShare={canShare ? () => onShare?.(item) : undefined}
                      onSell={canSell ? () => onSell?.(item) : undefined}
                      onHistory={onHistory ? () => onHistory(item) : undefined}
                      onFacts={onFacts ? () => onFacts(item) : undefined}
                    />
                  )}
                </div>
                {showUse ? (
                  <OsRowAction
                    className="held-edition-use"
                    aria-label={`${useLabel} ${label}`}
                    onClick={() => onUse?.(item)}
                  >
                    {useLabel}
                  </OsRowAction>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function HeldEditionsSheet({
  open,
  title,
  editions,
  choose = 'open',
  onClose,
  onChoose,
  onUse,
  onTransfer,
  onSell,
  renderOwnerMenu,
  resumeReturn = false,
}: {
  open: boolean;
  title: string;
  editions: OwnedScarceItem[];
  choose?: 'open' | 'send';
  onClose: () => void;
  onChoose?: (item: OwnedScarceItem) => void;
  /** Show pass / Play / Read for the chosen copy. */
  onUse?: (item: OwnedScarceItem) => void;
  onTransfer?: (item: OwnedScarceItem) => void;
  onSell?: (item: OwnedScarceItem) => void;
  /** Listed copies swap the row menu for the owner's sale manage menu. */
  renderOwnerMenu?: (item: OwnedScarceItem) => ReactNode;
  /**
   * Play picker has no editions follow. Reopen the postcard here after a
   * sender Back. The follow already reopens its own walk.
   */
  resumeReturn?: boolean;
}) {
  const { setTxResult } = useAppTransactionFeedback();
  const { accountId: viewerAccountId } = useAppWallet();
  const [historyItem, setHistoryItem] = useState<OwnedScarceItem | null>(null);
  const [factsItem, setFactsItem] = useState<OwnedScarceItem | null>(null);
  const [noteItem, setNoteItem] = useState<OwnedScarceItem | null>(null);
  const [postcardNote, setPostcardNote] = useState<OwnedScarceItem | null>(
    null
  );
  const [postcardResumeFace, setPostcardResumeFace] = useState<
    'front' | 'back'
  >('front');
  const postcardReturn = useHeldPostcardReturnResume(
    'editions',
    undefined,
    open && resumeReturn
  );
  const postcardReturnItem = postcardReturn
    ? (editions.find((entry) => entry.tokenId === postcardReturn.tokenId) ??
      null)
    : null;
  if (
    postcardReturn &&
    postcardReturnItem &&
    (postcardNote?.tokenId !== postcardReturnItem.tokenId ||
      postcardResumeFace !== postcardReturn.face)
  ) {
    setPostcardResumeFace(postcardReturn.face);
    setPostcardNote(postcardReturnItem);
  }
  const shareEdition = useCallback(
    async (item: OwnedScarceItem) => {
      const path = heldEditionHref(item);
      if (!path) return;
      const title =
        item.title.trim() || heldEditionLabel(item.tokenId, item.mediumKind);
      const result = await shareUrl({
        url: absoluteAppUrl(path),
        title,
        text: `${title} on OnSocial`,
      });
      if (result === 'copied') {
        setTxResult({ type: 'success', msg: 'Link copied.' });
      } else if (result === 'failed') {
        setTxResult({ type: 'error', msg: "Could not share this copy." });
      }
    },
    [setTxResult]
  );
  const sheetTitle = heldEditionSheetTitle(choose, editions[0]?.mediumKind);
  const heading = title.trim() || sheetTitle;
  const chooseEdition = onChoose
    ? (item: OwnedScarceItem) => {
        onClose();
        onChoose(item);
      }
    : undefined;
  const useEdition = onUse
    ? (item: OwnedScarceItem) => {
        onUse(item);
      }
    : undefined;

  return (
    <>
      <OsHugSheet
        open={open}
        onClose={() => {
          onClose();
          restoreCollectiblesManageFocus();
        }}
        label={sheetTitle}
        copy={heading}
        closeAriaLabel={`Close ${sheetTitle.toLowerCase()}`}
        backdropLabel={`Close ${sheetTitle.toLowerCase()}`}
        zIndex={SHEET_Z.list}
        panelClassName="collection-activity-sheet-panel os-sheet-cap-standard held-editions-sheet-panel"
      >
        <HeldEditionList
          editions={editions}
          choose={choose}
          renderOwnerMenu={renderOwnerMenu}
          onChoose={chooseEdition}
          onUse={useEdition}
          onTransfer={
            onTransfer
              ? (item) => {
                  onClose();
                  onTransfer(item);
                }
              : undefined
          }
          onSell={
            onSell
              ? (item) => {
                  onClose();
                  onSell(item);
                }
              : undefined
          }
          onShare={(item) => {
            void shareEdition(item);
          }}
          onHistory={(item) => {
            setFactsItem(null);
            setNoteItem(null);
            setHistoryItem(item);
          }}
          onFacts={(item) => {
            setHistoryItem(null);
            setNoteItem(null);
            setFactsItem(item);
          }}
          onOpenNote={(item) => {
            const viewerHolds = Boolean(
              viewerAccountId &&
                item.ownerId &&
                accountIdsEqual(item.ownerId, viewerAccountId)
            );
            const flipToken = heldPostcardFlipToken({
              mediumKind: item.mediumKind,
              tokenId: item.tokenId,
              viewerHolds,
            });
            setHistoryItem(null);
            setFactsItem(null);
            if (flipToken) {
              setNoteItem(null);
              setPostcardResumeFace('front');
              setPostcardNote(item);
              return;
            }
            setPostcardNote(null);
            setNoteItem(item);
          }}
        />
      </OsHugSheet>
      <ScarceNoteSheet
        open={noteItem != null}
        title={
          noteItem
            ? heldEditionLabel(noteItem.tokenId, noteItem.mediumKind)
            : heading
        }
        memo={noteItem?.noteMemo ?? ''}
        senderId={noteItem?.noteSenderId}
        sentAtMs={noteItem?.noteSentAtMs}
        onClose={() => {
          setNoteItem(null);
          restoreCollectiblesManageFocus();
        }}
        onHistory={() => {
          const item = noteItem;
          setNoteItem(null);
          if (item) setHistoryItem(item);
        }}
      />
      {postcardNote ? (
        <HeldPostcardFace
          open
          onClose={() => {
            setPostcardNote(null);
            setPostcardResumeFace('front');
            restoreCollectiblesManageFocus();
          }}
          resumeFace={postcardResumeFace}
          title={
            postcardNote.title.trim() ||
            heldEditionLabel(postcardNote.tokenId, postcardNote.mediumKind)
          }
          cover={postcardNote.mediaUrl}
          collectionId={postcardNote.collectionId}
          tokenId={postcardNote.tokenId}
          returnHost="editions"
        />
      ) : null}
      <ScarceTokenHistorySheet
        open={historyItem != null}
        onClose={() => {
          setHistoryItem(null);
          restoreCollectiblesManageFocus();
        }}
        tokenId={historyItem?.tokenId ?? ''}
        title={
          historyItem
            ? heldEditionLabel(historyItem.tokenId, historyItem.mediumKind)
            : heading
        }
      />
      <HeldEditionFactsSheet
        item={factsItem}
        onClose={() => setFactsItem(null)}
      />
    </>
  );
}
