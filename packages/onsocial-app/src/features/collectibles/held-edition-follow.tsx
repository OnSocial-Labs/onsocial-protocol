'use client';

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import { HeldEditionsSheet } from '@/features/collectibles/held-editions-sheet';
import { heldEditionMark } from '@/features/collectibles/held-editions';
import { seedCollectionViewFromOwnedPass } from '@/features/market/market-drop-open';
import {
  collectionIdFromTokenId,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { useDropPlaceOpen } from '@/features/scarces/drop-place-open';
import { HeldPostcardFace } from '@/features/scarces/held-postcard-face';
import { heldPostcardFlipToken } from '@/features/scarces/held-postcard-flip';
import { prefetchPostcardBack } from '@/features/scarces/postcard-back-ahead';
import {
  heldPostcardReturnFaceFor,
  takeHeldPostcardReturn,
} from '@/features/scarces/held-postcard-return';
import { useHeldPostcardReturnRecord } from '@/features/scarces/use-held-postcard-return';
import { OwnedShowPassSheet } from '@/features/scarces/owned-show-pass-sheet';
import { prefetchShowPass } from '@/features/scarces/show-pass-ahead';
import { isPassMediumKind } from '@/features/scarces/ticket-pass-payload';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { parseInAppDropLayerHref } from '@/lib/app-routes';
import {
  heldEditionBrowseHref,
  heldEditionDestination,
} from '@/lib/portfolio-holdings';

/** Edition list: face soft-navs to the drop place; use pill does pass / play / read. */
export function HeldEditionFollow({
  open,
  title,
  editions,
  choose = 'open',
  onClose,
  onTransfer,
  onSell,
  renderOwnerMenu,
}: {
  open: boolean;
  title: string;
  editions: OwnedScarceItem[];
  choose?: 'open' | 'send';
  onClose: () => void;
  onTransfer?: (item: OwnedScarceItem) => void;
  onSell?: (item: OwnedScarceItem) => void;
  /** Listed copies swap the row menu for the owner's sale manage menu. */
  renderOwnerMenu?: (item: OwnedScarceItem) => ReactNode;
}) {
  const router = useRouter();
  const openDrop = useDropPlaceOpen();
  const { accountId } = useAppWallet();
  const { openRead } = usePostThreadLayer();
  const [pass, setPass] = useState<OwnedScarceItem | null>(null);
  /** Open postcard copy + the walk of held copies from the edition list. */
  const [postcardWalk, setPostcardWalk] = useState<{
    copies: OwnedScarceItem[];
    index: number;
  } | null>(null);
  const [postcardResumeFace, setPostcardResumeFace] = useState<
    'front' | 'back'
  >('front');
  const postcardReturnRecord = useHeldPostcardReturnRecord();

  const openOwnedDrop = (item: OwnedScarceItem, href: string) => {
    openDrop({
      href,
      initial: seedCollectionViewFromOwnedPass({
        collectionId:
          item.collectionId?.trim() ||
          collectionIdFromTokenId(item.tokenId) ||
          null,
        title: item.title,
        mediaUrl: item.mediaUrl,
        creatorId: item.creatorId,
        mediumKind: item.mediumKind,
        audioFormat: item.audioFormat ?? null,
      }),
    });
    onClose();
  };

  const followBrowse = (item: OwnedScarceItem) => {
    const href = heldEditionBrowseHref(item);
    if (!href) return;
    if (parseInAppDropLayerHref(href)) {
      openOwnedDrop(item, href);
      return;
    }
    router.push(href);
  };

  // Warm pass rows while the edition list is open.
  useEffect(() => {
    if (!open) return;
    for (const item of editions) {
      if (!isPassMediumKind(item.mediumKind)) continue;
      const collectionId =
        item.collectionId?.trim() ||
        collectionIdFromTokenId(item.tokenId) ||
        '';
      if (!collectionId) continue;
      void prefetchShowPass({
        collectionId,
        tokenId: item.tokenId,
      });
    }
  }, [editions, open]);

  const postcardReturnCopies =
    open && !postcardWalk
      ? editions.filter((entry) => {
          const viewerId = accountId?.trim() || '';
          return Boolean(
            heldPostcardFlipToken({
              mediumKind: entry.mediumKind,
              tokenId: entry.tokenId,
              viewerHolds: Boolean(
                viewerId &&
                  entry.ownerId &&
                  accountIdsEqual(entry.ownerId, viewerId)
              ),
            })
          );
        })
      : [];
  const postcardReturnIndex = postcardReturnCopies.findIndex((entry) =>
    Boolean(
      heldPostcardReturnFaceFor(postcardReturnRecord, entry.tokenId, 'editions')
    )
  );
  const postcardReturnFace =
    postcardReturnIndex >= 0
      ? heldPostcardReturnFaceFor(
          postcardReturnRecord,
          postcardReturnCopies[postcardReturnIndex]?.tokenId ?? '',
          'editions'
        )
      : null;
  if (postcardReturnFace && postcardReturnIndex >= 0 && !postcardWalk) {
    setPostcardResumeFace(postcardReturnFace);
    setPostcardWalk({
      copies: postcardReturnCopies,
      index: postcardReturnIndex,
    });
  }
  useLayoutEffect(() => {
    if (!postcardWalk) return;
    const tokenId =
      postcardWalk.copies[postcardWalk.index]?.tokenId?.trim() ?? '';
    if (!tokenId) return;
    if (!heldPostcardReturnFaceFor(postcardReturnRecord, tokenId, 'editions'))
      return;
    takeHeldPostcardReturn(tokenId);
  }, [postcardWalk, postcardReturnRecord]);

  const followUse = (item: OwnedScarceItem) => {
    const viewerId = accountId?.trim() || '';
    const viewerHoldsCopy = (entry: OwnedScarceItem) =>
      Boolean(
        viewerId && entry.ownerId && accountIdsEqual(entry.ownerId, viewerId)
      );
    const flipToken = heldPostcardFlipToken({
      mediumKind: item.mediumKind,
      tokenId: item.tokenId,
      viewerHolds: viewerHoldsCopy(item),
    });
    if (flipToken) {
      void prefetchPostcardBack(flipToken);
      const copies = editions.filter((entry) =>
        Boolean(
          heldPostcardFlipToken({
            mediumKind: entry.mediumKind,
            tokenId: entry.tokenId,
            viewerHolds: viewerHoldsCopy(entry),
          })
        )
      );
      const index = copies.findIndex((entry) => entry.tokenId === item.tokenId);
      setPostcardWalk({
        copies: index >= 0 ? copies : [item],
        index: Math.max(index, 0),
      });
      return;
    }
    const destination = heldEditionDestination(item);
    if (destination.type === 'pass') {
      const collectionId =
        item.collectionId?.trim() ||
        collectionIdFromTokenId(item.tokenId) ||
        '';
      if (collectionId) {
        void prefetchShowPass({
          collectionId,
          tokenId: item.tokenId,
        });
      }
      setPass(item);
      return;
    }
    if (destination.type === 'article' || destination.type === 'reader') {
      const collectionId =
        item.collectionId?.trim() ||
        collectionIdFromTokenId(item.tokenId) ||
        '';
      if (!collectionId) return;
      const seed = seedCollectionViewFromOwnedPass({
        collectionId,
        title: item.title,
        mediaUrl: item.mediaUrl,
        creatorId: item.creatorId,
        mediumKind: item.mediumKind,
        audioFormat: item.audioFormat ?? null,
      });
      if (!seed) return;
      openRead({
        view: {
          ...seed,
          creatorId: item.creatorId?.trim() || seed.creatorId,
          sourcePostPath: item.sourcePostPath?.trim() || undefined,
          createdAtMs:
            item.mintedAtMs != null && item.mintedAtMs > 0
              ? item.mintedAtMs
              : seed.createdAtMs,
        },
        cover: item.mediaUrl,
        editionToken: item.tokenId,
        accountId,
        historyHref: `${window.location.pathname}${window.location.search}`,
      });
      return;
    }
    if (destination.type === 'play') {
      const href = destination.href.trim();
      if (!href) return;
      router.push(href);
      return;
    }
    const href = destination.href?.trim() || '';
    if (!href) return;
    if (parseInAppDropLayerHref(href)) {
      openOwnedDrop(item, href);
      return;
    }
    router.push(href);
  };

  return (
    <>
      <HeldEditionsSheet
        open={open}
        title={title}
        editions={editions}
        choose={choose}
        onClose={onClose}
        renderOwnerMenu={renderOwnerMenu}
        onChoose={(item) => {
          if (choose === 'send') {
            onTransfer?.(item);
            return;
          }
          followBrowse(item);
        }}
        onUse={choose === 'open' ? followUse : undefined}
        onTransfer={onTransfer}
        onSell={onSell}
      />
      {pass ? (
        <OwnedShowPassSheet
          open
          onClose={() => setPass(null)}
          title={pass.title}
          cover={pass.mediaUrl}
          collectionId={
            pass.collectionId?.trim() ||
            collectionIdFromTokenId(pass.tokenId) ||
            ''
          }
          tokenId={pass.tokenId}
        />
      ) : null}
      {postcardWalk ? (
        <HeldPostcardFace
          open
          onClose={() => {
            setPostcardWalk(null);
            setPostcardResumeFace('front');
          }}
          resumeFace={postcardResumeFace}
          title={(() => {
            const copy = postcardWalk.copies[postcardWalk.index];
            const mark = copy ? heldEditionMark(copy.tokenId) : null;
            const name = copy?.title.trim() || title;
            return mark ? `${name} · ${mark}` : name;
          })()}
          cover={postcardWalk.copies[postcardWalk.index]?.mediaUrl}
          collectionId={postcardWalk.copies[postcardWalk.index]?.collectionId}
          tokenId={postcardWalk.copies[postcardWalk.index]?.tokenId ?? ''}
          returnHost="editions"
          onPrev={
            postcardWalk.index > 0
              ? () =>
                  setPostcardWalk((walk) =>
                    walk ? { ...walk, index: walk.index - 1 } : walk
                  )
              : undefined
          }
          onNext={
            postcardWalk.index < postcardWalk.copies.length - 1
              ? () =>
                  setPostcardWalk((walk) =>
                    walk ? { ...walk, index: walk.index + 1 } : walk
                  )
              : undefined
          }
          warmTokenIds={[
            postcardWalk.copies[postcardWalk.index - 1]?.tokenId,
            postcardWalk.copies[postcardWalk.index + 1]?.tokenId,
          ].filter((id): id is string => Boolean(id))}
        />
      ) : null}
    </>
  );
}
