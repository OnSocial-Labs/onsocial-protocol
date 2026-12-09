'use client';

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from 'react';
import dynamic from 'next/dynamic';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useWriteDockPinned } from '@/contexts/compose-launcher-context';
import type { PostRow } from '@onsocial/sdk';
import {
  ChevronLeftIcon,
  OsIconAction,
  GLASS_SHEET_MEDIA_FACE_LIFT,
  OsPageSheet,
  resolveGlassSheetZIndex,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsRouteSettle } from '@/components/app/os-route-settle';
import {
  DockScrollHoldProvider,
  useClaimDropSheetDockBack,
} from '@/contexts/dock-chrome-context';
import { isWritingShelfHref } from '@/components/portfolio/account-place-link';
import { setOpenFeedReadKey } from '@/features/home/feed-read-bridge';
import {
  readPlaceHref,
  type FeedReadFace,
} from '@/features/home/feed-read-face';
import { DiscoverArticlesList } from '@/features/discover/discover-articles-list';
import { FeedReadLayerScreen } from '@/features/home/feed-read-layer';
import { PlaceLayerDockClaim } from '@/features/home/place-layer-dock-claim';
import { topReadThreadOpen } from '@/features/home/reader-dock-back';
import { PostQuotesTrackHostProvider } from '@/features/home/post-quotes-track-host';
import { PostQuotesPageSkeleton } from '@/features/home/post-quotes-skeleton';
import { PostThreadPageSkeleton } from '@/features/home/post-skeleton';
import { ThreadCatchUpHeaderHost } from '@/features/home/thread-catch-up-panel';
import type { CollectionCreatorFace } from '@/features/scarces/collection-creator-face';
import { DropLayerPanelPending } from '@/features/scarces/drop-layer-panel-pending';
import { WritingReadSheet } from '@/features/scarces/scarce-writing-read-sheet';
import { editionTokenForCollection } from '@/features/scarces/collection-page-view';
import type { CollectionView } from '@/features/scarces/collections-data';
import { scarceEmbedsForOpenRoot } from '@/features/scarces/scarce-embed-ledger';
import { directRepliesToTree } from '@/lib/thread-first-page';
import { useViewerDockMood } from '@/hooks/use-viewer-dock-mood';
import { accountIdsEqual } from '@/lib/account-match';
import { portfolioSwipeOpensPage } from '@/lib/portfolio-feed-reveal';
import type { PersonalPostPageData } from '@/lib/load-personal-post-page';
import type { GuildPostPageData } from '@/lib/load-guild-post-page';
import type { PostQuotesPageData } from '@/lib/load-post-quotes-page';
import { seedQuotesFromSession } from '@/lib/quotes-session-cache';
import type { PostEngagement } from '@/hooks/use-post-engagement';
import {
  bumpMediaFaceCover,
  onDismissReplyDrawers,
  requestCloseMediaFaces,
  setMediaFacesHeld,
  setMediaFacesYielded,
} from '@/lib/media-face-session';
import {
  adoptAppLenisScroll,
  readAppScrollTop,
} from '@/lib/app-lenis-registry';
import { postKey } from '@/lib/post-display';
import {
  guildThreadCardContext,
  type ThreadSheetContext,
} from '@/lib/guild-thread-card-context';
import {
  canonicalizeDropLayerHref,
  COLLECTION_PASS_TOKEN_PARAM,
  collectionPath,
  parseInAppDropLayerHref,
} from '@/lib/app-routes';
import {
  appHrefPathAndQuery,
  isPlaceShellLeavePath,
  sameAppHref,
} from '@/lib/place-shell-leave';
import {
  canonicalizeGuildPostLayerHref,
  canonicalizePostLayerHref,
  parseGuildPostLayerHref,
  parseGuildPostQuotesHref,
  parseInAppPostLayerHref,
  parseInAppPostQuotesHref,
  personalPostPath,
  postQuotesPath,
  readPostQuotesTabFromHref,
  withPostQuotesTab,
  type PostQuotesTab,
} from '@/lib/post-routes';
import { guildPostPath } from '@/features/guilds/guilds-data';
import { POST_REACH_TITLE } from '@/lib/post-reach-title';
import {
  isOsMediaFaceOpen,
  nextPostLayerZIndex,
  postLayerOverlayZ,
  setOsDropSheetOpen,
  SHEET_Z,
} from '@/lib/sheet-z';
import { PostLayerOwnerZProvider } from '@/features/home/post-layer-owner-z';
import { seedPostAuthorProfilesFromFeed } from '@/hooks/use-post-author-profiles';
import {
  guildNameForThreadSeed,
  seedGuildDisplayNamesFromFeed,
} from '@/hooks/use-guild-display-names';
import { warmGuildChannelTitles } from '@/lib/guild-channel-titles';
import {
  ensurePostPanelChunk,
  threadContentPath,
  warmDropPanel,
  warmFeedOpenChunks,
  warmQuotesOpen,
  warmThreadOpen,
} from '@/lib/thread-first-page';
import {
  alignPlaceHistory,
  applyPlaceTrailHistory,
  restorePlaceStackHistory,
  scheduleBuriedPlaceClose,
  schedulePlaceHistoryGo,
  beginHistoryBack,
  clearPlaceLayer,
  getPlaceHistoryGuard,
  historyHasPlaceLayer,
  inFlightPopRepair,
  nativeHistoryReplaceState,
  pushPlaceLayer,
  pushPlaceLayerAt,
  readPlaceLayerDepth,
  readHistorySeatKind,
  reclaimTopPlaceEntry,
  repairClosingLayerHistory,
  replacePlaceLayer,
  replacePlaceLayerAt,
  setPlaceHistoryTop,
  setPlaceLayerDepth,
  shouldZeroPlaceDepthOnSheetClosed,
  stepOverReloadedPlaceEntry,
  withoutClosingLayer,
  withoutPlaceLayerHistoryState,
} from '@/lib/place-history';
import {
  absorbMediaFaceHistoryClaims,
  historyHasMediaFace,
  mediaFaceOwnsBack,
  noteMediaFaceHistoryPop,
} from '@/lib/media-face-history';
import { requestCloseTopOsMediaFace } from '@/lib/media-face-session';
import {
  appendTrailEntry,
  type ArticlesStackEntry,
  dropTapRevealsOpenDrop,
  replyOpenedOverMediaFace,
  isSameReaderTarget,
  revealTrailReader,
  replaceStackWith,
  replaceTrailKeepingReadHost,
  retabTopQuotes,
  walkBackOneStep,
} from './post-thread-stack';

/*
 * Seeded feed opens already paint the root — never put a full-page skeleton
 * in `dynamic` `loading` for post/quotes. Cold opens keep the OsRouteSettle
 * cover; chunk suspend uses null so a warm open does not flash empty thread
 * chrome. Soft Drop is different: the sheet starts empty until the panel
 * chunk lands — DropLayerPanelPending is the same cold jacket, module-pending
 * only (navigateDropPlace awaits warm first for the common tap path).
 */
const LivePersonalPostPanel = dynamic(
  () =>
    import('@/features/home/live-personal-post-panel').then(
      (mod) => mod.LivePersonalPostPanel
    ),
  { ssr: false }
);

const CollectionPagePanel = dynamic(
  () =>
    import('@/features/scarces/collection-page-panel').then(
      (mod) => mod.CollectionPagePanel
    ),
  {
    ssr: false,
    loading: () => <DropLayerPanelPending />,
  }
);

const LiveGuildPostPanel = dynamic(
  () =>
    import('@/features/guilds/live-guild-post-panel').then(
      (mod) => mod.LiveGuildPostPanel
    ),
  { ssr: false }
);

const PostQuotesPanel = dynamic(
  () =>
    import('@/features/home/post-quotes-panel').then(
      (mod) => mod.PostQuotesPanel
    ),
  { ssr: false }
);

/**
 * Parked place sheets stay painted under the next overlay. Hop-yielded
 * sheets leave paint so the App Router page can show through.
 */
function ensurePostThreadParkedStyle(): void {
  if (typeof document === 'undefined') return;
  let style = document.getElementById('post-thread-sheet-parked-style');
  if (!(style instanceof HTMLStyleElement)) {
    style = document.createElement('style');
    style.id = 'post-thread-sheet-parked-style';
    document.head.appendChild(style);
  }
  const next =
    '.glass-sheet-root.post-thread-sheet-parked{pointer-events:none!important}' +
    '.glass-sheet-root.post-thread-sheet-yielded,.glass-sheet-root.post-thread-sheet-yielded *{visibility:hidden!important;pointer-events:none!important}';
  if (style.textContent !== next) style.textContent = next;
}

function placeSheetRootClass(parked: boolean, yielded: boolean): string | undefined {
  if (!parked && !yielded) return undefined;
  return [
    parked ? 'post-thread-sheet-parked' : null,
    yielded ? 'post-thread-sheet-yielded' : null,
  ]
    .filter(Boolean)
    .join(' ');
}

type PostThreadLayerTarget = {
  id: string;
  kind: 'post';
  accountId: string;
  postId: string;
  /** Set for a guild thread. Personal posts leave this empty. */
  groupId: string | null;
  /** Feed the post was opened from, so the card can skip context already on screen. */
  context: ThreadSheetContext | null;
  root: PostRow | null;
  /**
   * Counts the tapped card already shows — seeds the sheet so the action row
   * never flashes zeros while the thread's own engagement fetch is in flight.
   */
  rootEngagement?: PostEngagement | null;
  /**
   * Direct replies already painted under this OP in the feed block. Seeded
   * into the sheet so the chain does not soft-fill after appear.
   */
  seedReplies?: PostRow[] | null;
  zIndex: number;
  /** Glass lifts this sheet when a media face was already open. */
  openedAboveMediaFace: boolean;
};

function editionTokenFromDropHref(
  href: string,
  collectionId: string
): string | null {
  const q = href.indexOf('?');
  if (q < 0) return null;
  const hash = href.indexOf('#');
  const params = new URLSearchParams(
    href.slice(q + 1, hash < 0 ? undefined : hash)
  );
  const token = editionTokenForCollection(
    collectionId,
    params.get(COLLECTION_PASS_TOKEN_PARAM)
  );
  return token || null;
}

type ReadLayerTarget = {
  id: string;
  kind: 'read';
  collectionId: string;
  title: string;
  cover: string | null;
  accountId: string | null;
  creatorId: string | null;
  readables: CollectionView['readables'];
  bookPdf: CollectionView['bookPdf'];
  writingFormat: CollectionView['writingFormat'];
  textAlign: NonNullable<CollectionView['textAlign']> | null;
  publishedAt: number | null;
  sourcePostPath: string | null;
  zIndex: number;
  openedAboveMediaFace: boolean;
  /** Set for a feed Read so Back stays on the page that opened it. */
  historyHref: string | null;
  /** Set for a feed Read. A drop Read leaves this empty and paints WritingReadSheet. */
  feed: FeedReadFace | null;
};

type DropLayerTarget = {
  id: string;
  kind: 'drop';
  collectionId: string;
  /** Cover/title seed — paints the drop shell before the indexer returns. */
  initial: CollectionView | null;
  /** List/feed creator face when already known — no account shimmer. */
  initialCreator: CollectionCreatorFace | null;
  /** `?t=` from the opener so #1 is on the first frame. */
  initialEditionToken: string | null;
  zIndex: number;
  openedAboveMediaFace: boolean;
};

type QuotesLayerTarget = {
  id: string;
  kind: 'quotes';
  accountId: string;
  postId: string;
  /** Set for a guild thread. Personal posts leave this empty. */
  groupId: string | null;
  tab: PostQuotesTab;
  /** Thread/session seed — paints root + quotes before the network returns. */
  initial: PostQuotesPageData | null;
  zIndex: number;
  openedAboveMediaFace: boolean;
};

type PlaceLayerTarget =
  | PostThreadLayerTarget
  | DropLayerTarget
  | QuotesLayerTarget
  | ReadLayerTarget
  | ArticlesStackEntry;

type ReaderLayerTarget = PostThreadLayerTarget | QuotesLayerTarget;

type PostThreadLayerValue = {
  openPostThread: (input: {
    href: string;
    root?: PostRow | null;
    context?: ThreadSheetContext | null;
    rootEngagement?: PostEngagement | null;
    /** Feed-block replies already under the OP — first sheet paint includes them. */
    seedReplies?: PostRow[] | null;
    /**
     * This post sits above the one on screen (an ancestor). Show it again
     * like a feed open. Do not push another sheet on top of the reply.
     */
    returnToPost?: boolean;
  }) => boolean;
  openPostQuotes: (input: {
    href: string;
    root?: PostRow | null;
    rootEngagement?: PostEngagement | null;
  }) => boolean;
  openDrop: (input: {
    href: string;
    initial?: CollectionView | null;
    initialCreator?: CollectionCreatorFace | null;
  }) => boolean;
  /**
   * Read from a drop or vault folio. Slide-over stays. Omit `historyHref` on
   * the drop page (history is the collection). Vault / series pass the page
   * URL so Back closes the reader without leaving Collectibles.
   */
  openRead: (input: {
    view: CollectionView;
    cover?: string | null;
    accountId?: string | null;
    historyHref?: string | null;
  }) => boolean;
  /**
   * Read from a feed post. One history step on the current page. The stack
   * paints the feed reader. A later snapshot of the same post does not push.
   */
  openFeedRead: (face: FeedReadFace) => boolean;
  /** True while a feed Read for this post key is still on the stack (any depth). */
  feedReadOpen: (key: string) => boolean;
  /**
   * Close that feed Read when it is still open. Top → one Back. Buried → step
   * its history entry off and re-push the screens above so Back stays live.
   */
  closeFeedRead: (key: string) => void;
  /** More articles. One history step on the current Discover search. */
  openDiscoverArticles: (query: string) => boolean;
  /**
   * Close that list when the catalog query changes. Top → one Back. Buried
   * under an essay → step its history entry off and re-push the screens above.
   * A mount or remount with the same query does not close it.
   */
  closeDiscoverArticles: (catalogQuery: string) => void;
  closePostThread: () => void;
};

const PostThreadLayerContext = createContext<PostThreadLayerValue | null>(null);
const PlaceDepthContext = createContext(0);

const NOOP_LAYER: PostThreadLayerValue = {
  openPostThread: () => false,
  openPostQuotes: () => false,
  openDrop: () => false,
  openRead: () => false,
  openFeedRead: () => false,
  feedReadOpen: () => false,
  closeFeedRead: () => {},
  openDiscoverArticles: () => false,
  closeDiscoverArticles: () => {},
  closePostThread: () => {},
};

/** Mounted place screens, including one that is still closing. */
export function usePlaceDepth(): number {
  return useContext(PlaceDepthContext);
}

function sameFeedRead(entry: PlaceLayerTarget, face: FeedReadFace): boolean {
  return (
    entry.kind === 'read' &&
    entry.feed != null &&
    accountIdsEqual(entry.feed.post.accountId, face.post.accountId) &&
    entry.feed.post.postId === face.post.postId
  );
}

function collectionIdsEqual(left: string, right: string): boolean {
  try {
    return decodeURIComponent(left).trim() === decodeURIComponent(right).trim();
  } catch {
    return left.trim() === right.trim();
  }
}

/** Portfolio face only — `/@id`, not a post, shelf, or standing URL. */
export function isPortfolioFaceHref(href: string | null | undefined): boolean {
  return portfolioSwipeOpensPage(href);
}

function isOverlayPlacePathname(pathname: string): boolean {
  return (
    parseInAppPostLayerHref(pathname) != null ||
    parseInAppDropLayerHref(pathname) != null
  );
}

function topOpenMediaFaceZ(): number | null {
  if (typeof document === 'undefined') return null;
  let top: number | null = null;
  document
    .querySelectorAll<HTMLElement>(
      '[data-os-slide-over="true"]:not(.is-closing)'
    )
    .forEach((node) => {
      const z = Number(getComputedStyle(node).zIndex);
      if (!Number.isFinite(z)) return;
      top = top == null ? z : Math.max(top, z);
    });
  return top;
}

function nextStackedLayerZ(stack: PlaceLayerTarget[]): number {
  const top = stack[stack.length - 1];
  return nextPostLayerZIndex(top?.zIndex ?? null, isOsMediaFaceOpen());
}

function commitFirstPlaceLayer(canonical: string): void {
  if (typeof window === 'undefined') return;
  const currentUrl = `${window.location.pathname}${window.location.search}`;
  if (currentUrl === canonical) {
    if (historyHasPlaceLayer()) {
      setPlaceHistoryTop(canonical, readPlaceLayerDepth());
    }
    return;
  }
  pushPlaceLayer(canonical);
}

function trailParkedParent<T extends { id: string }>(
  stack: readonly T[]
): T | null {
  if (stack.length < 2) return null;
  return stack[stack.length - 2] ?? null;
}

function commitTrailPlaceLayer(
  prev: readonly { id: string }[],
  next: readonly PlaceLayerTarget[],
  canonical: string
): void {
  if (typeof window === 'undefined') return;
  const parked = trailParkedParent(next);
  const prevParked = trailParkedParent(prev);
  applyPlaceTrailHistory({
    prevLength: prev.length,
    nextLength: next.length,
    parentChanged: parked != null && parked.id !== prevParked?.id,
    parentHref: parked ? placeLayerHref(parked) : canonical,
    topHref: canonical,
  });
}

/**
 * Native URL during a pending shell land (router.replace can lag pathname).
 * Underlay stamp uses App Router pathname so soft nav and the feed agree.
 */
function underlayPathnameLive(pathname: string): string {
  if (typeof window === 'undefined') return pathname;
  return window.location.pathname;
}

function captureUnderlayPathname(pathname: string): string {
  return pathname;
}

/** Prefer the live URL when clearing back onto the same underlay path. */
function underlayClearHref(underlay: string): string {
  if (typeof window === 'undefined') return underlay;
  const underlayPathOnly = underlay.split(/[?#]/)[0] ?? underlay;
  if (window.location.pathname !== underlayPathOnly) return underlay;
  return `${window.location.pathname}${window.location.search}`;
}

function placeLayerHref(layer: PlaceLayerTarget): string {
  if (layer.kind === 'articles') return layer.historyHref;
  if (layer.kind === 'read') {
    return readPlaceHref({
      historyHref: layer.historyHref,
      collectionId: layer.collectionId,
    });
  }
  if (layer.kind === 'drop') {
    return collectionPath(layer.collectionId);
  }
  if (layer.kind === 'quotes') {
    return withPostQuotesTab(
      postQuotesPath({
        accountId: layer.accountId,
        postId: layer.postId,
        groupId: layer.groupId,
      }),
      layer.tab
    );
  }
  if (layer.groupId) {
    return guildPostPath(layer.groupId, layer.accountId, layer.postId);
  }
  return personalPostPath(layer.accountId, layer.postId);
}

function seedGuildThread(
  root: PostRow,
  rootEngagement?: PostEngagement | null,
  seedReplies?: PostRow[] | null
): GuildPostPageData {
  const replies = seedReplies?.length ? seedReplies : [];
  return {
    root,
    replies,
    quotes: [],
    replyTree: directRepliesToTree(replies),
    hasMoreReplies: false,
    guildName: guildNameForThreadSeed(root),
    memberDriven: false,
    accessGated: false,
    engagement: rootEngagement ? { [postKey(root)]: rootEngagement } : {},
    scarceEmbeds: scarceEmbedsForOpenRoot(root),
  };
}

function seedEmbeddedThread(
  root: PostRow,
  rootEngagement?: PostEngagement | null,
  seedReplies?: PostRow[] | null
): PersonalPostPageData {
  const replies = seedReplies?.length ? seedReplies : [];
  return {
    root,
    replies,
    quotes: [],
    replyTree: directRepliesToTree(replies),
    hasMoreReplies: false,
    engagement: rootEngagement ? { [postKey(root)]: rootEngagement } : {},
    scarceEmbeds: scarceEmbedsForOpenRoot(root),
  };
}

function captureUnderlayScroll(): { el: HTMLElement; top: number } | null {
  const bodies = document.querySelectorAll<HTMLElement>('.os-app-screen-body');
  for (const body of bodies) {
    if (body.closest('.post-thread-sheet-panel, .drop-sheet-panel')) {
      continue;
    }
    return { el: body, top: readAppScrollTop(body) };
  }
  return null;
}

/** Put the underlay back where capture left it — native + Lenis together. */
function restoreUnderlayScroll(saved: { el: HTMLElement; top: number }): void {
  if (!saved.el.isConnected) return;
  saved.el.scrollTop = saved.top;
  adoptAppLenisScroll(saved.el);
}

/** Cmd/ctrl/shift/alt or non-primary button — let the browser own the click. */
export function isUnmodifiedPrimaryClick(
  event: Pick<
    ReactMouseEvent,
    'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'button'
  >
): boolean {
  return (
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.button === 0
  );
}

export function usePostThreadLayer(): PostThreadLayerValue {
  return useContext(PostThreadLayerContext) ?? NOOP_LAYER;
}

function PostThreadSheet({
  layer,
  open,
  parked,
  yielded = false,
  onClose,
  onClosed,
  onOpenProfile,
  zIndex,
  moodId,
  moodStyle,
}: {
  layer: ReaderLayerTarget;
  open: boolean;
  /** Covered by the next place or a profile hop. Stay mounted and quiet. */
  parked: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  onClose: () => void;
  onClosed: () => void;
  onOpenProfile: (href: string) => void;
  zIndex: number;
  moodId?: string;
  moodStyle?: CSSProperties;
}) {
  const titleId = useId();
  const bodyRef = useRef<HTMLDivElement>(null);
  const quotes = layer.kind === 'quotes';
  const [quotesTrackHost, setQuotesTrackHost] = useState<HTMLDivElement | null>(
    null
  );
  // Settle waits on paint (`onThreadPainted`); key so a new layer never
  // inherits the previous ready frame. A root already on the feed starts
  // painted — the sheet appear is the motion, and replies skeleton below.
  const layerKey = `${layer.kind}:${layer.groupId ?? ''}:${layer.accountId}:${layer.postId}${
    layer.kind === 'quotes' ? `:${layer.tab}` : ''
  }`;
  const seededRoot =
    (layer.kind === 'post' && layer.root != null) ||
    (layer.kind === 'quotes' && layer.initial?.root != null);
  const [paintedForKey, setPaintedForKey] = useState<string | null>(() =>
    seededRoot ? layerKey : null
  );
  const threadPainted = paintedForKey === layerKey;
  const title = quotes ? POST_REACH_TITLE : 'Post';
  const personalSheet = layer.kind === 'post' && !layer.groupId;
  /** Personal and guild post sheets share the Catch me up header slot. */
  const catchUpSheet = layer.kind === 'post';
  const [catchUpHost, setCatchUpHost] = useState<HTMLDivElement | null>(null);
  const guildCard =
    layer.kind === 'post' && layer.groupId
      ? guildThreadCardContext({
          groupId: layer.groupId,
          postChannel: layer.root?.channel,
          openedFrom: layer.context,
        })
      : null;
  const initial = useMemo(
    () =>
      layer.kind === 'post' && layer.root
        ? seedEmbeddedThread(
            layer.root,
            layer.rootEngagement,
            layer.seedReplies
          )
        : null,
    [layer]
  );
  const noteThreadPainted = useCallback(() => {
    setPaintedForKey(layerKey);
  }, [layerKey]);

  useLayoutEffect(() => {
    if (!parked) return;
    ensurePostThreadParkedStyle();
    // Class + inject hide the root. Here: inert, hush media, scroll isolation.
    let hushed = false;
    let sheetRoot: HTMLElement | null = null;
    const hush = (node: HTMLMediaElement) => {
      if (node.paused || node.ended) return;
      node.pause();
    };
    const quiet = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLMediaElement)) return;
      hush(target);
      window.setTimeout(() => hush(target), 0);
    };
    const allowScroll = (event: Event) => {
      const target = event.target;
      if (!(sheetRoot instanceof HTMLElement) || !(target instanceof Node)) {
        return;
      }
      if (!sheetRoot.contains(target)) return;
      event.stopPropagation();
    };
    const apply = () => {
      const root = bodyRef.current?.closest('.glass-sheet-root');
      if (!(root instanceof HTMLElement)) return;
      sheetRoot = root;
      root.setAttribute('aria-hidden', 'true');
      root.inert = true;
      if (hushed) return;
      hushed = true;
      root.querySelectorAll('video, audio').forEach((node) => {
        if (!(node instanceof HTMLMediaElement)) return;
        hush(node);
        window.setTimeout(() => hush(node), 0);
      });
      root.addEventListener('play', quiet, true);
    };
    apply();
    // Portal remount only — not every feed mutation.
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true });
    window.addEventListener('wheel', allowScroll, true);
    window.addEventListener('touchmove', allowScroll, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('wheel', allowScroll, true);
      window.removeEventListener('touchmove', allowScroll, true);
      const root = sheetRoot;
      if (root instanceof HTMLElement) {
        root.removeEventListener('play', quiet, true);
        root.removeAttribute('aria-hidden');
        root.inert = false;
      }
    };
  }, [parked]);

  // Same as main: a new layer opens at scroll 0 (land re-pins posts after).
  useLayoutEffect(() => {
    const screen = bodyRef.current?.querySelector('.os-app-screen-body');
    if (!(screen instanceof HTMLElement)) return;
    screen.scrollTop = 0;
    adoptAppLenisScroll(screen);
  }, [layer.accountId, layer.kind, layer.postId]);

  // Quotes scroll in nested page roots (body is overflow:hidden). Reset once
  // the list paints — Lenis can otherwise keep a stale mid-list target.
  useLayoutEffect(() => {
    if (layer.kind !== 'quotes' || !threadPainted) return;
    const fill = bodyRef.current;
    if (!fill) return;
    for (const node of fill.querySelectorAll('.post-quotes-page-scroll')) {
      if (!(node instanceof HTMLElement)) continue;
      node.scrollTop = 0;
      adoptAppLenisScroll(node);
    }
  }, [layer.accountId, layer.kind, layer.postId, threadPainted]);

  const openProfileFromPost = (event: ReactMouseEvent) => {
    if (!isUnmodifiedPrimaryClick(event)) return;
    const node = event.target;
    if (!(node instanceof Element)) return;
    const anchor = node.closest('a');
    if (!(anchor instanceof HTMLAnchorElement)) return;
    if (anchor.target === '_blank') return;
    const href = anchor.getAttribute('href');
    if (!href || href.startsWith('#') || /^https?:/i.test(href)) return;
    const path = href.split(/[?#]/)[0] ?? href;
    if (!path.startsWith('/')) return;
    // Faces park under the next screen. Market / Hub / catalog shells dismiss
    // the post so the underlay destination is not hidden behind the sheet.
    if (!isPortfolioFaceHref(href) && !isPlaceShellLeavePath(path)) return;
    event.preventDefault();
    event.stopPropagation();
    onOpenProfile(href);
  };

  const renderedZ = resolveGlassSheetZIndex(zIndex, layer.openedAboveMediaFace);

  return (
    <PostLayerOwnerZProvider value={renderedZ}>
      <OsPageSheet
        open={open}
        onClose={onClose}
        onClosed={onClosed}
        surface="page"
        presentation="appear"
        zIndex={zIndex}
        ariaLabelledBy={titleId}
        backdropLabel="Back"
        keepDock
        moodId={moodId}
        moodStyle={moodStyle}
        panelClassName="post-thread-sheet-panel os-page-chrome-appear"
        bodyClassName="post-thread-sheet-body"
        rootClassName={placeSheetRootClass(parked, yielded)}
        lockScroll={!parked}
        header={null}
      >
        <DockScrollHoldProvider held={parked}>
          <div
            ref={bodyRef}
            className="post-thread-sheet-fill"
            onClickCapture={openProfileFromPost}
          >
            <OsAppScreen
              title={title}
              glassChrome
              compactChrome
              embedded
              nestedScrollChrome={quotes}
              className={
                quotes
                  ? 'post-quotes-screen-chrome'
                  : personalSheet
                    ? 'thread-screen'
                    : undefined
              }
              toolbar={
                quotes ? (
                  <div
                    className="post-quotes-track-slot"
                    ref={setQuotesTrackHost}
                  />
                ) : undefined
              }
              heading={
                <span id={titleId} className="os-app-screen-title">
                  {title}
                </span>
              }
              leading={
                <OsIconAction ariaLabel="Back" onClick={onClose}>
                  <ChevronLeftIcon
                    className="glass-sheet-close-icon"
                    aria-hidden
                  />
                </OsIconAction>
              }
              actions={
                catchUpSheet ? (
                  <div
                    ref={setCatchUpHost}
                    className="thread-catch-up-header-slot"
                  />
                ) : undefined
              }
            >
              <ThreadCatchUpHeaderHost
                host={catchUpSheet ? catchUpHost : null}
              >
                <OsRouteSettle
                  ready={threadPainted}
                  skeleton={
                    quotes ? (
                      <PostQuotesPageSkeleton />
                    ) : (
                      <PostThreadPageSkeleton />
                    )
                  }
                >
                  <PostQuotesTrackHostProvider
                    value={quotes ? quotesTrackHost : null}
                  >
                    <Suspense fallback={null}>
                      {layer.kind === 'quotes' ? (
                        <PostQuotesPanel
                          key={`${layer.groupId ?? ''}:${layer.accountId}:${layer.postId}:${layer.tab}`}
                          author={layer.accountId}
                          postId={layer.postId}
                          initial={layer.initial}
                          embedded
                          initialTab={layer.tab}
                          onThreadPainted={noteThreadPainted}
                        />
                      ) : layer.groupId ? (
                        <LiveGuildPostPanel
                          key={`${layer.groupId}:${layer.accountId}:${layer.postId}`}
                          groupId={layer.groupId}
                          author={layer.accountId}
                          postId={layer.postId}
                          initial={
                            layer.root
                              ? seedGuildThread(
                                  layer.root,
                                  layer.rootEngagement,
                                  layer.seedReplies
                                )
                              : null
                          }
                          embedded
                          replyDockEnabled={open && !parked}
                          parked={parked}
                          showGuildLine={guildCard?.showGuildLine ?? true}
                          showChannel={guildCard?.showChannel ?? true}
                          sheetContext={layer.context}
                          onThreadPainted={noteThreadPainted}
                        />
                      ) : (
                        <LivePersonalPostPanel
                          key={`${layer.accountId}:${layer.postId}`}
                          author={layer.accountId}
                          postId={layer.postId}
                          initial={initial}
                          embedded
                          replyDockEnabled={open && !parked}
                          parked={parked}
                          onThreadPainted={noteThreadPainted}
                        />
                      )}
                    </Suspense>
                  </PostQuotesTrackHostProvider>
                </OsRouteSettle>
              </ThreadCatchUpHeaderHost>
            </OsAppScreen>
          </div>
        </DockScrollHoldProvider>
      </OsPageSheet>
    </PostLayerOwnerZProvider>
  );
}

function DropLayerSheet({
  layer,
  open,
  parked,
  yielded = false,
  onClose,
  onClosed,
  onLeave,
  zIndex,
  moodId,
  moodStyle,
}: {
  layer: DropLayerTarget;
  open: boolean;
  /** Covered by the next place or a profile hop. Keep the drop mounted. */
  parked: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  onClose: () => void;
  onClosed: () => void;
  onLeave: (href: string) => void;
  zIndex: number;
  moodId?: string;
  moodStyle?: CSSProperties;
}) {
  const titleId = useId();
  const renderedZ = resolveGlassSheetZIndex(zIndex, layer.openedAboveMediaFace);
  const leaveFromDrop = (event: ReactMouseEvent) => {
    leavePlaceLayer(event, onLeave);
  };
  return (
    <PostLayerOwnerZProvider value={renderedZ}>
      <OsPageSheet
        open={open}
        onClose={onClose}
        onClosed={onClosed}
        surface="page"
        presentation="appear"
        zIndex={zIndex}
        ariaLabelledBy={titleId}
        backdropLabel="Back"
        keepDock
        lockScroll={!parked}
        moodId={moodId}
        moodStyle={moodStyle}
        panelClassName="drop-sheet-panel"
        bodyClassName="drop-sheet-body"
        rootClassName={placeSheetRootClass(parked, yielded)}
        header={null}
      >
        <DockScrollHoldProvider held={parked}>
          <div
            className="drop-sheet-fill"
            data-drop-layer-sheet=""
            onClickCapture={leaveFromDrop}
          >
            <span id={titleId} className="sr-only">
              Drop
            </span>
            <CollectionPagePanel
              key={layer.collectionId}
              collectionId={layer.collectionId}
              initial={layer.initial}
              initialCreator={layer.initialCreator}
              initialEditionToken={layer.initialEditionToken}
              embedded
              suspendDock={parked || !open}
              onClose={onClose}
            />
          </div>
        </DockScrollHoldProvider>
      </OsPageSheet>
    </PostLayerOwnerZProvider>
  );
}

function ReadLayerScreen({
  layer,
  open,
  parked,
  yielded = false,
  layerId,
  onReadThread,
  onClose,
  onClosed,
  onLeave,
}: {
  layer: ReadLayerTarget;
  open: boolean;
  /** Covered by a drop above, or a profile hop. Keep it mounted. */
  parked: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  layerId: string;
  onReadThread: (id: string, open: boolean) => void;
  onClose: () => void;
  onClosed: () => void;
  onLeave: (href: string) => void;
}) {
  const renderedZ = resolveGlassSheetZIndex(
    layer.zIndex,
    layer.openedAboveMediaFace
  );
  const leaveFromRead = (event: ReactMouseEvent) => {
    leavePlaceLayer(event, onLeave);
  };
  return (
    <PostLayerOwnerZProvider value={renderedZ}>
      <WritingReadSheet
        open={open}
        parked={parked}
        yielded={yielded}
        layerId={layerId}
        onReadThread={onReadThread}
        onClickCapture={leaveFromRead}
        onClose={onClose}
        onClosed={onClosed}
        title={layer.title}
        cover={layer.cover}
        collectionId={layer.collectionId}
        accountId={layer.accountId}
        creatorId={layer.creatorId}
        readables={layer.readables}
        bookPdf={layer.bookPdf}
        writingFormat={layer.writingFormat}
        textAlign={layer.textAlign}
        publishedAt={layer.publishedAt}
        sourcePostPath={layer.sourcePostPath}
      />
    </PostLayerOwnerZProvider>
  );
}

/**
 * In-app link inside a drop or a Read opened from one.
 * Another drop stays a drop open. A profile parks the stack and navigates.
 */
function leavePlaceLayer(
  event: ReactMouseEvent,
  onLeave: (href: string) => void
): void {
  if (!isUnmodifiedPrimaryClick(event)) return;
  const node = event.target;
  if (!(node instanceof Element)) return;
  const anchor = node.closest('a');
  if (!(anchor instanceof HTMLAnchorElement)) return;
  if (anchor.target === '_blank') return;
  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#') || /^https?:/i.test(href)) return;
  const path = href.split(/[?#]/)[0] ?? href;
  if (!path.startsWith('/')) return;
  if (parseInAppDropLayerHref(path)) return;
  event.preventDefault();
  event.stopPropagation();
  onLeave(href);
}

/** Drop the cover if App Router never echoes the shell land URL. */
const SHELL_LAND_COVER_MS = 800;

/** Suspense boundary — shell leave reads `useSearchParams`. */
export function PostThreadLayerProvider({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={null}>
      <PostThreadLayerProviderInner>{children}</PostThreadLayerProviderInner>
    </Suspense>
  );
}

function PostThreadLayerProviderInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const viewerMood = useViewerDockMood();
  const [stack, setStack] = useState<PlaceLayerTarget[]>([]);
  const [closingId, setClosingId] = useState<string | null>(null);
  const [underlayPath, setUnderlayPath] = useState<string | null>(null);
  /** Portfolio face opened from the post. The post stays mounted underneath. */
  const [profileHop, setProfileHop] = useState<string | null>(null);
  const profileHopRef = useRef<string | null>(null);
  const [sawProfileHop, setSawProfileHop] = useState(false);
  /** Set while a profile hop is live; consumed once to restore place history. */
  const pendingHopRestoreRef = useRef(false);
  /** Shell leave — keep the sheet up until this path+query is live. */
  const pendingShellLandRef = useRef<string | null>(null);
  const shellLandTimerRef = useRef<number | null>(null);
  const underlayPathRef = useRef<string | null>(null);
  const underlayScrollRef = useRef<{ el: HTMLElement; top: number } | null>(
    null
  );
  const seqRef = useRef(0);
  const stackRef = useRef(stack);
  const closingIdRef = useRef<string | null>(closingId);
  /** `history.back()` from a close whose popstate has not landed yet. */
  const closePopPendingRef = useRef(false);
  /**
   * Catalog query already rewrote the place entry. After that entry is
   * stepped off, put the same URL back on the entry we landed on.
   */
  const discoverQueryRepairRef = useRef<string | null>(null);
  /** Canonical of the layer that replaced a close, query included. */
  const overlayCanonicalRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    stackRef.current = stack;
    closingIdRef.current = closingId;
    underlayPathRef.current = underlayPath;
    profileHopRef.current = profileHop;
  }, [closingId, profileHop, stack, underlayPath]);

  // Next left the page we opened over — drop the overlay without an effect.
  // A profile opened from this post is the next screen, not a reason to drop it.
  const onProfileHop =
    profileHop != null &&
    (pathname === profileHop || pathname.startsWith(`${profileHop}?`));
  if (onProfileHop && !sawProfileHop) {
    setSawProfileHop(true);
  }
  if (
    profileHop &&
    sawProfileHop &&
    underlayPath != null &&
    pathname === underlayPath
  ) {
    setSawProfileHop(false);
    setProfileHop(null);
  }
  if (
    stack.length > 0 &&
    underlayPath != null &&
    closingIdRef.current == null &&
    pendingShellLandRef.current == null &&
    pathname !== underlayPath &&
    !isOverlayPlacePathname(pathname) &&
    !onProfileHop
  ) {
    if (sawProfileHop) setSawProfileHop(false);
    setProfileHop(null);
    setStack([]);
    setClosingId(null);
    setUnderlayPath(null);
    if (typeof window !== 'undefined') {
      setPlaceHistoryTop(null, 0);
    }
  }

  const mediaFaceCovered =
    stack.some((entry) => entry.id !== closingId) && isOsMediaFaceOpen();

  // Eager prefetch — first tap should hit a cached chunk; open still awaits.
  useEffect(() => {
    warmFeedOpenChunks();
  }, []);

  useLayoutEffect(() => {
    setMediaFacesHeld(mediaFaceCovered);
    return () => {
      if (mediaFaceCovered) setMediaFacesHeld(false);
    };
  }, [mediaFaceCovered]);

  // A later reply can cover a film that was already held. Re-check heights.
  useLayoutEffect(() => {
    if (!mediaFaceCovered) return;
    bumpMediaFaceCover();
  }, [mediaFaceCovered, stack]);

  // Leaving the post ends the aside. The film is no longer waiting.
  useEffect(() => {
    if (stack.length > 0) return;
    setMediaFacesYielded(false);
  }, [stack.length]);

  // A cover tap chose the film. The reply trail closes. Back does not.
  useEffect(() => {
    return onDismissReplyDrawers(() => {
      const underlay = underlayPathRef.current ?? '/home';
      const saved = underlayScrollRef.current;
      setMediaFacesHeld(false);
      setProfileHop(null);
      setSawProfileHop(false);
      pendingHopRestoreRef.current = false;
      if (stackRef.current.length === 0) return;
      closingIdRef.current = null;
      setClosingId(null);
      stackRef.current = [];
      setStack([]);
      underlayPathRef.current = null;
      setUnderlayPath(null);
      underlayScrollRef.current = null;
      if (saved) restoreUnderlayScroll(saved);
      if (typeof window === 'undefined') return;
      const guard = getPlaceHistoryGuard();
      const depth = guard.depth;
      if (depth > 1) {
        schedulePlaceHistoryGo(-depth, () => {
          setPlaceHistoryTop(null, 0);
        });
        return;
      }
      if (historyHasPlaceLayer()) {
        clearPlaceLayer(underlayClearHref(underlay));
      } else {
        setPlaceHistoryTop(null, 0);
      }
    });
  }, []);

  const beginCloseTop = useCallback(() => {
    const top = stackRef.current[stackRef.current.length - 1];
    if (!top || closingIdRef.current) return false;
    if (top.kind === 'read' && top.feed) setOpenFeedReadKey(null);
    closingIdRef.current = top.id;
    setClosingId(top.id);
    return true;
  }, []);

  /*
   * Reply / Mint dock for the live sheet. A normal post stays under the
   * constant dock band (51). Soft drop always publishes above its rendered
   * sheet — nested reply opens and face-lifted paints (~170) used to leave
   * Mint under the panel when dock stayed null / CSS fallback was late.
   * Re-sample the live face for drops — the open-time flag can miss a face
   * that is still mounted under the sheet.
   */
  useLayoutEffect(() => {
    if (typeof document === 'undefined') return;
    const top = stack[stack.length - 1];
    const live = top != null && top.id !== closingId && !onProfileHop;
    const aboveFace =
      Boolean(
        top && 'openedAboveMediaFace' in top && top.openedAboveMediaFace
      ) ||
      (top?.kind === 'drop' && isOsMediaFaceOpen());
    const rendered =
      live && top ? resolveGlassSheetZIndex(top.zIndex, aboveFace) : null;
    let dock = postLayerOverlayZ(rendered).dock;
    if (live && top?.kind === 'drop' && rendered != null) {
      dock = Math.max(dock ?? SHEET_Z.launcher, rendered + 1);
    }
    if (dock != null) {
      document.body.style.setProperty('--os-thread-dock-z', String(dock));
    } else {
      document.body.style.removeProperty('--os-thread-dock-z');
    }
    return () => {
      document.body.style.removeProperty('--os-thread-dock-z');
    };
  }, [closingId, onProfileHop, stack]);

  const closePostThread = useCallback(() => {
    const current = stackRef.current;
    // The film comes back with this step, including the last sheet.
    setMediaFacesYielded(false);
    const guard = typeof window === 'undefined' ? null : getPlaceHistoryGuard();
    // One history entry per screen. Back pops it; popstate walks one layer.
    // A drop over a Read is that same step. A drop over a post closes the host.
    const walked = walkBackOneStep(current);
    if (walked) {
      if (guard && guard.depth > 1 && historyHasPlaceLayer()) {
        window.history.back();
        return true;
      }
      const prev = walked[walked.length - 1];
      stackRef.current = walked;
      setStack(walked);
      setOpenFeedReadKey(
        prev?.kind === 'read' && prev.feed ? postKey(prev.feed.post) : null
      );
      if (prev && guard) replacePlaceLayer(placeLayerHref(prev));
      return true;
    }
    if (!beginCloseTop()) return false;
    if (!guard) return true;
    const back = beginHistoryBack({
      depth: guard.depth,
      historyHasLayer: historyHasPlaceLayer(),
    });
    if (back.back) {
      closePopPendingRef.current = back.armPending;
      window.history.back();
      return true;
    }
    // Place keys already gone. Never replaceState a live media-face seat
    // onto the underlay — that orphans the face without a history entry.
    if (historyHasMediaFace()) {
      setPlaceHistoryTop(null, 0);
      return true;
    }
    /*
     * Soft-nav abandoned ownership on the place-pushed entry (Discover
     * ?q=harbor on the articles seat). Peel that place seat only — never
     * history.back() through a live media face, and never replaceState the
     * live query onto the unpopped ghost.
     */
    if (
      underlayPathRef.current != null &&
      !historyHasMediaFace() &&
      readHistorySeatKind() === 'place'
    ) {
      closePopPendingRef.current = true;
      window.history.back();
      return true;
    }
    setPlaceHistoryTop(null, 0);
    return true;
  }, [beginCloseTop]);

  const publishClosingHistory = useCallback(
    (canonical: string, depth: number) => {
      if (typeof window === 'undefined') return;
      overlayCanonicalRef.current = canonical;
      const nextDepth = Math.max(depth, 1);
      const action = repairClosingLayerHistory({
        canonical,
        currentUrl: `${window.location.pathname}${window.location.search}`,
        historyHasLayer: historyHasPlaceLayer(),
      });
      if (action.op === 'push') {
        pushPlaceLayerAt(action.href, nextDepth);
      } else if (action.op === 'replace') {
        replacePlaceLayerAt(action.href, nextDepth);
      } else {
        setPlaceLayerDepth(nextDepth);
      }
    },
    []
  );

  /**
   * A hop parks the place stack under the next page so Back can restore it.
   * Opening a new place from that page starts there — the parked stack is
   * only for Back, and must not stay hidden over the new sheet.
   */
  const releaseParkedHop = useCallback(() => {
    if (!profileHopRef.current) return;
    profileHopRef.current = null;
    setProfileHop(null);
    setSawProfileHop(false);
    pendingHopRestoreRef.current = false;
    closingIdRef.current = null;
    setClosingId(null);
    stackRef.current = [];
    setStack([]);
    underlayPathRef.current = null;
    setUnderlayPath(null);
    if (typeof window !== 'undefined') setPlaceHistoryTop(null, 0);
  }, []);

  const openPostThread = useCallback(
    ({
      href,
      root = null,
      context = null,
      rootEngagement = null,
      seedReplies = null,
      returnToPost = false,
    }: {
      href: string;
      root?: PostRow | null;
      context?: ThreadSheetContext | null;
      rootEngagement?: PostEngagement | null;
      seedReplies?: PostRow[] | null;
      returnToPost?: boolean;
    }) => {
      releaseParkedHop();
      const personal = parseInAppPostLayerHref(href);
      const guild = personal ? null : parseGuildPostLayerHref(href);
      const parsed = personal
        ? {
            accountId: personal.accountId,
            postId: personal.postId,
            groupId: null as string | null,
          }
        : guild
          ? {
              accountId: guild.accountId,
              postId: guild.postId,
              groupId: guild.groupId,
            }
          : null;
      if (!parsed) return false;
      if (root) {
        // Feed already painted this face — keep it for the sheet's first frame.
        const faces = seedReplies?.length ? [root, ...seedReplies] : [root];
        seedPostAuthorProfilesFromFeed(faces, { notify: true });
        seedGuildDisplayNamesFromFeed(faces, { notify: true });
      }
      warmThreadOpen(
        threadContentPath(parsed),
        parsed.groupId ? 'guild' : 'personal'
      );
      if (parsed.groupId) warmGuildChannelTitles(parsed.groupId);
      const canonical = personal
        ? canonicalizePostLayerHref(href)
        : canonicalizeGuildPostLayerHref(href);
      if (!canonical) return false;

      // Await the panel chunk so a cold hard-refresh tap never mounts a blank sheet.
      void ensurePostPanelChunk(parsed.groupId ? 'guild' : 'personal').then(
        () => {
          const personalPage = parseInAppPostLayerHref(pathname);
          const guildPage = personalPage
            ? null
            : parseGuildPostLayerHref(pathname);
          const currentPage = personalPage
            ? {
                accountId: personalPage.accountId,
                postId: personalPage.postId,
                groupId: null as string | null,
              }
            : guildPage;
          if (
            currentPage &&
            (currentPage.groupId ?? null) === parsed.groupId &&
            accountIdsEqual(currentPage.accountId, parsed.accountId) &&
            currentPage.postId === parsed.postId &&
            stackRef.current.length === 0
          ) {
            return true;
          }

          const revealed = revealTrailReader(stackRef.current, {
            kind: 'post',
            ...parsed,
          });
          if (revealed?.at === 'top') {
            if (topOpenMediaFaceZ() != null) {
              // Already this post. Step the film aside. Its pause starts the launcher.
              setMediaFacesYielded(true);
            } else {
              requestCloseMediaFaces();
            }
            return true;
          }
          if (revealed?.at === 'back') {
            closingIdRef.current = null;
            setClosingId(null);
            stackRef.current = revealed.stack;
            setStack(revealed.stack);
            // Absorb face claims before align — closing faces must not history.back
            // while place rewrites the same seat (would skip a screen).
            absorbMediaFaceHistoryClaims();
            requestCloseMediaFaces();
            if (typeof window === 'undefined') return true;
            alignPlaceHistory(revealed.stack.length, canonical);
            return true;
          }

          // An ancestor is not a new step. One sheet, the same as the feed.
          // A Read underlay stays — Back returns to the reply drawer (media parity).
          if (returnToPost && stackRef.current.length > 0) {
            const readHost = stackRef.current.find(
              (entry) => entry.kind === 'read'
            );
            const only: PostThreadLayerTarget = {
              id: `post-layer-${++seqRef.current}`,
              kind: 'post',
              accountId: parsed.accountId,
              postId: parsed.postId,
              groupId: parsed.groupId,
              context,
              root,
              rootEngagement,
              seedReplies,
              zIndex: readHost
                ? nextStackedLayerZ([readHost])
                : nextPostLayerZIndex(null, false),
              openedAboveMediaFace: false,
            };
            const nextStack = replaceTrailKeepingReadHost(
              stackRef.current,
              only
            );
            closingIdRef.current = null;
            setClosingId(null);
            stackRef.current = nextStack;
            setStack(nextStack);
            absorbMediaFaceHistoryClaims();
            requestCloseMediaFaces();
            if (typeof window === 'undefined') return true;
            alignPlaceHistory(nextStack.length, canonical);
            return true;
          }

          // One sheet. Replies you open are a trail behind it, at the same
          // height, so action drawers stay above the icons.
          // A layer still playing its close is not a parent. Leaving it in the
          // stack and clearing `closingId` mounts it again under the new post.
          const liveStack = withoutClosingLayer(
            stackRef.current,
            closingIdRef.current
          );
          const droppedClosing = liveStack !== stackRef.current;

          if (liveStack.length > 0) {
            const placed = replyOpenedOverMediaFace({
              trailZ: liveStack[0]?.zIndex ?? SHEET_Z.overlayHost,
              mediaFaceZ: topOpenMediaFaceZ(),
              lift: GLASS_SHEET_MEDIA_FACE_LIFT,
            });
            const next: PostThreadLayerTarget = {
              id: `post-layer-${++seqRef.current}`,
              kind: 'post',
              accountId: parsed.accountId,
              postId: parsed.postId,
              groupId: parsed.groupId,
              context,
              root,
              rootEngagement,
              seedReplies,
              zIndex: placed.zIndex,
              openedAboveMediaFace: placed.openedAboveMediaFace,
            };
            const trail = appendTrailEntry(liveStack, next);
            closingIdRef.current = null;
            setClosingId(null);
            stackRef.current = trail;
            setStack(trail);
            // The film stays up under this reply. Back returns to it.
            if (typeof window === 'undefined') return true;
            if (droppedClosing) {
              publishClosingHistory(canonical, trail.length);
              return true;
            }
            commitTrailPlaceLayer(liveStack, trail, canonical);
            return true;
          }

          const next: PostThreadLayerTarget = {
            id: `post-layer-${++seqRef.current}`,
            kind: 'post',
            accountId: parsed.accountId,
            postId: parsed.postId,
            groupId: parsed.groupId,
            context,
            root,
            rootEngagement,
            seedReplies,
            zIndex: nextStackedLayerZ(liveStack),
            openedAboveMediaFace: isOsMediaFaceOpen(),
          };
          if (underlayPathRef.current == null) {
            const underlay = captureUnderlayPathname(pathname);
            underlayPathRef.current = underlay;
            setUnderlayPath(underlay);
            if (typeof window !== 'undefined') {
              underlayScrollRef.current = captureUnderlayScroll();
            }
          }
          closingIdRef.current = null;
          setClosingId(null);
          if (droppedClosing) {
            const opened = [next];
            stackRef.current = opened;
            setStack(opened);
          } else {
            setStack((prev) => [...prev, next]);
          }

          if (typeof window === 'undefined') return true;
          if (droppedClosing) {
            publishClosingHistory(canonical, 1);
            return true;
          }
          commitFirstPlaceLayer(canonical);
          return true;
        }
      );
      return true;
    },
    [pathname, publishClosingHistory, releaseParkedHop]
  );

  const openPostQuotes = useCallback(
    ({
      href,
      root = null,
      rootEngagement = null,
    }: {
      href: string;
      root?: PostRow | null;
      rootEngagement?: PostEngagement | null;
    }) => {
      releaseParkedHop();
      const personal = parseInAppPostQuotesHref(href);
      const guild = personal ? null : parseGuildPostQuotesHref(href);
      const parsed = personal
        ? {
            accountId: personal.accountId,
            postId: personal.postId,
            groupId: null as string | null,
          }
        : guild
          ? {
              accountId: guild.accountId,
              postId: guild.postId,
              groupId: guild.groupId,
            }
          : null;
      if (!parsed) return false;
      const tab = readPostQuotesTabFromHref(href);
      const canonical = withPostQuotesTab(
        postQuotesPath({
          accountId: parsed.accountId,
          postId: parsed.postId,
          groupId: parsed.groupId,
        }),
        tab
      );

      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const droppedClosing = liveStack !== stackRef.current;
      const top = liveStack[liveStack.length - 1];
      if (top && isSameReaderTarget(top, { kind: 'quotes', ...parsed })) {
        if (top.kind === 'quotes' && top.tab !== tab) {
          const trail = retabTopQuotes(liveStack, tab);
          stackRef.current = trail;
          setStack(trail);
          if (typeof window !== 'undefined') {
            replacePlaceLayer(canonical);
          }
        }
        return true;
      }

      void warmQuotesOpen().then(() => {
        const next: QuotesLayerTarget = {
          id: `quotes-layer-${++seqRef.current}`,
          kind: 'quotes',
          accountId: parsed.accountId,
          postId: parsed.postId,
          groupId: parsed.groupId,
          tab,
          initial: seedQuotesFromSession({
            accountId: parsed.accountId,
            postId: parsed.postId,
            groupId: parsed.groupId,
            root,
            rootEngagement,
          }),
          zIndex: liveStack[0]?.zIndex ?? nextStackedLayerZ(liveStack),
          openedAboveMediaFace: isOsMediaFaceOpen(),
        };

        if (liveStack.length > 0) {
          const trail = appendTrailEntry(liveStack, next);
          closingIdRef.current = null;
          setClosingId(null);
          stackRef.current = trail;
          setStack(trail);
          if (typeof window === 'undefined') return true;
          if (droppedClosing) {
            publishClosingHistory(canonical, trail.length);
            return true;
          }
          commitTrailPlaceLayer(liveStack, trail, canonical);
          return true;
        }

        if (underlayPathRef.current == null) {
          const underlay = captureUnderlayPathname(pathname);
          underlayPathRef.current = underlay;
          setUnderlayPath(underlay);
          if (typeof window !== 'undefined') {
            underlayScrollRef.current = captureUnderlayScroll();
          }
        }
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = [next];
        setStack([next]);

        if (typeof window === 'undefined') return true;
        if (droppedClosing) {
          publishClosingHistory(canonical, 1);
          return true;
        }
        commitFirstPlaceLayer(canonical);
        return true;
      });
      return true;
    },
    [pathname, publishClosingHistory, releaseParkedHop]
  );

  const openRead = useCallback(
    ({
      view,
      cover = null,
      accountId = null,
      historyHref = null,
    }: {
      view: CollectionView;
      cover?: string | null;
      accountId?: string | null;
      historyHref?: string | null;
    }) => {
      releaseParkedHop();
      const collectionId = view.collectionId.trim();
      if (!collectionId) return false;
      const stay = historyHref?.trim() || null;
      const placeHref = stay ?? collectionPath(collectionId);
      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const droppedClosing = liveStack !== stackRef.current;
      const top = liveStack[liveStack.length - 1];
      if (
        top?.kind === 'read' &&
        collectionIdsEqual(top.collectionId, collectionId)
      ) {
        return true;
      }

      const next: ReadLayerTarget = {
        id: `read-layer-${++seqRef.current}`,
        kind: 'read',
        collectionId,
        title: view.title,
        cover,
        accountId: accountId?.trim() || null,
        creatorId: view.creatorId.trim() || null,
        readables: view.readables,
        bookPdf: view.bookPdf,
        writingFormat: view.writingFormat,
        textAlign: view.textAlign ?? null,
        publishedAt: view.createdAtMs > 0 ? view.createdAtMs : null,
        sourcePostPath: view.sourcePostPath?.trim() || null,
        zIndex: nextStackedLayerZ(liveStack),
        openedAboveMediaFace: isOsMediaFaceOpen(),
        historyHref: stay,
        feed: null,
      };

      if (liveStack.length > 0) {
        const trail = appendTrailEntry(liveStack, next);
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = trail;
        setStack(trail);
        if (typeof window === 'undefined') return true;
        if (droppedClosing) {
          publishClosingHistory(placeHref, trail.length);
          return true;
        }
        commitTrailPlaceLayer(liveStack, trail, placeHref);
        return true;
      }

      if (underlayPathRef.current == null) {
        const underlay = captureUnderlayPathname(pathname);
        underlayPathRef.current = underlay;
        setUnderlayPath(underlay);
        if (typeof window !== 'undefined') {
          underlayScrollRef.current = captureUnderlayScroll();
        }
      }
      closingIdRef.current = null;
      setClosingId(null);
      stackRef.current = [next];
      setStack([next]);
      if (typeof window === 'undefined') return true;
      if (droppedClosing) {
        publishClosingHistory(placeHref, 1);
        return true;
      }
      // Drop page: collection URL. Vault: stay on Collectibles. Still push so
      // Back closes the reader instead of leaving the underlay.
      pushPlaceLayer(placeHref);
      return true;
    },
    [pathname, publishClosingHistory, releaseParkedHop]
  );

  const feedReadOpen = useCallback((key: string) => {
    const liveStack = withoutClosingLayer(
      stackRef.current,
      closingIdRef.current
    );
    return liveStack.some(
      (entry) =>
        entry.kind === 'read' &&
        entry.feed != null &&
        postKey(entry.feed.post) === key
    );
  }, []);

  const applyDiscoverQueryRepair = useCallback(() => {
    const repair = discoverQueryRepairRef.current;
    if (!repair || typeof window === 'undefined') return;
    discoverQueryRepairRef.current = null;
    const current = `${window.location.pathname}${window.location.search}`;
    if (current === repair) return;
    const state = window.history.state;
    nativeHistoryReplaceState(
      state && typeof state === 'object' ? state : {},
      repair
    );
  }, []);

  /**
   * Drop one stack entry. The top screen is one Back. A buried entry steps
   * off, then the screens that were above are pushed again so Back stays live.
   * `repairHref` is the catalog URL already on the address bar — after the
   * step, that URL is written onto the entry we landed on.
   */
  const closePlaceEntry = useCallback(
    (
      match: (entry: PlaceLayerTarget) => boolean,
      repairHref: string | null
    ) => {
      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const matchIndex = liveStack.findIndex(match);
      if (matchIndex < 0) return;
      if (matchIndex === liveStack.length - 1) {
        if (repairHref) discoverQueryRepairRef.current = repairHref;
        const closed = closePostThread();
        if (!closed) {
          discoverQueryRepairRef.current = null;
          return;
        }
        if (!closePopPendingRef.current) applyDiscoverQueryRepair();
        return;
      }
      const below = liveStack.slice(0, matchIndex);
      const above = liveStack.slice(matchIndex + 1);
      const fixedAbove = repairHref
        ? above.map((entry) =>
            entry.kind === 'read' && entry.historyHref != null
              ? { ...entry, historyHref: repairHref }
              : entry
          )
        : above;
      const next = [...below, ...fixedAbove];
      const steps = above.length + 1;
      const finish = () => {
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = next;
        setStack(next);
        if (next.length === 0) {
          const underlay = underlayPathRef.current ?? '/home';
          underlayPathRef.current = null;
          setUnderlayPath(null);
          setOpenFeedReadKey(null);
          if (typeof window !== 'undefined' && historyHasPlaceLayer()) {
            clearPlaceLayer(repairHref ?? underlayClearHref(underlay));
          } else {
            setPlaceHistoryTop(null, 0);
          }
          if (repairHref) {
            discoverQueryRepairRef.current = repairHref;
            applyDiscoverQueryRepair();
          }
          return;
        }
        if (repairHref && below.length === 0 && typeof window !== 'undefined') {
          nativeHistoryReplaceState(
            withoutPlaceLayerHistoryState(),
            repairHref
          );
          setPlaceHistoryTop(null, 0);
        } else if (below.length === 0) {
          setPlaceHistoryTop(null, 0);
        } else {
          setPlaceHistoryTop(
            placeLayerHref(below[below.length - 1]!),
            below.length
          );
        }
        for (let i = 0; i < fixedAbove.length; i++) {
          const entry = fixedAbove[i]!;
          pushPlaceLayerAt(placeLayerHref(entry), below.length + i + 1);
        }
        if (repairHref && typeof window !== 'undefined') {
          const current = `${window.location.pathname}${window.location.search}`;
          if (current !== repairHref && historyHasPlaceLayer()) {
            replacePlaceLayer(repairHref);
          }
        }
        const top = next[next.length - 1];
        setOpenFeedReadKey(
          top?.kind === 'read' && top.feed ? postKey(top.feed.post) : null
        );
      };
      if (typeof window === 'undefined') {
        finish();
        return;
      }
      // One history entry per mounted place seat. After reclaim abandons
      // ownership (depth 0), those seats still exist — pop them by count.
      if (scheduleBuriedPlaceClose(steps, liveStack.length, finish)) return;
      finish();
    },
    [applyDiscoverQueryRepair, closePostThread]
  );

  const closeFeedRead = useCallback(
    (key: string) => {
      closePlaceEntry(
        (entry) =>
          entry.kind === 'read' &&
          entry.feed != null &&
          postKey(entry.feed.post) === key,
        null
      );
    },
    [closePlaceEntry]
  );

  const closeDiscoverArticles = useCallback(
    (catalogQuery: string) => {
      const trimmed = catalogQuery.trim();
      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const open = liveStack.find((entry) => entry.kind === 'articles');
      if (!open || open.kind !== 'articles') return;
      if (open.query.trim() === trimmed) return;
      const repairHref =
        typeof window === 'undefined'
          ? null
          : `${window.location.pathname}${window.location.search}`;
      closePlaceEntry((entry) => entry.kind === 'articles', repairHref);
    },
    [closePlaceEntry]
  );

  const openFeedRead = useCallback(
    (face: FeedReadFace) => {
      releaseParkedHop();
      const historyHref =
        typeof window === 'undefined'
          ? pathname
          : `${window.location.pathname}${window.location.search}`;
      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const droppedClosing = liveStack !== stackRef.current;
      const matchIndex = liveStack.findIndex((entry) =>
        sameFeedRead(entry, face)
      );
      if (matchIndex >= 0) {
        const updated = liveStack.map((entry, index) =>
          index === matchIndex && entry.kind === 'read'
            ? { ...entry, feed: face }
            : entry
        );
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = updated;
        setStack(updated);
        const top = updated[updated.length - 1];
        setOpenFeedReadKey(
          top?.kind === 'read' && top.feed
            ? postKey(top.feed.post)
            : postKey(face.post)
        );
        return true;
      }

      const next: ReadLayerTarget = {
        id: `read-layer-${++seqRef.current}`,
        kind: 'read',
        collectionId: '',
        title: '',
        cover: null,
        accountId: face.post.accountId,
        creatorId: null,
        readables: [],
        bookPdf: null,
        writingFormat: null,
        textAlign: null,
        publishedAt: null,
        sourcePostPath: null,
        zIndex: nextStackedLayerZ(liveStack),
        openedAboveMediaFace: isOsMediaFaceOpen(),
        historyHref,
        feed: face,
      };

      if (liveStack.length > 0) {
        const trail = appendTrailEntry(liveStack, next);
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = trail;
        setStack(trail);
        setOpenFeedReadKey(postKey(face.post));
        if (typeof window === 'undefined') return true;
        if (droppedClosing) {
          publishClosingHistory(historyHref, trail.length);
          return true;
        }
        commitTrailPlaceLayer(liveStack, trail, historyHref);
        return true;
      }

      if (underlayPathRef.current == null) {
        const underlay = captureUnderlayPathname(pathname);
        underlayPathRef.current = underlay;
        setUnderlayPath(underlay);
        if (typeof window !== 'undefined') {
          underlayScrollRef.current = captureUnderlayScroll();
        }
      }
      closingIdRef.current = null;
      setClosingId(null);
      stackRef.current = [next];
      setStack([next]);
      setOpenFeedReadKey(postKey(face.post));
      if (typeof window === 'undefined') return true;
      if (droppedClosing) {
        publishClosingHistory(historyHref, 1);
        return true;
      }
      // Already on this page. Still push, so Back closes the reader.
      pushPlaceLayer(historyHref);
      return true;
    },
    [pathname, publishClosingHistory, releaseParkedHop]
  );

  const openDiscoverArticles = useCallback(
    (query: string) => {
      releaseParkedHop();
      const historyHref =
        typeof window === 'undefined'
          ? pathname
          : `${window.location.pathname}${window.location.search}`;
      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const droppedClosing = liveStack !== stackRef.current;
      if (liveStack.some((entry) => entry.kind === 'articles')) return true;

      const next: ArticlesStackEntry = {
        id: `articles-layer-${++seqRef.current}`,
        kind: 'articles',
        query,
        historyHref,
        zIndex: SHEET_Z.discover,
      };

      if (underlayPathRef.current == null) {
        const underlay = captureUnderlayPathname(pathname);
        underlayPathRef.current = underlay;
        setUnderlayPath(underlay);
        if (typeof window !== 'undefined') {
          underlayScrollRef.current = captureUnderlayScroll();
        }
      }
      closingIdRef.current = null;
      setClosingId(null);
      stackRef.current = [next];
      setStack([next]);
      if (typeof window === 'undefined') return true;
      if (droppedClosing) {
        publishClosingHistory(historyHref, 1);
        return true;
      }
      if (liveStack.length > 0) {
        alignPlaceHistory(1, historyHref);
        return true;
      }
      pushPlaceLayer(historyHref);
      return true;
    },
    [pathname, publishClosingHistory, releaseParkedHop]
  );

  const openDrop = useCallback(
    ({
      href,
      initial = null,
      initialCreator = null,
    }: {
      href: string;
      initial?: CollectionView | null;
      initialCreator?: CollectionCreatorFace | null;
    }) => {
      releaseParkedHop();
      const parsed = parseInAppDropLayerHref(href);
      if (!parsed) return false;
      void warmDropPanel();
      const canonical = canonicalizeDropLayerHref(href);
      if (!canonical) return false;

      const currentPage = parseInAppDropLayerHref(pathname);
      if (
        currentPage &&
        collectionIdsEqual(currentPage.collectionId, parsed.collectionId) &&
        stackRef.current.length === 0
      ) {
        return true;
      }

      const liveStack = withoutClosingLayer(
        stackRef.current,
        closingIdRef.current
      );
      const droppedClosing = liveStack !== stackRef.current;
      const top = liveStack[liveStack.length - 1];
      if (dropTapRevealsOpenDrop(liveStack, parsed.collectionId)) {
        closePostThread();
        return true;
      }
      if (
        top?.kind === 'drop' &&
        collectionIdsEqual(top.collectionId, parsed.collectionId)
      ) {
        return true;
      }

      const seeded =
        initial && collectionIdsEqual(initial.collectionId, parsed.collectionId)
          ? initial
          : null;
      const seededCreator = seeded ? (initialCreator ?? null) : null;

      const nextDrop = (zIndex: number): DropLayerTarget => ({
        id: `drop-layer-${++seqRef.current}`,
        kind: 'drop',
        collectionId: parsed.collectionId,
        initial: seeded,
        initialCreator: seededCreator,
        initialEditionToken: editionTokenFromDropHref(
          href,
          parsed.collectionId
        ),
        zIndex,
        openedAboveMediaFace: isOsMediaFaceOpen(),
      });

      // A Read stays mounted under the drop, at the same scroll. Post and
      // quotes hosts still give the drop the whole sheet.
      if (top?.kind === 'read') {
        const next = nextDrop(nextStackedLayerZ(liveStack));
        const trail = appendTrailEntry(liveStack, next);
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = trail;
        setStack(trail);
        if (typeof window === 'undefined') return true;
        if (droppedClosing) {
          publishClosingHistory(canonical, trail.length);
          return true;
        }
        commitTrailPlaceLayer(liveStack, trail, canonical);
        return true;
      }

      if (liveStack.length > 0) {
        const next = nextDrop(
          liveStack[0]?.zIndex ?? nextStackedLayerZ(liveStack)
        );
        const replacement = replaceStackWith(next);
        closingIdRef.current = null;
        setClosingId(null);
        stackRef.current = replacement;
        setStack(replacement);
        if (typeof window === 'undefined') return true;
        if (droppedClosing) {
          publishClosingHistory(canonical, 1);
          return true;
        }
        alignPlaceHistory(1, canonical);
        return true;
      }

      const next = nextDrop(nextStackedLayerZ(liveStack));
      if (underlayPathRef.current == null) {
        const underlay = captureUnderlayPathname(pathname);
        underlayPathRef.current = underlay;
        setUnderlayPath(underlay);
        if (typeof window !== 'undefined') {
          underlayScrollRef.current = captureUnderlayScroll();
        }
      }
      closingIdRef.current = null;
      setClosingId(null);
      if (droppedClosing) {
        stackRef.current = [next];
        setStack([next]);
      } else {
        setStack((prev) => [...prev, next]);
      }

      if (typeof window === 'undefined') return true;
      if (droppedClosing) {
        publishClosingHistory(canonical, 1);
        return true;
      }
      commitFirstPlaceLayer(canonical);
      return true;
    },
    [closePostThread, pathname, publishClosingHistory, releaseParkedHop]
  );

  // E2E: open a cold drop sheet without a list seed (was InstantHost).
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_E2E_WALLET !== '1') return;
    type E2EWindow = Window & {
      __osOpenUncachedDrop?: (collectionId: string) => void;
    };
    const open = (collectionId: string) => {
      const id = collectionId.trim();
      if (!id) return;
      openDrop({ href: collectionPath(id) });
    };
    (window as E2EWindow).__osOpenUncachedDrop = open;
    return () => {
      const e2e = window as E2EWindow;
      if (e2e.__osOpenUncachedDrop === open) delete e2e.__osOpenUncachedDrop;
    };
  }, [openDrop]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const guard = getPlaceHistoryGuard();
    guard.closeTop = () => {
      // The sheet is already animating closed. Another Back must not leave the page.
      if (closingIdRef.current) return true;
      // Topmost surface owns Back. A media face above a place peels first.
      // In-app Back: releaseMediaFaceHistory peels the seat. Browser popstate
      // must call noteMediaFaceHistoryPop before closeTop (already peeled).
      if (mediaFaceOwnsBack(stackRef.current.length)) {
        requestCloseTopOsMediaFace();
        return true;
      }
      // Parked under the next screen (Market, a profile, Collectibles).
      // That screen's Back pops one history step. Closing here deletes the
      // sheet and leaves the address bar where it is.
      if (profileHopRef.current) return false;
      if (stackRef.current.length > 0) return closePostThread();
      return false;
    };
    guard.onPop = () => {
      const pendingClosePop = closePopPendingRef.current;
      closePopPendingRef.current = false;
      // Back already started closing a layer, then a new one replaced it
      // before this pop landed. That pop belongs to the layer we dropped.
      const repair = inFlightPopRepair({
        pendingClosePop,
        closingId: closingIdRef.current,
        stackLength: stackRef.current.length,
        historyHasLayer: historyHasPlaceLayer(),
        canonical: overlayCanonicalRef.current,
      });
      if (repair.swallow) {
        discoverQueryRepairRef.current = null;
        if (repair.pushHref) {
          const depth = Math.max(stackRef.current.length, 1);
          pushPlaceLayerAt(repair.pushHref, depth);
        } else {
          const depth = readPlaceLayerDepth();
          const liveTop = stackRef.current[stackRef.current.length - 1];
          setPlaceHistoryTop(liveTop ? placeLayerHref(liveTop) : null, depth);
        }
        return;
      }
      // Hop peel. The sheet stays mounted for the restore on the way back.
      if (profileHopRef.current) {
        setPlaceHistoryTop(null, 0);
        return;
      }
      const top = stackRef.current[stackRef.current.length - 1];
      if (!top) {
        if (requestCloseTopOsMediaFace()) {
          noteMediaFaceHistoryPop();
        }
        setPlaceHistoryTop(null, 0);
        applyDiscoverQueryRepair();
        return;
      }
      // One Back, one screen. A drop over a Read steps back to that Read.
      const walked = walkBackOneStep(stackRef.current);
      if (walked) {
        stackRef.current = walked;
        setStack(walked);
        const nextTop = walked[walked.length - 1];
        setPlaceHistoryTop(
          nextTop ? placeLayerHref(nextTop) : null,
          walked.length
        );
        setOpenFeedReadKey(
          nextTop?.kind === 'read' && nextTop.feed
            ? postKey(nextTop.feed.post)
            : null
        );
        applyDiscoverQueryRepair();
        return;
      }
      beginCloseTop();
      applyDiscoverQueryRepair();
    };
  }, [applyDiscoverQueryRepair, beginCloseTop, closePostThread]);

  const handleSheetClosed = useCallback((id: string) => {
    if (closingIdRef.current !== id) return;
    closingIdRef.current = null;
    setClosingId(null);
    const next = stackRef.current.filter((layer) => layer.id !== id);
    stackRef.current = next;
    setStack(next);
    if (next.length === 0) {
      setProfileHop(null);
      setSawProfileHop(false);
      pendingHopRestoreRef.current = false;
      underlayPathRef.current = null;
      setUnderlayPath(null);
      const saved = underlayScrollRef.current;
      underlayScrollRef.current = null;
      if (saved) restoreUnderlayScroll(saved);
      // A pending close pop must still see depth > 0 so the guard swallows it.
      if (
        typeof window !== 'undefined' &&
        shouldZeroPlaceDepthOnSheetClosed(closePopPendingRef.current)
      ) {
        setPlaceHistoryTop(null, 0);
      }
    }
  }, []);

  const finishShellLand = useCallback((landHref?: string | null) => {
    if (shellLandTimerRef.current != null) {
      window.clearTimeout(shellLandTimerRef.current);
      shellLandTimerRef.current = null;
    }
    const href = landHref?.trim() || pendingShellLandRef.current;
    pendingShellLandRef.current = null;
    if (!href) return;
    const path = href.split(/[?#]/)[0] ?? href;
    const underlay = underlayPathRef.current;
    // Park the place stack under the catalog shell — Back restores the sheet.
    if (stackRef.current.length > 0) {
      profileHopRef.current = path;
      setProfileHop(path);
      pendingHopRestoreRef.current = true;
      setSawProfileHop(false);
    }
    if (typeof window !== 'undefined') {
      if (historyHasPlaceLayer()) {
        clearPlaceLayer(underlayClearHref(underlay ?? href));
      } else {
        setPlaceHistoryTop(null, 0);
      }
    }
  }, []);

  const dismissShellOntoHref = useCallback(
    (href: string) => {
      const target = appHrefPathAndQuery(href);
      const live =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : `${pathname}${searchParams?.toString() ? `?${searchParams}` : ''}`;
      // Keep the sheet covering until App Router paints the destination.
      // Replacing history first made replace() a no-op and flashed browse Market.
      if (sameAppHref(target, live)) {
        finishShellLand(href);
        return;
      }
      pendingShellLandRef.current = href;
      router.replace(href);
      if (typeof window !== 'undefined') {
        if (shellLandTimerRef.current != null) {
          window.clearTimeout(shellLandTimerRef.current);
        }
        shellLandTimerRef.current = window.setTimeout(() => {
          if (pendingShellLandRef.current !== href) return;
          finishShellLand(href);
        }, SHELL_LAND_COVER_MS);
      }
    },
    [finishShellLand, pathname, router, searchParams]
  );

  const search = searchParams?.toString() ?? '';
  const liveShellHref =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : `${pathname}${search ? `?${search}` : ''}`;
  useLayoutEffect(() => {
    const pending = pendingShellLandRef.current;
    if (!pending) return;
    const live =
      typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : liveShellHref;
    if (sameAppHref(live, pending)) {
      finishShellLand(pending);
    }
  }, [finishShellLand, liveShellHref]);

  const openProfileFromLayer = useCallback(
    (href: string) => {
      const path = href.split(/[?#]/)[0] ?? href;
      const underlay = underlayPathRef.current;
      const target = appHrefPathAndQuery(href);
      const live =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : pathname;
      // Market / Hub / catalog shells: land on the destination first.
      if (isPlaceShellLeavePath(path)) {
        dismissShellOntoHref(href);
        return;
      }
      ensurePostThreadParkedStyle();
      // Full-page `/@id/collectibles` is the next screen. Park the place
      // under it so one Back restores that screen. When the vault is already
      // the underlay, clearPlaceLayer lands on that same path — clear the
      // stack so the pathname≠underlay unmount is not required.
      const vaultLeave = /^\/@[^/]+\/collectibles\/?$/.test(path);
      const vaultIsUnderlay =
        vaultLeave && (underlay ?? '').split(/[?#]/)[0] === path;
      if (!vaultIsUnderlay) {
        profileHopRef.current = path;
        setProfileHop(path);
        pendingHopRestoreRef.current = true;
      }
      const finishVaultOrPush = () => {
        if (vaultIsUnderlay) {
          profileHopRef.current = null;
          setStack([]);
          setClosingId(null);
          underlayPathRef.current = null;
          setUnderlayPath(null);
          setProfileHop(null);
          setSawProfileHop(false);
          pendingHopRestoreRef.current = false;
          if (typeof window !== 'undefined') {
            setPlaceHistoryTop(null, 0);
          }
        }
        if (target !== appHrefPathAndQuery(live)) {
          router.push(href);
        }
      };
      const guard = getPlaceHistoryGuard();
      const depth = guard.depth;
      // Pop every open place seat, then open the next page. Replacing the
      // only seat copies the underlay, so the Back after that page stays there.
      const popPlaceSeats =
        typeof window !== 'undefined' && depth > 0 && historyHasPlaceLayer();
      if (popPlaceSeats) {
        schedulePlaceHistoryGo(-depth, () => {
          setPlaceHistoryTop(null, 0);
          finishVaultOrPush();
        });
        return;
      }
      if (typeof window !== 'undefined' && historyHasPlaceLayer()) {
        clearPlaceLayer(underlayClearHref(underlay ?? path));
      } else {
        setPlaceHistoryTop(null, 0);
      }
      finishVaultOrPush();
    },
    [dismissShellOntoHref, pathname, router]
  );

  const leaveFeedRead = useCallback(
    (href: string) => {
      const path = href.split(/[?#]/)[0] ?? href;
      const writing = isWritingShelfHref(path);
      // Step off every open screen, then open the next page on that underlay.
      // Relabeling the Read's own entry leaves a Back that does nothing.
      if (writing) {
        const guard = getPlaceHistoryGuard();
        const goWriting = () => {
          window.location.assign(href);
        };
        if (
          typeof window !== 'undefined' &&
          guard.depth > 0 &&
          historyHasPlaceLayer()
        ) {
          schedulePlaceHistoryGo(-guard.depth, () => {
            setPlaceHistoryTop(null, 0);
            goWriting();
          });
          return;
        }
        goWriting();
        return;
      }
      if (isPlaceShellLeavePath(path)) {
        dismissShellOntoHref(href);
        return;
      }
      ensurePostThreadParkedStyle();
      profileHopRef.current = path;
      setProfileHop(path);
      pendingHopRestoreRef.current = true;
      const target = appHrefPathAndQuery(href);
      const live =
        typeof window !== 'undefined'
          ? `${window.location.pathname}${window.location.search}`
          : pathname;
      const go = () => {
        if (target !== appHrefPathAndQuery(live)) {
          router.push(href);
        }
      };
      const guard = getPlaceHistoryGuard();
      if (
        typeof window !== 'undefined' &&
        guard.depth > 0 &&
        historyHasPlaceLayer()
      ) {
        const steps = guard.depth;
        schedulePlaceHistoryGo(-steps, () => {
          setPlaceHistoryTop(null, 0);
          go();
        });
        return;
      }
      go();
    },
    [dismissShellOntoHref, pathname, router]
  );

  const steppedOrphanRef = useRef(false);
  useLayoutEffect(() => {
    if (steppedOrphanRef.current || stack.length > 0) return;
    if (typeof window === 'undefined') return;
    const repair = stepOverReloadedPlaceEntry(isOverlayPlacePathname(pathname));
    if (repair !== 'keep') steppedOrphanRef.current = true;
  }, [pathname, stack.length]);

  // Drop a stale hop-restore mark when the place stack is gone (left the page).
  useLayoutEffect(() => {
    if (stack.length === 0) pendingHopRestoreRef.current = false;
  }, [stack.length]);

  useLayoutEffect(() => {
    // While a profile hop is in flight, do not restamp — a late essay must not
    // mint an extra history entry under the parked reader.
    const livePath = underlayPathnameLive(pathname);
    if (profileHop || stack.length === 0 || livePath !== underlayPath) return;
    if (typeof window === 'undefined') return;
    const top = stack[stack.length - 1];
    if (!top) return;
    const guard = getPlaceHistoryGuard();
    // Only after a profile / post hop — not after reclaim abandoned a soft-nav
    // (e.g. Discover ?q=harbor must not restore ?q=night on top).
    if (
      pendingHopRestoreRef.current &&
      guard.depth <= 0 &&
      !historyHasPlaceLayer()
    ) {
      pendingHopRestoreRef.current = false;
      restorePlaceStackHistory(stack.map((entry) => placeLayerHref(entry)));
      return;
    }
    // Own this entry: if Next wiped URL/keys, replace in place — never push twins.
    const href = placeLayerHref(top);
    setPlaceHistoryTop(href, Math.max(guard.depth, stack.length));
    reclaimTopPlaceEntry();
  }, [pathname, profileHop, stack, underlayPath]);

  const value = useMemo(
    () => ({
      openPostThread,
      openPostQuotes,
      openDrop,
      openRead,
      openFeedRead,
      feedReadOpen,
      closeFeedRead,
      openDiscoverArticles,
      closeDiscoverArticles,
      closePostThread,
    }),
    [
      closeDiscoverArticles,
      closeFeedRead,
      closePostThread,
      feedReadOpen,
      openDiscoverArticles,
      openDrop,
      openFeedRead,
      openPostQuotes,
      openPostThread,
      openRead,
    ]
  );

  const topPlace = stack[stack.length - 1] ?? null;
  const topOpen = topPlace != null && topPlace.id !== closingId;
  const dropDockLive = topPlace?.kind === 'drop' && topOpen && !onProfileHop;
  useLayoutEffect(() => {
    setOsDropSheetOpen(dropDockLive);
    return () => setOsDropSheetOpen(false);
  }, [dropDockLive]);
  useClaimDropSheetDockBack(
    dropDockLive,
    dropDockLive
      ? {
          fallbackHref: underlayPath ?? '/home',
          ariaLabel: 'Back',
          onBack: closePostThread,
        }
      : null
  );
  const feedReadKey =
    topPlace?.kind === 'read' && topPlace.feed && topOpen
      ? postKey(topPlace.feed.post)
      : null;
  useLayoutEffect(() => {
    setOpenFeedReadKey(feedReadKey);
    return () => setOpenFeedReadKey(null);
  }, [feedReadKey]);
  const writePinned = useWriteDockPinned();
  const [readThreads, setReadThreads] = useState(
    () => new Map<string, boolean>()
  );
  const reportReadThread = useCallback((id: string, open: boolean) => {
    setReadThreads((current) => {
      const had = current.get(id) === true;
      if (had === open) return current;
      const next = new Map(current);
      if (open) next.set(id, true);
      else next.delete(id);
      return next;
    });
  }, []);
  const topReadId = topOpen && topPlace?.kind === 'read' ? topPlace.id : null;
  const readDockVisible =
    writePinned || topReadThreadOpen(topReadId, readThreads);

  return (
    <PostThreadLayerContext.Provider value={value}>
      <PlaceLayerDockClaim
        kind={
          topPlace == null || topPlace.kind === 'articles'
            ? null
            : topPlace.kind
        }
        topOpen={topOpen}
        onProfileHop={onProfileHop}
        readDockVisible={readDockVisible}
        fallbackHref={underlayPath ?? '/home'}
        onBack={closePostThread}
      />
      <PlaceDepthContext.Provider value={onProfileHop ? 0 : stack.length}>
        {children}
      </PlaceDepthContext.Provider>
      {stack.map((entry) => {
        const isTop = entry.id === topPlace?.id;
        // Trail cover stays painted under the next place. Only a profile hop
        // yields paint so the App Router page can show through.
        const parked = onProfileHop || !isTop;
        const yielded = onProfileHop;
        if (entry.kind === 'drop') {
          return (
            <DropLayerSheet
              key={entry.id}
              layer={entry}
              parked={parked}
              yielded={yielded}
              open={entry.id !== closingId}
              onClose={closePostThread}
              onClosed={() => handleSheetClosed(entry.id)}
              onLeave={openProfileFromLayer}
              zIndex={entry.zIndex}
              moodId={viewerMood.moodId ?? undefined}
              moodStyle={viewerMood.style}
            />
          );
        }
        if (entry.kind === 'articles') {
          return (
            <DiscoverArticlesList
              key={entry.id}
              query={entry.query}
              open={entry.id !== closingId}
              parked={parked}
              yielded={yielded}
              onClose={closePostThread}
              onClosed={() => handleSheetClosed(entry.id)}
            />
          );
        }
        if (entry.kind === 'read') {
          if (entry.feed) {
            return (
              <FeedReadLayerScreen
                key={entry.id}
                face={entry.feed}
                zIndex={entry.zIndex}
                openedAboveMediaFace={entry.openedAboveMediaFace}
                parked={parked}
                yielded={yielded}
                open={entry.id !== closingId}
                layerId={entry.id}
                onReadThread={reportReadThread}
                onClose={closePostThread}
                onClosed={() => handleSheetClosed(entry.id)}
                onLeave={leaveFeedRead}
              />
            );
          }
          return (
            <ReadLayerScreen
              key={entry.id}
              layer={entry}
              parked={parked}
              yielded={yielded}
              open={entry.id !== closingId}
              layerId={entry.id}
              onReadThread={reportReadThread}
              onClose={closePostThread}
              onClosed={() => handleSheetClosed(entry.id)}
              onLeave={openProfileFromLayer}
            />
          );
        }
        if (entry.kind !== 'post' && entry.kind !== 'quotes') return null;
        // Trail entries below the top stay mounted (parked), so header back
        // unparks the previous panel with its scroll, sort, and fold state
        // intact instead of remounting it.
        return (
          <PostThreadSheet
            key={entry.id}
            layer={entry}
            parked={parked}
            yielded={yielded}
            onOpenProfile={openProfileFromLayer}
            open={entry.id !== closingId}
            onClose={closePostThread}
            onClosed={() => handleSheetClosed(entry.id)}
            zIndex={entry.zIndex}
            moodId={viewerMood.moodId ?? undefined}
            moodStyle={viewerMood.style}
          />
        );
      })}
    </PostThreadLayerContext.Provider>
  );
}
