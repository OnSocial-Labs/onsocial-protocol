'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ChevronLeftIcon,
  OsIconAction,
  type ActionDrawerItem,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsSlideOverScreen } from '@/components/app/os-slide-over-screen';
import { onCloseMediaFaces } from '@/lib/media-face-session';
import { ArticleReadProgress } from '@/components/portfolio/article-read-progress';
import { PortfolioWritingArticleCommerce } from '@/components/portfolio/portfolio-writing-article-commerce';
import {
  PortfolioWritingArticleActions,
  PortfolioWritingArticlePanel,
  type PortfolioWritingArticlePanelProps,
} from '@/components/portfolio/portfolio-writing-article-panel';
import { useRegisterImmersiveChromeQuiet } from '@/contexts/dock-chrome-context';
import { useWriteDockPinned } from '@/contexts/compose-launcher-context';
import { useOsDropSheetOpen } from '@/hooks/use-os-drop-sheet-open';
import {
  isWritingArticleHref,
  isWritingShelfIndexHref,
} from '@/components/portfolio/account-place-link';
import { PostCardMenu } from '@/features/home/post-card-menu';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';
import {
  filterDeletedPersonalPosts,
  isPersonalPostDeleted,
  peekPersonalPostDeleteFailure,
  personalPostDeleteEligible,
  THIS_ARTICLE_WAS_DELETED,
} from '@/features/home/personal-post-delete';
import { usePersonalPostDeleteEpoch } from '@/features/home/use-personal-post-deleted';
import {
  isArticlePost,
  parseArticleSnapshot,
} from '@/lib/article-post-payload';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { accountIdsEqual } from '@/lib/account-match';
import {
  getScarceEmbedSeed,
  postScarceKey,
} from '@/features/scarces/scarce-embed-ledger';
import { usePostScarceEmbed } from '@/features/scarces/use-post-scarce-embed';
import { FeedFaceThreadPane } from '@/features/home/feed-media-thread-sheet';
import { useFeedReadReveal } from '@/features/home/feed-read-reveal';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { useArticleReaderCatchUp } from '@/features/home/thread-catch-up-panel';
import { parseInAppDropLayerHref } from '@/lib/app-routes';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { postThreadPath } from '@/lib/post-routes';
import { postLayerOverlayZ } from '@/lib/sheet-z';
import { useArticleReadChrome } from '@/hooks/use-article-read-chrome';
import { useEssayReturnSearch } from '@/hooks/use-essay-return-search';
import {
  applyArticleScroll,
  articleScrollMemory,
  commitArticleScroll,
  saveArticleScroll,
} from '@/lib/article-read-scroll';
import {
  articlePermalinkBack,
  popArticleTrail,
  pushArticleTrail,
} from '@/lib/article-read-trail';
import { withEssayReturnSearch } from '@/lib/essay-return-href';
import { writingPath } from '@/lib/overlay-routes';
import { postKey } from '@/lib/post-display';
import { consumeWritingShelf } from '@/lib/writing-shelf-return';
import type { PostRow } from '@onsocial/sdk';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';

export const ARTICLE_READ_CLASS = 'article-read-screen feed-article-slide';

/** Frosted header disc. Stand and the name stay on the page. */
function ArticleReaderMenu({
  post,
  authorName,
  avatarUrl,
  zIndex,
  onOpenPost,
  placeStackOpenPost = false,
  articleDeleteBlocked = false,
  suppressTrigger = false,
}: {
  post: PostRow;
  authorName: string;
  avatarUrl?: string | null;
  zIndex: number;
  onOpenPost?: () => void;
  /**
   * Place-stack readers (feed / Writing shelf overlay): stack the post
   * sheet above the parked Read. Author / Writing still use onPlaceLeave.
   */
  placeStackOpenPost?: boolean;
  articleDeleteBlocked?: boolean;
  suppressTrigger?: boolean;
}) {
  const { openPostThread } = usePostThreadLayer();
  const { accountId: viewerAccountId, isConnected } = useAppWallet();
  const isSelf =
    Boolean(viewerAccountId) &&
    accountIdsEqual(viewerAccountId!, post.accountId);
  const article = isArticlePost(post);
  const { embed: scarceEmbed, status: scarceStatus } = usePostScarceEmbed(
    post,
    { enabled: article && isSelf && isConnected && !articleDeleteBlocked }
  );
  const fetchedScarceEmbed = getScarceEmbedSeed(
    postScarceKey(post.accountId, post.postId)
  );
  const deleteEligible = personalPostDeleteEligible({
    isSelf,
    isConnected,
    post,
    scarceStatus,
    scarceEmbedStatus: fetchedScarceEmbed?.status ?? scarceEmbed?.status,
    scarceTokenId: fetchedScarceEmbed?.tokenId ?? scarceEmbed?.tokenId,
    scarceCollectionId:
      fetchedScarceEmbed?.collectionId ?? scarceEmbed?.collectionId,
    allowArticles: article,
    articleDeleteBlocked,
  });
  const postHref = postThreadPath(post);
  const handleOpenPost =
    placeStackOpenPost || onOpenPost
      ? () => {
          if (placeStackOpenPost) {
            openPostThread({
              href: postHref,
              root: post,
              returnToPost: true,
            });
            return;
          }
          onOpenPost?.();
        }
      : undefined;
  return (
    <PostCardMenu
      href={postHref}
      postId={post.postId}
      receiptId={post.receiptId}
      openPostHref={postHref}
      accountId={post.accountId}
      authorProfile={{
        accountId: post.accountId,
        displayName: authorName,
        avatarUrl: avatarUrl ?? null,
      }}
      besideStand
      // onOpenPostHref omits the menu href so we do not full-navigate away.
      onOpenPostHref={handleOpenPost ? () => handleOpenPost() : undefined}
      zIndex={zIndex}
      deleteEligible={deleteEligible}
      deletePost={post}
      allowArticleDelete={article}
      suppressTrigger={suppressTrigger}
    />
  );
}

function unmodifiedPrimary(event: {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  button: number;
}): boolean {
  return (
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.button === 0
  );
}

/** In-app link inside the reader. Drop links keep their own opener. */
function readerLeaveHref(target: EventTarget | null): string | null {
  if (!(target instanceof Element)) return null;
  const anchor = target.closest('a');
  if (!(anchor instanceof HTMLAnchorElement)) return null;
  if (anchor.target === '_blank') return null;
  const href = anchor.getAttribute('href');
  if (!href || href.startsWith('#') || /^https?:/i.test(href)) return null;
  const path = href.split(/[?#]/)[0] ?? href;
  if (!path.startsWith('/')) return null;
  if (parseInAppDropLayerHref(path)) return null;
  return href;
}

/**
 * Articles opened from More by stay in this reader. Back walks the trail.
 * Opening the reader again starts at the piece that was tapped.
 */
function useArticleReadTrail(root: PostRow, open: boolean) {
  const rootKey = postKey(root);
  const [trail, setTrail] = useState<PostRow[]>([root]);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setTrail([root]);
  } else if (open && postKey(trail[0] ?? root) !== rootKey) {
    setTrail([root]);
  }
  const trailRef = useRef(trail);
  useEffect(() => {
    trailRef.current = trail;
  }, [trail]);
  const current = trail[trail.length - 1] ?? root;
  const openArticle = useCallback((post: PostRow) => {
    setTrail((prev) => pushArticleTrail(prev, post));
  }, []);
  const backArticle = useCallback(() => {
    if (!popArticleTrail(trailRef.current)) return false;
    setTrail((prev) => popArticleTrail(prev) ?? prev);
    return true;
  }, []);
  return { current, openArticle, backArticle };
}

/**
 * Each essay keeps its own place. A new essay starts at the top.
 * Opening the reader again starts at the top of the piece that was tapped.
 */
function useArticleReadPlace(
  scrollRootRef: RefObject<HTMLElement | null>,
  currentKey: string,
  open: boolean
) {
  const memoryRef = useRef(articleScrollMemory(currentKey));
  const openRef = useRef(false);
  const rememberPlace = useCallback(() => {
    const root = scrollRootRef.current;
    if (!root) return;
    memoryRef.current = saveArticleScroll(memoryRef.current, root.scrollTop);
  }, [scrollRootRef]);
  useLayoutEffect(() => {
    const root = scrollRootRef.current;
    const reopened = open && !openRef.current;
    openRef.current = open;
    if (!open) return;
    if (reopened) {
      memoryRef.current = articleScrollMemory(currentKey);
      if (root) applyArticleScroll(root, 0);
      return;
    }
    const moved = commitArticleScroll(memoryRef.current, currentKey);
    memoryRef.current = moved.memory;
    if (root) applyArticleScroll(root, moved.scrollTop);
  }, [currentKey, open, scrollRootRef]);
  return rememberPlace;
}

function useArticleReader(
  root: PostRow,
  open: boolean,
  scrollRootRef: RefObject<HTMLElement | null>
) {
  const {
    current,
    openArticle: pushArticle,
    backArticle: popArticle,
  } = useArticleReadTrail(root, open);
  const currentKey = postKey(current);
  const rememberPlace = useArticleReadPlace(scrollRootRef, currentKey, open);
  const openArticle = useCallback(
    (post: PostRow) => {
      rememberPlace();
      pushArticle(post);
    },
    [pushArticle, rememberPlace]
  );
  const backArticle = useCallback(() => {
    rememberPlace();
    return popArticle();
  }, [popArticle, rememberPlace]);
  return { current, openArticle, backArticle };
}

function hintForArticle(
  post: PostRow,
  root: PostRow,
  rootHint: WritingArticleCoverHint | null | undefined,
  hints: Record<string, WritingArticleCoverHint> | undefined
): WritingArticleCoverHint | null {
  return (
    hints?.[postKey(post)] ??
    (postKey(post) === postKey(root) ? (rootHint ?? null) : null)
  );
}

export type ArticleReadFooterProps = {
  /** Feed passes its own row. Omit to open Mint, Buy, and Bid sheets here. */
  commerce?: ReactNode;
  onReply?: () => void;
  shareExtras?: ActionDrawerItem[];
  /** Book / held-copy path — footer Share uses this instead of the essay URL. */
  sharePath?: string | null;
  /** Feed post controls. Omit for the Writing like / save / reply / share row. */
  footer?: ReactNode;
  /** Book / issue pages. Replaces the essay and keeps this overlay's footer. */
  renderBody?: (chrome: { onChromeTap: () => void }) => ReactNode;
  /** Dialog name when the post has no essay title. */
  documentTitle?: string;
};

function ArticleReadBody({
  progress,
  deleted = false,
  deleteError = null,
  deletedSeatRef,
  ...panel
}: PortfolioWritingArticlePanelProps & {
  progress: number;
  deleted?: boolean;
  deleteError?: string | null;
  deletedSeatRef?: RefObject<HTMLElement | null>;
}) {
  if (deleted) {
    return (
      <div className="feed-article-read">
        <article
          ref={deletedSeatRef}
          tabIndex={-1}
          className="portfolio-writing portfolio-writing-article article-read-deleted"
        >
          <DeletedPostPlaceholder label={THIS_ARTICLE_WAS_DELETED} />
        </article>
      </div>
    );
  }
  return (
    <>
      <ArticleReadProgress progress={progress} />
      <div className="feed-article-read">
        {deleteError ? (
          <article className="portfolio-writing portfolio-writing-article article-read-delete-alert">
            <p className="post-card-delete-error" role="alert">
              {deleteError}
            </p>
          </article>
        ) : null}
        <PortfolioWritingArticlePanel
          accountId={panel.accountId}
          titleLabel={panel.titleLabel}
          avatarUrl={panel.avatarUrl}
          post={panel.post}
          coverHint={panel.coverHint}
          showActions={false}
          showAuthor
          showActorAttribution={panel.showActorAttribution}
          onReturnToShelf={panel.onReturnToShelf}
          articles={panel.articles}
          coverHints={panel.coverHints}
          onOpenArticle={panel.onOpenArticle}
        />
      </div>
    </>
  );
}

/** Writing / drop reader footer — commerce + like / save / reply / share. */
export function ArticleReadFooter({
  post,
  commerce,
  onReply,
  shareExtras,
  sharePath,
}: ArticleReadFooterProps & {
  post: PortfolioWritingArticlePanelProps['post'];
}) {
  return (
    <div className="scarce-post-medium-chrome article-read-footer">
      {commerce !== undefined ? (
        commerce
      ) : (
        <PortfolioWritingArticleCommerce post={post} />
      )}
      <PortfolioWritingArticleActions
        post={post}
        onReply={onReply}
        shareExtras={shareExtras}
        sharePath={sharePath}
      />
    </div>
  );
}

/** Overlay reader — feed and Writing list. Circle-back dismisses. */
export function ArticleReadOverlay({
  open,
  parked = false,
  yielded = false,
  onPlaceLeave,
  onOpenChange,
  onClosed,
  commerce,
  onReply,
  shareExtras,
  footer,
  renderBody,
  documentTitle,
  pane = null,
  threadOpen = false,
  onDismissThread,
  holding = false,
  ...panel
}: PortfolioWritingArticlePanelProps &
  ArticleReadFooterProps & {
    open: boolean;
    /** Covered by a place above, or a profile hop. Stay mounted and keep the dock. */
    parked?: boolean;
    /** Profile hop — leave paint so the App Router page shows through. */
    yielded?: boolean;
    /** Author and Writing leave through the place stack. Open post stacks. */
    onPlaceLeave?: (href: string) => void;
    onOpenChange: (open: boolean) => void;
    /** After the exit slide — parents drop the tree (overlay-idle). */
    onClosed?: () => void;
    /** Reply thread pinned over the page. Profile omits this. */
    pane?: ReactNode;
    threadOpen?: boolean;
    onDismissThread?: () => void;
    /** Discover hold shell — no article Delete until the essay lands. */
    holding?: boolean;
  }) {
  const overlayZ = postLayerOverlayZ(usePostLayerOwnerZ());
  const faceZ = overlayZ.face;
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const { current, openArticle, backArticle } = useArticleReader(
    panel.post,
    open,
    scrollRootRef
  );
  const parentReturnToShelf = panel.onReturnToShelf;
  /** Shelf already under this reader — Writing dismisses onto that list. */
  const onReturnToShelf = useCallback(() => {
    if (parentReturnToShelf) {
      parentReturnToShelf();
      return;
    }
    onOpenChange(false);
  }, [onOpenChange, parentReturnToShelf]);
  const articleTitle =
    parseArticleSnapshot(current.value)?.title?.trim() ||
    documentTitle?.trim() ||
    'Article';
  const writePinned = useWriteDockPinned();
  const dropSheetOpen = useOsDropSheetOpen();
  const writingLeftRef = useRef(false);
  const leaveFromReader = useCallback(
    (href: string) => {
      // Shelf already under this reader — byline Writing just closes.
      if (parentReturnToShelf && isWritingShelfIndexHref(href)) {
        parentReturnToShelf();
        return;
      }
      onPlaceLeave?.(href);
    },
    [onPlaceLeave, parentReturnToShelf]
  );
  const onPointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (!onPlaceLeave || !unmodifiedPrimary(event)) return;
    const href = readerLeaveHref(event.target);
    // Essay / More-by permalinks flip in place — do not treat as leave.
    if (!href || !isWritingShelfIndexHref(href)) return;
    event.preventDefault();
    event.stopPropagation();
    writingLeftRef.current = true;
    leaveFromReader(href);
  };
  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!onPlaceLeave || !unmodifiedPrimary(event)) return;
    const href = readerLeaveHref(event.target);
    if (!href) return;
    if (isWritingArticleHref(href)) return;
    if (isWritingShelfIndexHref(href) && writingLeftRef.current) {
      event.preventDefault();
      event.stopPropagation();
      writingLeftRef.current = false;
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    leaveFromReader(href);
  };
  const { chromeQuiet, progress, wakeFooter, onChromeTap, revealChrome } =
    useArticleReadChrome(scrollRootRef, open, writePinned);
  const quiet = chromeQuiet && !writePinned;
  const leaveArticle = useCallback(() => {
    onDismissThread?.();
    onOpenChange(false);
  }, [onDismissThread, onOpenChange]);
  useEffect(() => {
    if (!open) return;
    return onCloseMediaFaces(leaveArticle);
  }, [leaveArticle, open]);
  const revealUnderReply = useCallback(() => {
    revealChrome();
    onDismissThread?.();
  }, [onDismissThread, revealChrome]);
  useFeedReadReveal(
    postKey(panel.post),
    open && !parked && !yielded && Boolean(onDismissThread),
    revealUnderReply
  );
  usePersonalPostDeleteEpoch();
  const deleted = isPersonalPostDeleted(current);
  const deleteError = peekPersonalPostDeleteFailure(current);
  const deletedSeatRef = useRef<HTMLElement | null>(null);
  const liveArticles = panel.articles
    ? filterDeletedPersonalPosts(panel.articles)
    : panel.articles;
  useEffect(() => {
    if (!deleted) return;
    deletedSeatRef.current?.focus();
  }, [deleted, current.postId]);
  const readingRoot = postKey(current) === postKey(panel.post);
  const resolvedFooter = deleted ? null : readingRoot ? (
    footer !== undefined ? (
      footer
    ) : (
      <ArticleReadFooter
        post={current}
        commerce={commerce}
        onReply={onReply}
        shareExtras={shareExtras}
      />
    )
  ) : (
    <ArticleReadFooter post={current} onReply={onReply} />
  );
  const showWakeFooter = Boolean(resolvedFooter) && wakeFooter && !writePinned;
  const readerCatchUp = useArticleReaderCatchUp({
    post: current,
    open,
  });

  return (
    <OsSlideOverScreen
      open={open}
      history={false}
      onClose={() => onOpenChange(false)}
      onClosed={onClosed}
      title={articleTitle}
      heading={<></>}
      immersiveHeader
      closeAriaLabel="Back from article"
      closeIcon={<ChevronLeftIcon className="glass-sheet-close-icon" />}
      actions={
        <>
          {deleted ? null : readerCatchUp.chip}
          <ArticleReaderMenu
            post={current}
            authorName={
              current.accountId === panel.accountId
                ? panel.titleLabel
                : current.accountId
            }
            avatarUrl={
              current.accountId === panel.accountId ? panel.avatarUrl : null
            }
            zIndex={overlayZ.sheet}
            onOpenPost={() => onOpenChange(false)}
            placeStackOpenPost={Boolean(onPlaceLeave)}
            articleDeleteBlocked={holding || Boolean(renderBody)}
            suppressTrigger={deleted}
          />
        </>
      }
      zIndex={faceZ}
      yielded={yielded}
      keepDock={parked || writePinned || threadOpen || dropSheetOpen}
      scrollRootRef={scrollRootRef}
      className={`${ARTICLE_READ_CLASS}${quiet ? ' is-chrome-quiet' : ''}${
        showWakeFooter ? ' is-wake-footer' : ''
      }${threadOpen ? ' feed-face-thread' : ''}`}
      contentClassName="feed-article-slide-body"
      footer={
        onPlaceLeave && resolvedFooter ? (
          <div style={{ display: 'contents' }} onClickCapture={onClickCapture}>
            {resolvedFooter}
          </div>
        ) : (
          resolvedFooter
        )
      }
      pane={pane}
      onBeforeClose={() => {
        if (threadOpen) {
          onDismissThread?.();
          return false;
        }
        return !backArticle();
      }}
    >
      <div
        style={onPlaceLeave ? { display: 'contents' } : undefined}
        onPointerDownCapture={onPlaceLeave ? onPointerDownCapture : undefined}
        onClickCapture={onPlaceLeave ? onClickCapture : undefined}
      >
        {deleted ? null : readerCatchUp.panel}
        {deleted ? (
          <ArticleReadBody
            {...panel}
            post={current}
            deleted
            deletedSeatRef={deletedSeatRef}
            progress={progress}
          />
        ) : renderBody ? (
          <>
            <ArticleReadProgress progress={progress} />
            <div className="feed-article-read">
              {renderBody({ onChromeTap })}
            </div>
          </>
        ) : (
          <ArticleReadBody
            {...panel}
            articles={liveArticles}
            post={current}
            showActorAttribution={false}
            onReturnToShelf={onReturnToShelf}
            coverHint={hintForArticle(
              current,
              panel.post,
              panel.coverHint,
              panel.coverHints
            )}
            onOpenArticle={openArticle}
            progress={progress}
            deleteError={deleteError}
          />
        )}
      </div>
    </OsSlideOverScreen>
  );
}

/** Permalink `/writing/{id}` — same document as the overlay. */
export function ArticleReadPage(panel: PortfolioWritingArticlePanelProps) {
  const router = useRouter();
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const [threadOpen, setThreadOpen] = useState(false);
  const { current, openArticle, backArticle } = useArticleReader(
    panel.post,
    true,
    scrollRootRef
  );
  const articleTitle =
    parseArticleSnapshot(current.value)?.title?.trim() || 'Writing';
  const overlayZ = postLayerOverlayZ(usePostLayerOwnerZ());
  const writePinned = useWriteDockPinned();
  const holdLoud = writePinned || threadOpen;
  const { chromeQuiet, progress, wakeFooter } = useArticleReadChrome(
    scrollRootRef,
    true,
    holdLoud
  );
  const returnSearch = useEssayReturnSearch();
  const shelfHref = withEssayReturnSearch(
    writingPath(panel.accountId),
    returnSearch
  );
  useRegisterImmersiveChromeQuiet(true);
  const readerCatchUp = useArticleReaderCatchUp({
    post: current,
    open: true,
  });
  usePersonalPostDeleteEpoch();
  const deleted = isPersonalPostDeleted(current);
  const deleteError = peekPersonalPostDeleteFailure(current);
  const deletedSeatRef = useRef<HTMLElement | null>(null);
  const liveArticles = panel.articles
    ? filterDeletedPersonalPosts(panel.articles)
    : panel.articles;
  useEffect(() => {
    if (!deleted) return;
    deletedSeatRef.current?.focus();
  }, [deleted, current.postId]);

  const onShelfBack = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!consumeWritingShelf(panel.accountId)) return;
    event.preventDefault();
    router.back();
  };

  return (
    <OsAppScreen
      title={articleTitle}
      heading={<></>}
      immersiveHeader
      scrollRootRef={scrollRootRef}
      className={`${ARTICLE_READ_CLASS} portfolio-writing-article-screen${
        chromeQuiet ? ' is-chrome-quiet' : ''
      }${wakeFooter ? ' is-wake-footer' : ''}${
        threadOpen ? ' feed-face-thread' : ''
      }`}
      leading={
        <OsIconAction asChild ariaLabel="Back">
          <Link
            href={shelfHref}
            scroll={false}
            prefetch={false}
            onClick={(event) => {
              if (threadOpen) {
                event.preventDefault();
                setThreadOpen(false);
                return;
              }
              const action = articlePermalinkBack({
                poppedTrail: backArticle(),
                historyLength: window.history.length,
              });
              if (action === 'shelf') {
                onShelfBack(event);
                return;
              }
              event.preventDefault();
              if (action === 'history') {
                consumeWritingShelf(panel.accountId);
                router.back();
              }
            }}
          >
            <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
          </Link>
        </OsIconAction>
      }
      actions={
        <>
          {deleted ? null : readerCatchUp.chip}
          <ArticleReaderMenu
            post={current}
            authorName={
              current.accountId === panel.accountId
                ? panel.titleLabel
                : current.accountId
            }
            avatarUrl={
              current.accountId === panel.accountId ? panel.avatarUrl : null
            }
            zIndex={overlayZ.sheet}
            suppressTrigger={deleted}
          />
        </>
      }
      footer={
        deleted ? null : (
          <ArticleReadFooter
            post={current}
            onReply={() => setThreadOpen(true)}
          />
        )
      }
      pane={
        <FeedFaceThreadPane
          open={threadOpen}
          onDismiss={() => setThreadOpen(false)}
          author={current.accountId}
          postId={current.postId}
          initialRoot={current}
        />
      }
    >
      {deleted ? null : readerCatchUp.panel}
      <ArticleReadBody
        {...panel}
        articles={liveArticles}
        post={current}
        showActorAttribution
        // Solid permalink — More expands in this reader (no shelf under it).
        onReturnToShelf={undefined}
        coverHint={hintForArticle(
          current,
          panel.post,
          panel.coverHint,
          panel.coverHints
        )}
        onOpenArticle={openArticle}
        progress={progress}
        deleted={deleted}
        deleteError={deleteError}
        deletedSeatRef={deletedSeatRef}
      />
    </OsAppScreen>
  );
}

/** Permalink after a proven tombstone — Back stays, the essay does not. */
export function ArticleDeletedPage({ accountId }: { accountId: string }) {
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const deletedSeatRef = useRef<HTMLElement | null>(null);
  const returnSearch = useEssayReturnSearch();
  const shelfHref = withEssayReturnSearch(writingPath(accountId), returnSearch);
  useRegisterImmersiveChromeQuiet(true);
  useEffect(() => {
    deletedSeatRef.current?.focus();
  }, []);
  return (
    <OsAppScreen
      title="Writing"
      heading={<></>}
      immersiveHeader
      scrollRootRef={scrollRootRef}
      className={`${ARTICLE_READ_CLASS} portfolio-writing-article-screen`}
      leading={
        <OsIconAction asChild ariaLabel="Back">
          <Link href={shelfHref} scroll={false} prefetch={false}>
            <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
          </Link>
        </OsIconAction>
      }
    >
      <div className="feed-article-read">
        <article
          ref={deletedSeatRef}
          tabIndex={-1}
          className="portfolio-writing portfolio-writing-article article-read-deleted"
        >
          <DeletedPostPlaceholder label={THIS_ARTICLE_WAS_DELETED} />
        </article>
      </div>
    </OsAppScreen>
  );
}
