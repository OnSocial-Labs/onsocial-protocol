import { peekOwnedVaultPage } from '@/features/market/owned-vault-cache';
import { APP_DROPS_PATH, collectionPath } from '@/lib/app-routes';
import { collectionIdFromTokenId } from '@/features/market/market-listings';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import { portfolioCollectiblesPath } from '@/lib/overlay-routes';
import type { CollectiblesNowPlayingSession } from '@/contexts/collectibles-now-playing-context';
import type {
  CollectionStatus,
  CollectionView,
} from '@/features/scarces/collections-data';
import { peekOwnedCollectionHold } from '@/features/scarces/owned-collection-hold-cache';

/** `?t=` only when it names this drop. */
export function editionTokenForCollection(
  collectionId: string,
  raw: string | null | undefined
): string {
  const token = raw?.trim() || '';
  const owner = collectionIdFromTokenId(token);
  return owner != null && owner === collectionId.trim() ? token : '';
}

/**
 * Live `?t=` after an href seed.
 * Before Next has reported `t`, an empty read must not wipe that seed.
 * Once `t` has been seen on this mounted drop, removing it clears the seat.
 */
export function nextEditionQueryToken(input: {
  seenToken: boolean;
  queryHasToken: boolean;
  token: string;
}): { seenToken: boolean; apply: string | null } {
  if (input.queryHasToken) {
    return { seenToken: true, apply: input.token };
  }
  if (!input.seenToken) {
    return { seenToken: false, apply: null };
  }
  return { seenToken: true, apply: '' };
}

/**
 * Album chrome (square audio shell, track list, per-track loves).
 * Audio / music only. A clip on Art or Postcard does not flip the hero.
 */
export function collectionCoverIsAudio(opts: {
  kind?: string | null;
  /** Kept for callers. Album chrome follows kind, not a clip on the drop. */
  playablesLength?: number;
}): boolean {
  void opts.playablesLength;
  const mediumKind = (opts.kind ?? '').trim().toLowerCase();
  return mediumKind === 'audio' || mediumKind === 'music';
}

/** Art matches create-drop: inset 1×1. Audio is also square. */
export function collectionCoverSquare(opts: {
  kind?: string | null;
  isAudio: boolean;
}): boolean {
  if (opts.isAudio) return true;
  return (opts.kind ?? '').trim().toLowerCase() === 'art';
}

/** Postcard matches create-drop: inset 3:2 landscape. */
export function collectionCoverPostcard(kind?: string | null): boolean {
  return (kind ?? '').trim().toLowerCase() === 'postcard';
}

/** Play on the Art / Postcard cover when a clip is attached. Audio uses the track list. */
export function collectionCoverShowsPlay(opts: {
  kind?: string | null;
  hasPlayables: boolean;
}): boolean {
  if (!opts.hasPlayables) return false;
  const kind = (opts.kind ?? '').trim().toLowerCase();
  return kind === 'art' || kind === 'postcard';
}

/**
 * Aa / thought cards — inset object, not immersive album bleed.
 * `cardBg` when theme was stamped; `thought`/`writing` for from-post text.
 */
export function collectionCoverIsTextCard(opts: {
  kind?: string | null;
  cardBg?: string | null;
  isAudio: boolean;
}): boolean {
  if (opts.isAudio) return false;
  const mediumKind = (opts.kind ?? '').trim().toLowerCase();
  return (
    Boolean(opts.cardBg?.trim()) ||
    mediumKind === 'thought' ||
    mediumKind === 'writing'
  );
}

/** Art stays an inset square — no 16/10 immersive bleed. */
export function collectionCoverImmersive(opts: {
  hasMedia: boolean;
  kind?: string | null;
}): boolean {
  if (!opts.hasMedia) return false;
  const kind = (opts.kind ?? '').trim().toLowerCase();
  return kind !== 'art' && kind !== 'postcard';
}

/**
 * Cold skeleton shape from a seed / soft-fill peek / SSR shell hint when
 * medium is known. True cold (nothing) keeps immersive banner + activity —
 * never guess audio.
 */
export function collectionPageSkeletonShape(
  seed: {
    kind?: string | null;
    playables?: { length: number } | null;
    mediaUrl?: string | null;
    cardBg?: string | null;
  } | null
): {
  isAudio: boolean;
  isSquare: boolean;
  isPostcard: boolean;
  isImmersive: boolean;
} {
  if (!seed) {
    return {
      isAudio: false,
      isSquare: false,
      isPostcard: false,
      isImmersive: true,
    };
  }
  const isAudio = collectionCoverIsAudio({
    kind: seed.kind,
    playablesLength: seed.playables?.length ?? 0,
  });
  return {
    isAudio,
    isSquare: collectionCoverSquare({ kind: seed.kind, isAudio }),
    isPostcard: !isAudio && collectionCoverPostcard(seed.kind),
    isImmersive: collectionCoverImmersive({
      hasMedia: Boolean(seed.mediaUrl || seed.cardBg),
      kind: seed.kind,
    }),
  };
}

/**
 * Sticky Mint band before allowlist remaining lands — same chassis as the CTA
 * so the footer pad does not appear after connect.
 */
export function collectionMintStickyPending(opts: {
  needsAllowlist: boolean;
  isConnected: boolean;
  allowlistRemaining: number | null;
}): boolean {
  return (
    opts.needsAllowlist && opts.isConnected && opts.allowlistRemaining == null
  );
}

/**
 * Reserve sticky Mint chrome on a cold skeleton when the seed already says
 * mint is plausible (live public, or upcoming allowlist).
 */
export function collectionMintStickyFromSeed(
  seed: {
    startTimeMs?: number | null;
    endTimeMs?: number | null;
    hasAllowlist?: boolean;
    cancelled?: boolean;
    paused?: boolean;
    soldOut?: boolean;
  } | null,
  nowMs = Date.now()
): boolean {
  if (!seed) return false;
  if (seed.cancelled || seed.soldOut || seed.paused) return false;
  if (seed.startTimeMs != null && seed.startTimeMs > nowMs) {
    return Boolean(seed.hasAllowlist);
  }
  if (seed.endTimeMs != null && seed.endTimeMs <= nowMs) return false;
  return true;
}

export type CollectionCoverExpandAction = 'artwork' | null;

/** Writing kind always opens Read — even before chapters hydrate. */
export function collectionOpensWritingReader(opts: {
  kind?: string | null;
  hasReadables: boolean;
}): boolean {
  if (opts.hasReadables) return true;
  return (opts.kind ?? '').trim().toLowerCase() === 'writing';
}

/**
 * Drop cover hit. The picture opens the larger picture.
 * Read, Play, and Show pass stay on the labeled actions under the cover.
 */
export function collectionCoverExpandAction(opts: {
  hasMedia: boolean;
}): CollectionCoverExpandAction {
  return opts.hasMedia ? 'artwork' : null;
}

/**
 * Drop-page ownership for layout.
 * - `holder` — creator or confirmed edition hold (Play / Read first)
 * - `visitor` — settled non-holder (inline tracks preview)
 * - `unknown` — wallet or ownership still resolving (no visitor flash)
 */
export type CollectionOwnership = 'unknown' | 'visitor' | 'holder';

export function resolveCollectionOwnership(opts: {
  isOwner: boolean;
  /** null = unchecked; true/false after seed or chain scan. */
  holdsEdition: boolean | null;
  walletLoading: boolean;
  viewerAccountId?: string | null;
  /** View drop — now-playing session is this collection. */
  playSessionMatches?: boolean;
}): CollectionOwnership {
  if (opts.isOwner || opts.holdsEdition === true) return 'holder';
  if (
    opts.holdsEdition == null &&
    Boolean(opts.viewerAccountId?.trim()) &&
    opts.playSessionMatches
  ) {
    return 'holder';
  }
  if (opts.walletLoading) return 'unknown';
  if (opts.holdsEdition == null && Boolean(opts.viewerAccountId?.trim())) {
    return 'unknown';
  }
  return 'visitor';
}

/** Holder / creator — Play / Read / Show pass first, commerce second. */
export function collectionUseFirst(ownership: CollectionOwnership): boolean {
  return ownership === 'holder';
}

/** Album track list — Audio kind only. A clip on Art or Postcard is a Play button. */
export function collectionShowInlineTracks(opts: {
  hasPlayables: boolean;
  isAudio: boolean;
}): boolean {
  return opts.isAudio && opts.hasPlayables;
}

/** First paint after an SSR catalog miss — skeleton until the client settles. */
export function collectionCatalogShell(opts: {
  hasView: boolean;
  ssrMiss: boolean;
  clientSettled: boolean;
}): 'drop' | 'skeleton' | 'unavailable' {
  if (opts.hasView) return 'drop';
  if (opts.ssrMiss && !opts.clientSettled) return 'skeleton';
  return 'unavailable';
}

/**
 * Drop place has no route `loading.tsx`. Soft tap paints via DropLayerSheet;
 * hard refresh paints this route. Never yield a second loading tree.
 */
export function collectionRouteYieldsLoadingSkeleton(_opts: {
  embedded: boolean;
  clientMounted: boolean;
}): boolean {
  return false;
}

/** Holders go back to the vault; visitors stay on Drops. */
export function collectionDropBackHref(opts: {
  useFirst: boolean;
  viewerAccountId?: string | null;
}): string {
  const account = opts.viewerAccountId?.trim();
  if (opts.useFirst && account) return portfolioCollectiblesPath(account);
  return APP_DROPS_PATH;
}

/** Door / redeem loading — leave to the drop when the id is known. */
export function collectionChildLeaveHref(collectionId?: string | null): string {
  const id = collectionId?.trim();
  return id ? collectionPath(id) : APP_DROPS_PATH;
}

function itemCollectionId(item: {
  collectionId?: string | null;
  tokenId: string;
}): string {
  return (
    item.collectionId?.trim() || collectionIdFromTokenId(item.tokenId) || ''
  );
}

/** Sync peek — coming from Collectibles must not flash visitor commerce. */
export function peekHoldsCollection(
  accountId: string | null | undefined,
  collectionId: string
): boolean {
  const owner = accountId?.trim();
  const id = collectionId.trim();
  if (!owner || !id) return false;
  const held = peekOwnedCollectionHold(owner, id);
  if (held !== undefined) return held != null;
  const page = peekOwnedVaultPage(owner);
  if (!page) return false;
  return page.items.some((item) => itemCollectionId(item) === id);
}

function peekStoredWalletAccountId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY);
  } catch {
    return null;
  }
}

/**
 * Live wallet id when present, else last persisted session account.
 * Imperative / effect only (warm open, wipe guards) — never during SSR
 * render. Drop face paint uses `useAppWallet().accountId` plus the SSR
 * hint cookie (`initialViewerAccountId`), not this peek.
 */
export function peekViewerAccountId(accountId?: string | null): string | null {
  const live = accountId?.trim();
  if (live) return live;
  return peekStoredWalletAccountId()?.trim() || null;
}

/**
 * Hold seed for the drop page from the React wallet id only.
 * Pass `useAppWallet().accountId` — that store already merges localStorage
 * after hydrate. Do not localStorage-peek here (SSR HTML must match).
 */
export function peekHoldsCollectionForDropPage(
  accountId: string | null | undefined,
  collectionId: string
): boolean {
  return peekHoldsCollection(accountId, collectionId);
}

export function peekOwnedTokenForCollection(
  accountId: string | null | undefined,
  collectionId: string
): string | null {
  const id = collectionId.trim();
  const owner = accountId?.trim();
  if (!id || !owner) return null;
  const held = peekOwnedCollectionHold(owner, id);
  if (typeof held === 'string' && held) return held;
  if (held === null) return null;
  const page = peekOwnedVaultPage(owner);
  return (
    page?.items
      .find((item) => itemCollectionId(item) === id)
      ?.tokenId?.trim() || null
  );
}

/**
 * First-paint hold for the drop face: last-good token cache, else vault peek.
 * `null` hold with a settled miss stays unknown so visitors do not flash holder
 * chrome; only a positive seed returns true. Account must be the React wallet
 * id (hydration-safe) — warm opens pass `peekViewerAccountId()` imperatively.
 */
export function peekDropFaceHoldSeed(
  accountId: string | null | undefined,
  collectionId: string
): { holds: boolean | null; tokenId: string | null } {
  const id = collectionId.trim();
  const owner = accountId?.trim();
  if (!id || !owner) return { holds: null, tokenId: null };
  const held = peekOwnedCollectionHold(owner, id);
  if (typeof held === 'string' && held) {
    return { holds: true, tokenId: held };
  }
  // Settled miss — visitor chrome from frame 1 (no Show pass ghost→gone).
  if (held === null) return { holds: false, tokenId: null };
  const tokenId = peekOwnedTokenForCollection(owner, id);
  if (tokenId) return { holds: true, tokenId };
  if (peekHoldsCollection(owner, id)) {
    return { holds: true, tokenId: null };
  }
  return { holds: null, tokenId: null };
}

/** Shared placeholder — cover/title/tracks paint; commerce soft-fills. */
function collectionViewPlaceholder(input: {
  collectionId: string;
  title: string;
  mediaUrl: string | null;
  creatorId?: string;
  appId?: string | null;
  kind?: string | null;
  audioFormat?: CollectionView['audioFormat'];
  playables?: CollectionView['playables'];
  description?: string | null;
}): CollectionView {
  const description = input.description?.trim() || undefined;
  return {
    collectionId: input.collectionId,
    creatorId: input.creatorId?.trim() || '',
    title: input.title,
    mediaUrl: input.mediaUrl,
    ...(description ? { description } : {}),
    priceNear: null,
    priceYocto: '0',
    totalSupply: 0,
    minted: 0,
    remaining: 0,
    startTimeMs: null,
    endTimeMs: null,
    createdAtMs: 0,
    maxPerWallet: null,
    mintMode: 'public',
    paused: false,
    cancelled: false,
    soldOut: false,
    hasAllowlist: false,
    appId: input.appId?.trim() || null,
    appCommissionBps: null,
    kind: input.kind ?? null,
    audioFormat: input.audioFormat ?? null,
    facets: [],
    playables: input.playables ?? [],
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
    seriesId: null,
    seriesTitle: null,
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
 * Optimistic view seed when navigating from Now Playing ("View drop").
 * Paints the album cover, title, and tracks on frame 1 without a skeleton flash.
 */
export function seedCollectionViewFromNowPlaying(
  session: CollectiblesNowPlayingSession
): CollectionView {
  const firstTrack = session.tracks[0];
  const artistId = firstTrack?.artist?.trim() || '';
  return collectionViewPlaceholder({
    collectionId: session.collectionId,
    creatorId: artistId,
    title: session.title,
    mediaUrl: session.poster,
    kind: 'audio',
    audioFormat: session.tracks.length > 1 ? 'album' : 'single',
    playables: session.tracks,
  });
}

/**
 * Peek / now-playing placeholders paint cover + title on frame 1 with
 * `createdAtMs === 0`. SSR catalog shells always carry a real createdAt —
 * only those may skip the first keyed soft-fill.
 */
export function collectionViewNeedsCatalogSoftFill(
  view: CollectionView | null | undefined
): boolean {
  if (!view) return true;
  return view.createdAtMs <= 0;
}

/**
 * Soft-fill peeks without a sale stamp must not claim “Sale open” — missing
 * start/end derives live, then catalog flips the header. Store / list seeds
 * stamp deal flags or window times so frame 1 can paint the real status.
 */
export function collectionSaleStatusPaintReady(
  view: CollectionView | null | undefined
): boolean {
  if (!view) return false;
  if (!collectionViewNeedsCatalogSoftFill(view)) return true;
  if (view.soldOut || view.paused || view.cancelled) return true;
  return view.startTimeMs != null || view.endTimeMs != null;
}

/**
 * Visible drop title for the face. Empty when missing or equal to the
 * collection id — never paint the id as a title (omit / shimmer instead).
 */
export function collectionFaceTitle(
  title: string | null | undefined,
  collectionId: string
): string {
  const trimmed = title?.trim() || '';
  const id = collectionId.trim();
  if (!trimmed || !id) return trimmed;
  if (trimmed === id) return '';
  return trimmed;
}

/**
 * List→place soft-fill seed (createdAtMs === 0). Face fields come from the
 * seed like Drops' row view; catalog still soft-fills quietly afterward.
 */
export function collectionSoftFillPeek(
  initial: CollectionView | null | undefined
): boolean {
  return initial != null && collectionViewNeedsCatalogSoftFill(initial);
}

/**
 * Soft-fill peek still waiting on catalog for the medium body.
 * Hold the tracks skeleton in place — never mount the seat only when
 * playables arrive (face-first then tracks = early partial paint).
 */
export function collectionMediumBodyPending(opts: {
  softFillPeek: boolean;
  isAudio: boolean;
  hasPlayables: boolean;
}): boolean {
  return opts.softFillPeek && opts.isAudio && !opts.hasPlayables;
}

/**
 * Soft-fill a peek seed with catalog without swapping frame-1 face chrome.
 * Keeps a real seed title (and jacket) stable so soft-fill does not jump
 * the hero; commerce / about sheet fields take the catalog values.
 */
export function mergeCatalogSoftFillIntoSeed(
  seed: CollectionView,
  catalog: CollectionView
): CollectionView {
  const seedTitle = collectionFaceTitle(seed.title, seed.collectionId);
  const catalogTitle = collectionFaceTitle(catalog.title, catalog.collectionId);
  const seedKind = seed.kind?.trim() || null;
  return {
    ...catalog,
    title: seedTitle || catalogTitle,
    mediaUrl: catalog.mediaUrl?.trim() || seed.mediaUrl,
    cardBg: catalog.cardBg || seed.cardBg,
    // Keep medium identity from the seed so party lead / Read do not swap.
    kind: seedKind || catalog.kind,
    audioFormat: seed.audioFormat ?? catalog.audioFormat,
    writingFormat: seed.writingFormat ?? catalog.writingFormat,
  };
}

/**
 * Stamp sale window / deal flags on a soft-fill seed so header status matches
 * the list on frame 1. Real times win; status alone mirrors store-drop stamps.
 */
export function applyCollectionSaleStatusSeed(
  base: CollectionView,
  input: {
    startTimeMs?: number | null;
    endTimeMs?: number | null;
    status?: CollectionStatus | null;
    soldOut?: boolean;
    paused?: boolean;
    cancelled?: boolean;
  }
): CollectionView {
  const now = Date.now();
  const status = input.status ?? null;
  const startFromList =
    input.startTimeMs != null && Number.isFinite(input.startTimeMs)
      ? input.startTimeMs
      : null;
  const endFromList =
    input.endTimeMs != null && Number.isFinite(input.endTimeMs)
      ? input.endTimeMs
      : null;
  const soldOut = Boolean(input.soldOut) || status === 'sold_out';
  const paused = Boolean(input.paused) || status === 'paused';
  const cancelled = Boolean(input.cancelled) || status === 'cancelled';
  let startTimeMs = startFromList;
  let endTimeMs = endFromList;
  if (startTimeMs == null && endTimeMs == null && status) {
    if (status === 'upcoming') startTimeMs = now + 60_000;
    else if (status === 'ended') endTimeMs = now - 60_000;
    else if (status === 'live') startTimeMs = now - 1;
  }
  return {
    ...base,
    soldOut,
    paused,
    cancelled,
    startTimeMs,
    endTimeMs,
  };
}

/**
 * List / cover-peek seed — title + cover on frame 1; kind and commerce
 * soft-fill from the indexer after open. Prefer a full `CollectionView`
 * when the list already has one. Pass sale window / status when the row
 * already knows them so the header does not flash a wrong label.
 */
export function seedCollectionViewFromPeek(input: {
  collectionId: string;
  title?: string | null;
  coverUrl?: string | null;
  appId?: string | null;
  creatorId?: string | null;
  kind?: string | null;
  audioFormat?: CollectionView['audioFormat'];
  /** List blurb when the row already has it — about teaser paints frame 1. */
  description?: string | null;
  startTimeMs?: number | null;
  endTimeMs?: number | null;
  status?: CollectionStatus | null;
  soldOut?: boolean;
  paused?: boolean;
  cancelled?: boolean;
}): CollectionView | null {
  const collectionId = input.collectionId.trim();
  if (!collectionId) return null;
  // Never paint the collection id as the title — that flashes then jumps when
  // catalog soft-fill lands. Empty title soft-fills; callers pass a real name.
  const title = input.title?.trim() || '';
  const base = collectionViewPlaceholder({
    collectionId,
    title,
    mediaUrl: input.coverUrl?.trim() || null,
    appId: input.appId,
    creatorId: input.creatorId ?? undefined,
    kind: input.kind ?? null,
    audioFormat: input.audioFormat ?? null,
    description: input.description,
  });
  if (
    input.startTimeMs == null &&
    input.endTimeMs == null &&
    input.status == null &&
    !input.soldOut &&
    !input.paused &&
    !input.cancelled
  ) {
    return base;
  }
  return applyCollectionSaleStatusSeed(base, input);
}

type StoreDropSeed = {
  collectionId: string;
  title: string;
  mediaUrl?: string | null;
  priceNear?: string | null;
  usdE6?: string | null;
  remaining: number;
  totalSupply: number;
  status: 'upcoming' | 'live' | 'sold_out' | 'ended' | 'paused' | 'cancelled';
  mediumKind?: string | null;
  audioFormat?: CollectionView['audioFormat'];
  writingFormat?: CollectionView['writingFormat'];
  createdAtMs?: number | null;
};

/**
 * Feed scarce CTA → thin place seed (jacket + deal). Remembered full views
 * are applied at open via resolveDropOpenSeed — never read during render.
 */
export function seedCollectionViewFromPostScarceEmbed(
  embed: {
    collectionId?: string | null;
    mediaUrl?: string | null;
    mediumKind?: string | null;
    creatorId?: string | null;
    appId?: string | null;
    priceNear?: string | null;
    usdE6?: string | null;
    copies?: number | null;
    remaining?: number | null;
    status?: string | null;
    latest?: { collectionId?: string | null; appId?: string | null } | null;
  },
  opts?: { title?: string | null }
): CollectionView | null {
  const collectionId =
    embed.collectionId?.trim() || embed.latest?.collectionId?.trim() || '';
  if (!collectionId) return null;
  const totalSupply =
    embed.copies != null && embed.copies > 0 ? embed.copies : 0;
  const remaining =
    embed.remaining != null && embed.remaining >= 0
      ? embed.remaining
      : totalSupply;
  const soldOut =
    embed.status === 'sold' ||
    embed.status === 'minted' ||
    (totalSupply > 0 && remaining === 0);
  return seedCollectionViewFromStoreDrop(
    {
      collectionId,
      title: opts?.title?.trim() || '',
      mediaUrl: embed.mediaUrl,
      priceNear: embed.priceNear,
      usdE6: embed.usdE6,
      remaining,
      totalSupply,
      status: soldOut ? 'sold_out' : 'live',
      mediumKind: embed.mediumKind,
    },
    embed.creatorId
  );
}

/**
 * Creator shop / portfolio store row → place seed.
 * Paints jacket + deal status/supply/price on frame 1 so soft-fill does not
 * pop those fields after open. `createdAtMs` stays 0 so catalog still soft-fills.
 */
export function seedCollectionViewFromStoreDrop(
  drop: StoreDropSeed,
  creatorId?: string | null
): CollectionView | null {
  const base = seedCollectionViewFromPeek({
    collectionId: drop.collectionId,
    title: drop.title,
    coverUrl: drop.mediaUrl,
    creatorId: creatorId ?? null,
    kind: drop.mediumKind ?? null,
    audioFormat: drop.audioFormat ?? null,
  });
  if (!base) return null;

  const totalSupply = drop.totalSupply > 0 ? drop.totalSupply : 0;
  const remaining = Math.max(0, drop.remaining);
  const minted = totalSupply > 0 ? Math.max(0, totalSupply - remaining) : 0;
  const priceNear = drop.priceNear?.trim() || null;
  const priced = Boolean(priceNear && priceNear !== '0');

  return {
    ...applyCollectionSaleStatusSeed(base, {
      status: drop.status,
      soldOut:
        drop.status === 'sold_out' || (totalSupply > 0 && remaining === 0),
      paused: drop.status === 'paused',
      cancelled: drop.status === 'cancelled',
    }),
    priceNear,
    priceYocto: priced ? '1' : '0',
    ...(drop.usdE6?.trim() ? { usdE6: drop.usdE6.trim() } : {}),
    totalSupply,
    remaining,
    minted,
    writingFormat: drop.writingFormat ?? null,
    // Keep soft-fill on for event/about; list already owned the deal line.
    createdAtMs: 0,
  };
}
