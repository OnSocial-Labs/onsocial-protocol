'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { InformationCircleIcon } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { useImmersiveTitleHandoff } from '@/hooks/use-immersive-title-handoff';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { PortfolioIdentityGestures } from '@/components/portfolio/portfolio-identity-gestures';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  CollectionAboutSheet,
  CollectionAboutTeaser,
} from '@/features/scarces/collection-about-sheet';
import { CollectionFactsSheet } from '@/features/scarces/collection-facts-sheet';
import { ticketEventScheduleFacts } from '@/features/scarces/ticket-event-facts';
import {
  collectionStatusLabel,
  deriveCollectionStatus,
  editionCoverUrl,
  fetchCollectionPreferIndexer,
  type CollectionView,
} from '@/features/scarces/collections-data';
import { heldEditionMark } from '@/features/collectibles/held-editions';
import { HeldEditionsSheet } from '@/features/collectibles/held-editions-sheet';
import {
  collectionCoverPostcard,
  peekOwnedTokenForCollection,
} from '@/features/scarces/collection-page-view';
import {
  fetchOwnedScarceByTokenId,
  fetchOwnedScarceForCollection,
  fetchOwnedScarcesForCollection,
  formatMarketRelativeTime,
  type OwnedScarceItem,
} from '@/features/market/market-listings';
import { CollectiblesPlaySkeleton } from '@/features/collectibles/collectibles-play-skeleton';
import { scarceRowPartyLead } from '@/lib/scarce-row-kind';
import { useScarceTransferCopies } from '@/features/scarces/use-scarce-transfer-copies';
import { useDropPlaceOpen } from '@/features/scarces/drop-place-open';
import { OsRowAction } from '@/lib/os-row-action';
import { socialTimeProps } from '@/lib/post-display';
import {
  collectionCreatorNameLine,
  collectionCreatorFaceSeed,
  fetchCollectionCreatorFace,
  type CollectionCreatorFace,
} from '@/features/scarces/collection-creator-face';
import { ScarceClipPlayer } from '@/features/scarces/scarce-clip-player';
import { CollectiblesHoldingRowMenu } from '@/features/collectibles/collectibles-holding-row-menu';
import { sheetZIndexOverCopyList } from '@/features/collectibles/edition-sheet-stack';
import { ScarceSellSheet } from '@/features/scarces/scarce-sell-sheet';
import { ScarceTransferSheet } from '@/features/scarces/scarce-transfer-sheet';
import { accountIdsEqual } from '@/lib/account-match';
import {
  refreshOwnedHoldings,
  sentTransferTokenIds,
} from '@/lib/owned-holdings-refresh';
import {
  APP_COLLECTIBLES_PATH,
  COLLECTIBLES_PLAY_PARAM,
  COLLECTIBLES_PLAY_TOKEN_PARAM,
  collectionPath,
} from '@/lib/app-routes';
import { osChromePageClassName } from '@/lib/os-chrome-page';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  getOfflineAlbum,
  playablesFromOfflineAlbum,
} from '@/lib/collectibles-offline';
import {
  collectiblesPlayBackHref,
  playTransferOpen,
} from '@/features/collectibles/collectibles-play-view';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { portfolioPath } from '@/lib/overlay-routes';
import { fallbackLabel } from '@/lib/profile-display';

interface PlayLoadState {
  collectionId: string;
  view: CollectionView | null;
  failed: boolean;
  offline: boolean;
  creatorAvatarUrl: string | null;
  creatorDisplayName: string | null;
}

function collectionViewFromOfflineAlbum(
  album: NonNullable<Awaited<ReturnType<typeof getOfflineAlbum>>>
): CollectionView {
  return {
    collectionId: album.collectionId,
    creatorId: album.creatorId?.trim() || '',
    title: album.title,
    mediaUrl: album.poster,
    priceNear: null,
    priceYocto: '0',
    totalSupply: 0,
    minted: 0,
    remaining: 0,
    startTimeMs: null,
    endTimeMs: null,
    createdAtMs: album.updatedAt,
    maxPerWallet: null,
    mintMode: '',
    paused: false,
    cancelled: false,
    soldOut: false,
    hasAllowlist: false,
    appId: null,
    appCommissionBps: null,
    kind: 'audio',
    audioFormat:
      album.audioFormat ??
      (album.tracks.length >= 2
        ? 'album'
        : album.tracks.length === 1
          ? 'single'
          : null),
    facets: album.facets ?? [],
    playables: playablesFromOfflineAlbum(album),
    readables: [],
    bookPdf: null,
    writingFormat: null,
    writingManifestCid: null,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    isVariations: false,
    randomAssignment: false,
    uncancellable: false,
    seriesId: album.seriesId?.trim() || null,
    seriesTitle: album.seriesTitle?.trim() || null,
    eventStartsAtMs: null,
    eventEndsAtMs: null,
    eventEndsAtPreviousMs: null,
    eventStartsAtPreviousMs: null,
    place: null,
    placeName: null,
    accessEndsAtMs: null,
    royalty: null,
  };
}

/**
 * Focused Collectibles player — music / video holdings land here from the vault
 * (Play / Watch). Immersive cover under nav; title hands off on scroll.
 */
export function CollectiblesPlayPanel({
  initialCollectionId = null,
  initialTokenId = null,
  initialView = null,
  initialCreator = null,
}: {
  initialCollectionId?: string | null;
  initialTokenId?: string | null;
  initialView?: CollectionView | null;
  initialCreator?: CollectionCreatorFace | null;
} = {}) {
  const searchParams = useSearchParams();
  const openDrop = useDropPlaceOpen();
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const collectionId =
    searchParams.get(COLLECTIBLES_PLAY_PARAM)?.trim() ||
    searchParams.get('collection')?.trim() ||
    initialCollectionId?.trim() ||
    '';
  const tokenIdParam =
    searchParams.get(COLLECTIBLES_PLAY_TOKEN_PARAM)?.trim() ||
    initialTokenId?.trim() ||
    '';
  const hasSsrLoad =
    Boolean(collectionId) &&
    initialCollectionId?.trim() === collectionId &&
    initialView != null;
  const ssrLoad: PlayLoadState | null = hasSsrLoad
    ? {
        collectionId,
        view: initialView,
        failed: false,
        offline: false,
        creatorAvatarUrl: initialCreator?.avatarUrl ?? null,
        creatorDisplayName: initialCreator?.displayName ?? null,
      }
    : null;
  const [clientLoad, setClientLoad] = useState<PlayLoadState | null>(null);
  // Prefer soft RPC refresh when present; keep SSR shell until then.
  const load =
    clientLoad?.collectionId === collectionId ? clientLoad : (ssrLoad ?? null);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [ownedByKey, setOwnedByKey] = useState<{
    key: string;
    item: OwnedScarceItem | null;
  } | null>(null);
  const [sellOpen, setSellOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [editionPickerOpen, setEditionPickerOpen] = useState(false);
  const [ownedCopies, setOwnedCopies] = useState<{
    key: string;
    editions: OwnedScarceItem[];
  } | null>(null);
  const [actionItem, setActionItem] = useState<OwnedScarceItem | null>(null);
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const heroTitleRef = useRef<HTMLHeadingElement | null>(null);
  const ownershipKey =
    isConnected && viewerAccountId && collectionId
      ? `${viewerAccountId}:${collectionId}:${tokenIdParam || '*'}`
      : '';

  // Soft RPC when SSR painted; full client load when landing without shell.
  useEffect(() => {
    if (!collectionId) return;
    let cancelled = false;
    void (async () => {
      if (hasSsrLoad) {
        const next = await fetchCollectionPreferIndexer(collectionId);
        if (cancelled || !next) return;
        setClientLoad({
          collectionId,
          view: next,
          failed: false,
          offline: false,
          creatorAvatarUrl: initialCreator?.avatarUrl ?? null,
          creatorDisplayName: initialCreator?.displayName ?? null,
        });
        return;
      }
      try {
        const client = createReadOnlyOnSocialClient();
        const view = await fetchCollectionPreferIndexer(collectionId);
        if (cancelled) return;
        if (!view) {
          const offline = await getOfflineAlbum(collectionId);
          if (cancelled) return;
          if (offline) {
            setClientLoad({
              collectionId,
              view: collectionViewFromOfflineAlbum(offline),
              failed: false,
              offline: true,
              creatorAvatarUrl: null,
              creatorDisplayName: null,
            });
            return;
          }
          setClientLoad({
            collectionId,
            view: null,
            failed: true,
            offline: false,
            creatorAvatarUrl: null,
            creatorDisplayName: null,
          });
          return;
        }
        const face = await fetchCollectionCreatorFace(client, view.creatorId);
        if (cancelled) return;
        setClientLoad({
          collectionId,
          view,
          failed: false,
          offline: false,
          creatorAvatarUrl: face.avatarUrl,
          creatorDisplayName: face.displayName,
        });
      } catch {
        const offline = await getOfflineAlbum(collectionId);
        if (cancelled) return;
        if (offline) {
          setClientLoad({
            collectionId,
            view: collectionViewFromOfflineAlbum(offline),
            failed: false,
            offline: true,
            creatorAvatarUrl: null,
            creatorDisplayName: null,
          });
          return;
        }
        setClientLoad({
          collectionId,
          view: null,
          failed: true,
          offline: false,
          creatorAvatarUrl: null,
          creatorDisplayName: null,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [collectionId, hasSsrLoad, initialCreator]);

  // Resolve owned edition for quiet Sell — prefer `?t=` (exact edition).
  useEffect(() => {
    if (!ownershipKey || !viewerAccountId || !collectionId) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return;
    }
    let cancelled = false;
    void (async () => {
      let item: OwnedScarceItem | null = null;
      if (tokenIdParam) {
        item = await fetchOwnedScarceByTokenId(viewerAccountId, tokenIdParam);
      }
      if (!item) {
        item = await fetchOwnedScarceForCollection(
          viewerAccountId,
          collectionId
        );
      }
      if (!cancelled) setOwnedByKey({ key: ownershipKey, item });
    })();
    return () => {
      cancelled = true;
    };
  }, [ownershipKey, viewerAccountId, collectionId, tokenIdParam]);

  const status = !collectionId
    ? 'error'
    : load?.collectionId !== collectionId
      ? 'loading'
      : load.failed || !load.view
        ? 'error'
        : 'ready';
  const view = load?.collectionId === collectionId ? load.view : null;
  const offlinePlayback =
    load?.collectionId === collectionId ? Boolean(load.offline) : false;
  const creatorAvatarUrl =
    load?.collectionId === collectionId ? load.creatorAvatarUrl : null;
  const creatorDisplayName =
    load?.collectionId === collectionId ? load.creatorDisplayName : null;
  const creatorNameLine = collectionCreatorNameLine(
    view?.creatorId ?? '',
    creatorDisplayName
  );
  const playables = view?.playables ?? [];
  const hasPlayables = playables.length > 0;
  const description = view?.description?.trim() ?? '';
  const aboutEvent = view ? ticketEventScheduleFacts(view, nowMs) : null;
  const aboutHasMore = Boolean(
    view &&
      ((aboutEvent && !aboutEvent.empty) ||
        (view.accessEndsAtMs != null && view.accessEndsAtMs > 0) ||
        view.seriesId ||
        view.createdAtMs > 0)
  );
  const aboutTeaserText =
    description ||
    aboutEvent?.place ||
    (view &&
    view.accessEndsAtMs != null &&
    view.accessEndsAtMs > 0 &&
    aboutEvent?.empty
      ? 'Access details'
      : '') ||
    (aboutHasMore ? 'About' : '');
  const creatorPartyLead = scarceRowPartyLead({
    mediumKind: view?.kind,
    audioFormat: view?.audioFormat ?? null,
    writingFormat: view?.writingFormat ?? null,
  });
  const releasedRel =
    view && view.createdAtMs > 0
      ? formatMarketRelativeTime(view.createdAtMs)
      : null;
  const dropHref = collectionId
    ? collectionPath(collectionId)
    : APP_COLLECTIBLES_PATH;
  const isSelf =
    Boolean(viewerAccountId) &&
    Boolean(view?.creatorId) &&
    accountIdsEqual(viewerAccountId!, view!.creatorId);
  /** Visitor gestures only — skip owner payout marks on a listen surface. */
  const showCreatorGestures =
    Boolean(view?.creatorId) && isConnected && !isSelf;
  const ownedItem =
    ownershipKey && ownedByKey?.key === ownershipKey ? ownedByKey.item : null;
  /** Query `?t=` wins; held token fills the same reserved seat (never inserts a line). */
  const faceEditionToken =
    tokenIdParam ||
    ownedItem?.tokenId?.trim() ||
    peekOwnedTokenForCollection(viewerAccountId, collectionId)?.trim() ||
    '';
  const editionMark = faceEditionToken
    ? heldEditionMark(faceEditionToken)
    : null;
  /** Prefer live drop tracks so Sell keeps the same persist session as Play. */
  const sellItem = useMemo(() => {
    if (!ownedItem) return null;
    if (ownedItem.playables?.length || ownedItem.playable) return ownedItem;
    const fromView = view?.playables ?? [];
    if (fromView.length === 0) return ownedItem;
    return {
      ...ownedItem,
      playable: fromView[0],
      playables: fromView,
      ...(view?.mediaUrl?.trim() && !ownedItem.mediaUrl
        ? { mediaUrl: view.mediaUrl.trim() }
        : {}),
    };
  }, [ownedItem, view]);
  const isListed = ownedItem != null && ownedItem.listingKind != null;
  /** Ownership fetch in flight — reserve the ⋮ seat so the title does not shove. */
  const ownershipPending =
    Boolean(ownershipKey) &&
    isConnected &&
    (ownedByKey == null || ownedByKey.key !== ownershipKey);
  const copiesKey =
    viewerAccountId && collectionId && sellItem
      ? `${viewerAccountId}:${collectionId}:${sellItem.tokenId}`
      : '';
  const copiesForPlay =
    ownedCopies && ownedCopies.key === copiesKey ? ownedCopies.editions : null;

  // Sibling copies load while the player is up so Transfer only opens.
  useEffect(() => {
    if (!copiesKey || !viewerAccountId || !collectionId) return;
    let cancelled = false;
    void fetchOwnedScarcesForCollection(viewerAccountId, collectionId)
      .then((editions) => {
        if (!cancelled) setOwnedCopies({ key: copiesKey, editions });
      })
      .catch(() => {
        if (!cancelled) setOwnedCopies({ key: copiesKey, editions: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [copiesKey, viewerAccountId, collectionId]);
  const playTransferItems = useMemo(
    () => (sellItem ? [sellItem] : []),
    [sellItem]
  );
  const playTransferCopies = useScarceTransferCopies({
    items: playTransferItems,
    ownerAccountId: viewerAccountId,
    supplied: copiesForPlay,
    suppliedComplete: copiesForPlay != null && copiesForPlay.length > 0,
  });
  const dropIsLive =
    view != null && deriveCollectionStatus(view, nowMs) === 'live';
  const screenTitle = view?.title?.trim() || 'Player';
  // Immersive chrome while loading so the cover shell matches ready geometry.
  const immersive =
    status === 'loading' || (status === 'ready' && view != null);

  // Keep Sale open chip honest while the mint window can flip.
  useEffect(() => {
    if (status !== 'ready') return;
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [status]);

  const handoffKey = immersive ? (view?.collectionId ?? null) : null;
  useImmersiveTitleHandoff(
    scrollRootRef,
    heroTitleRef,
    Boolean(handoffKey),
    handoffKey
  );

  const vaultBackHref = collectiblesPlayBackHref(viewerAccountId);
  const onHeaderBack = useOsDockBack(vaultBackHref);

  return (
    <OsAppScreen
      title={screenTitle}
      backFallbackHref={vaultBackHref}
      leading={
        <OsHeaderBack fallbackHref={vaultBackHref} onBack={onHeaderBack} />
      }
      // Header chevron only — same leave as Read / listen; no dock back.
      dockBack={false}
      immersiveHeader={immersive}
      glassChrome={!immersive}
      scrollRootRef={scrollRootRef}
      actions={
        status === 'ready' && view && !offlinePlayback ? (
          <OsRowAction
            className={`collectibles-play-drop-action${
              dropIsLive ? ' is-live' : ''
            }`}
            onClick={() => {
              if (!collectionId) return;
              openDrop({
                href: dropHref,
                initial: view,
                initialCreator: collectionCreatorFaceSeed({
                  displayName: creatorDisplayName,
                  avatarUrl: creatorAvatarUrl,
                }),
              });
            }}
          >
            {dropIsLive ? (
              <span className="collectibles-play-drop-live" aria-hidden />
            ) : null}
            <span>View drop</span>
            {dropIsLive ? (
              <span className="collectibles-play-drop-live-label">
                {collectionStatusLabel('live')}
              </span>
            ) : null}
          </OsRowAction>
        ) : undefined
      }
    >
      {immersive ? <div aria-hidden className="os-chrome-glass" /> : null}

      <div
        className={osChromePageClassName(
          'market-page',
          'collectibles-play-page',
          immersive && 'is-immersive'
        )}
      >
        {status === 'loading' ? <CollectiblesPlaySkeleton /> : null}

        {status !== 'loading' ? (
          <OsPageBodyAppear>
            {status === 'error' || !view ? (
              <div className="market-page-empty">
                <p className="market-page-empty-copy">
                  Couldn’t open this collectible.
                </p>
                <OsEmptyAction href={vaultBackHref}>
                  Back to Collectibles
                </OsEmptyAction>
              </div>
            ) : null}

            {status === 'ready' && view ? (
              <div className="collectibles-play-body">
                {hasPlayables ? (
                  <ScarceClipPlayer
                    key={playables[0]!.url}
                    clip={playables[0]!}
                    tracks={playables}
                    poster={editionCoverUrl(view, faceEditionToken || null)}
                    layout="cover"
                    postcard={collectionCoverPostcard(view.kind)}
                    persist={{
                      collectionId: view.collectionId,
                      title: view.title,
                      creatorId: view.creatorId,
                      seriesId: view.seriesId,
                      seriesTitle: view.seriesTitle,
                      audioFormat: view.audioFormat,
                      facets: view.facets,
                    }}
                    creatorId={offlinePlayback ? null : view.creatorId}
                    canKeepOffline={
                      offlinePlayback
                        ? true
                        : isSelf
                          ? true
                          : !isConnected
                            ? false
                            : !ownershipKey || ownedByKey?.key !== ownershipKey
                              ? null
                              : ownedItem != null
                    }
                  />
                ) : (
                  <div className="market-page-empty">
                    <p className="market-page-empty-copy">
                      This drop has no playable tracks yet.
                    </p>
                  </div>
                )}

                <div className="collectibles-play-title-row collection-title-row">
                  <div className="collectibles-play-title-block">
                    <h1 className="collectibles-play-title" ref={heroTitleRef}>
                      {view.title}
                    </h1>
                  </div>
                  <div className="drops-discovery-head-trail">
                    {editionMark ? (
                      <span className="collection-edition-trail">
                        {editionMark}
                      </span>
                    ) : null}
                    {sellItem || isListed || ownershipPending ? (
                      <div
                        className={`collection-product-manage${
                          ownershipPending && !sellItem && !isListed
                            ? ' is-ownership-pending'
                            : ''
                        }`}
                      >
                        {sellItem ? (
                          <CollectiblesHoldingRowMenu
                            item={
                              view?.burnable === true
                                ? { ...sellItem, burnable: true }
                                : view?.burnable === false
                                  ? { ...sellItem, burnable: false }
                                  : sellItem
                            }
                            onList={() => {
                              setActionItem(null);
                              setSellOpen(true);
                            }}
                            onTransfer={() => {
                              if (
                                playTransferOpen(copiesForPlay) === 'picker'
                              ) {
                                setEditionPickerOpen(true);
                                return;
                              }
                              setActionItem(null);
                              setTransferOpen(true);
                            }}
                            onDelisted={() => {
                              if (
                                !ownershipKey ||
                                !viewerAccountId ||
                                !collectionId
                              )
                                return;
                              refreshOwnedHoldings(viewerAccountId);
                              void (async () => {
                                const next = tokenIdParam
                                  ? await fetchOwnedScarceByTokenId(
                                      viewerAccountId,
                                      tokenIdParam
                                    )
                                  : await fetchOwnedScarceForCollection(
                                      viewerAccountId,
                                      collectionId
                                    );
                                setOwnedByKey({
                                  key: ownershipKey,
                                  item: next,
                                });
                              })();
                            }}
                            onBurned={() => {
                              if (
                                !ownershipKey ||
                                !viewerAccountId ||
                                !collectionId
                              )
                                return;
                              const burnedId =
                                sellItem?.tokenId || tokenIdParam || '';
                              refreshOwnedHoldings(viewerAccountId, {
                                goneTokenIds: burnedId ? [burnedId] : undefined,
                                collectionIds: [collectionId],
                              });
                              void fetchOwnedScarceForCollection(
                                viewerAccountId,
                                collectionId
                              ).then((next) => {
                                setOwnedByKey({
                                  key: ownershipKey,
                                  item: next,
                                });
                              });
                            }}
                          />
                        ) : isListed ? (
                          <span className="collectibles-play-listed">
                            Listed
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                {offlinePlayback ? null : (
                  <div className="collectibles-play-creator collection-meta">
                    <Link
                      href={portfolioPath(view.creatorId)}
                      scroll={false}
                      className="collection-meta-avatar-link"
                      tabIndex={-1}
                      aria-hidden
                    >
                      <AccountAvatar
                        accountId={view.creatorId}
                        src={creatorAvatarUrl}
                        fallbackInitial={creatorNameLine}
                        size="sm"
                        className="collection-meta-avatar"
                      />
                    </Link>
                    <div className="collection-meta-copy">
                      <span className="drops-discovery-lead">
                        {creatorPartyLead}
                      </span>
                      <Link
                        href={portfolioPath(view.creatorId)}
                        scroll={false}
                        className="collection-meta-creator-name"
                      >
                        {creatorNameLine}
                      </Link>
                      <div className="collection-meta-sub">
                        <Link
                          href={portfolioPath(view.creatorId)}
                          scroll={false}
                          className="collection-meta-handle"
                        >
                          @{fallbackLabel(view.creatorId)}
                        </Link>
                        {releasedRel ? (
                          <>
                            <span className="collection-meta-sep" aria-hidden>
                              ·
                            </span>
                            <time
                              className="collection-meta-time"
                              {...(view
                                ? socialTimeProps(view.createdAtMs)
                                : {})}
                            >
                              {releasedRel}
                            </time>
                          </>
                        ) : null}
                        <span className="collection-meta-sep" aria-hidden>
                          ·
                        </span>
                        <button
                          type="button"
                          className="guild-hero-facts-button collectibles-play-facts"
                          aria-label="Drop facts"
                          onClick={() => {
                            setNowMs(Date.now());
                            setFactsOpen(true);
                          }}
                        >
                          <InformationCircleIcon
                            className="guild-hero-facts-icon"
                            aria-hidden
                          />
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {showCreatorGestures ? (
                  <div className="collectibles-play-gestures">
                    <PortfolioIdentityGestures
                      pageAccountId={view.creatorId}
                      profileName={creatorDisplayName}
                      avatarUrl={creatorAvatarUrl}
                    />
                  </div>
                ) : null}

                {aboutTeaserText ? (
                  <CollectionAboutTeaser
                    text={aboutTeaserText}
                    hasMore={aboutHasMore}
                    onReadMore={() => setAboutOpen(true)}
                  />
                ) : null}
              </div>
            ) : null}
          </OsPageBodyAppear>
        ) : null}
      </div>

      {view ? (
        <>
          <CollectionAboutSheet
            open={aboutOpen}
            onClose={() => setAboutOpen(false)}
            view={view}
          />
          <CollectionFactsSheet
            open={factsOpen}
            onClose={() => setFactsOpen(false)}
            view={view}
            nowMs={nowMs}
          />
        </>
      ) : null}

      <HeldEditionsSheet
        open={editionPickerOpen}
        title={view?.title ?? sellItem?.title ?? ''}
        editions={copiesForPlay ?? []}
        choose="send"
        resumeReturn
        onClose={() => setEditionPickerOpen(false)}
        onChoose={(item) => {
          setActionItem(item);
          setTransferOpen(true);
        }}
        onTransfer={(item) => {
          setActionItem(item);
          setTransferOpen(true);
        }}
        onSell={(item) => {
          setActionItem(item);
          setSellOpen(true);
        }}
      />
      <ScarceTransferSheet
        open={transferOpen && (actionItem ?? sellItem) != null}
        item={actionItem ?? sellItem}
        ownerAccountId={viewerAccountId}
        zIndex={sheetZIndexOverCopyList(editionPickerOpen)}
        onOpenChange={setTransferOpen}
        copies={playTransferCopies(actionItem ?? sellItem)}
        onConfirmed={(detail) => {
          if (!viewerAccountId) return;
          refreshOwnedHoldings(viewerAccountId, {
            goneTokenIds: sentTransferTokenIds(detail),
            collectionIds: collectionId ? [collectionId] : undefined,
          });
          if (ownershipKey) {
            setOwnedByKey({ key: ownershipKey, item: null });
          }
        }}
        onTransferred={() => {
          if (!ownershipKey || !viewerAccountId || !collectionId) return;
          void (async () => {
            let item = tokenIdParam
              ? await fetchOwnedScarceByTokenId(viewerAccountId, tokenIdParam)
              : null;
            if (!item) {
              item = await fetchOwnedScarceForCollection(
                viewerAccountId,
                collectionId
              );
            }
            setOwnedByKey({ key: ownershipKey, item });
          })();
        }}
      />
      <ScarceSellSheet
        open={sellOpen && (actionItem ?? sellItem) != null}
        item={actionItem ?? sellItem}
        sellerAccountId={viewerAccountId}
        zIndex={sheetZIndexOverCopyList(editionPickerOpen)}
        onOpenChange={setSellOpen}
        onListed={() => {
          setSellOpen(false);
          if (!ownershipKey || !viewerAccountId || !collectionId) return;
          refreshOwnedHoldings(viewerAccountId);
          void (async () => {
            const item = tokenIdParam
              ? await fetchOwnedScarceByTokenId(viewerAccountId, tokenIdParam)
              : await fetchOwnedScarceForCollection(
                  viewerAccountId,
                  collectionId
                );
            setOwnedByKey({ key: ownershipKey, item });
          })();
        }}
      />
    </OsAppScreen>
  );
}
