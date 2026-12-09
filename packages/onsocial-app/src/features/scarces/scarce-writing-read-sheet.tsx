'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  CheckIcon,
  ChevronLeftIcon,
  Divider,
  OsIconAction,
  OsSheetAction,
  OsSheetActions,
  OsSheetFooter,
  ShareIcon,
} from '@onsocial/ui';
import { usePathname } from 'next/navigation';
import { OsSlideOverScreen } from '@/components/app/os-slide-over-screen';
import { AccountPlaceLink } from '@/components/portfolio/account-place-link';
import { PortfolioWritingCover } from '@/components/portfolio/portfolio-writing-cover';
import {
  ARTICLE_READ_CLASS,
  ArticleReadFooter,
} from '@/components/portfolio/article-read-screen';
import { ArticleReadProgress } from '@/components/portfolio/article-read-progress';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useRegisterImmersiveChromeQuiet } from '@/contexts/dock-chrome-context';
import { useOsDropSheetOpen } from '@/hooks/use-os-drop-sheet-open';
import { useWriteDockPinned } from '@/contexts/compose-launcher-context';
import { useArticleReadChrome } from '@/hooks/use-article-read-chrome';
import { usePublishReadThread } from '@/features/home/place-layer-dock-claim';
import { FeedFaceThreadPane } from '@/features/home/feed-media-thread-sheet';
import { useArticleReaderCatchUp } from '@/features/home/thread-catch-up-panel';
import { CollectionWritingReader } from '@/features/scarces/collection-writing-reader';
import {
  collectionCurrentRowToView,
  hydrateWritingManifest,
} from '@/features/scarces/collections-data';
import { DropArtOverlay } from '@/features/scarces/drop-artwork-preview';
import {
  peekDropRead,
  prefetchDropRead,
} from '@/features/scarces/drop-read-ahead';
import {
  isWritingPdfMime,
  writingReaderKindLabel,
  type ScarceReadableMedia,
  type WritingReleaseFormat,
} from '@/features/scarces/drop-writing';
import type { PostRow } from '@onsocial/sdk';
import { useOsInAppHrefs } from '@/components/providers/os-face-leave-provider';
import {
  authorWritingShelfHref,
  writingShelfOpenerHref,
} from '@/lib/overlay-routes';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { postLayerOverlayZ } from '@/lib/sheet-z';
import { MediaFaceIdentity } from '@/components/profile/media-face-identity';
import { MediaFaceStandButton } from '@/components/ui/media-face-stand-button';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { formatWritingReadLabel } from '@/lib/article-post-payload';
import { accountIdsEqual } from '@/lib/account-match';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { bookReaderSharePath } from '@/lib/portfolio-holdings';
import { displayName } from '@/lib/profile-display';
import { shareUrl } from '@/lib/share-url';
import {
  formatWritingShelfTimestamp,
  postTimestampIso,
} from '@/lib/post-display';

function noopReadThread(_id: string, _open: boolean) {}

function visibleWorkTitle(value: string): string {
  const next = value.trim();
  return next && next.toLowerCase() !== 'drop' ? next : '';
}

function inlineSvgMarkup(svg: string): string {
  return svg.replace(/^<\?xml[^>]*>\s*/i, '');
}

/** Book / issue pages inside the article room. The caller owns the screen and footer. */
export function WritingReadDocument({
  open = true,
  title,
  cover = null,
  coverSvg = null,
  collectionId,
  accountId = null,
  creatorId = null,
  readables,
  bookPdf = null,
  writingFormat = null,
  textAlign = null,
  publishedAt = null,
  canRead = true,
  lockedHint = '',
  hydrateSettled = true,
  onChromeTap,
  sourcePostPath = null,
}: {
  open?: boolean;
  title: string;
  cover?: string | null;
  coverSvg?: string | null;
  collectionId: string;
  accountId?: string | null;
  creatorId?: string | null;
  readables: ScarceReadableMedia[];
  bookPdf?: ScarceReadableMedia | null;
  writingFormat?: WritingReleaseFormat | null;
  textAlign?: 'left' | 'center' | 'justify' | null;
  publishedAt?: number | null;
  /** Writing is public. A caller passes false only to show `lockedHint`. */
  canRead?: boolean;
  lockedHint?: string;
  hydrateSettled?: boolean;
  onChromeTap?: () => void;
  sourcePostPath?: string | null;
}) {
  const pathname = usePathname();
  const trail = useOsInAppHrefs();
  const { accountId: viewerAccountId } = useAppWallet();
  const [wasOpen, setWasOpen] = useState(open);
  const [coverOpen, setCoverOpen] = useState(false);
  const [fetchedPublishedAt, setFetchedPublishedAt] = useState<number | null>(
    null
  );
  const [fetchedReadLabel, setFetchedReadLabel] = useState<string | null>(null);
  const authorId = creatorId?.trim() || '';
  const authorProfiles = usePostAuthorProfiles(authorId ? [authorId] : []);
  const authorProfile = authorId ? authorProfiles[authorId] : undefined;
  const authorName = authorId
    ? displayName(authorId, authorProfile?.displayName)
    : '';

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setCoverOpen(false);
      setFetchedReadLabel(null);
      setFetchedPublishedAt(null);
    }
  }

  const issuedAt =
    (publishedAt && publishedAt > 0 ? publishedAt : null) ?? fetchedPublishedAt;

  useEffect(() => {
    if (!open || issuedAt) return;
    const id = collectionId.trim();
    if (!id) return;
    let cancelled = false;
    void (async () => {
      const rows = await createReadOnlyOnSocialClient()
        .query.scarces.collectionsCurrentByIds([id])
        .catch(() => []);
      if (cancelled) return;
      const view = rows[0] ? collectionCurrentRowToView(rows[0]) : null;
      if (view && view.createdAtMs > 0) setFetchedPublishedAt(view.createdAtMs);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, issuedAt, collectionId]);

  const inlineChapterText = useMemo(
    () =>
      readables.map((chapter) => chapter.text?.trim() || '').filter(Boolean),
    [readables]
  );
  const pendingChapters = useMemo(
    () =>
      readables.filter(
        (chapter) =>
          !chapter.text?.trim() &&
          Boolean(chapter.url) &&
          !isWritingPdfMime(chapter.mime, chapter.title)
      ),
    [readables]
  );
  const inlineReadLabel =
    open && canRead && pendingChapters.length === 0
      ? formatWritingReadLabel(inlineChapterText.join('\n\n'))
      : null;

  useEffect(() => {
    if (!open || !canRead || pendingChapters.length === 0) return;
    let cancelled = false;
    void (async () => {
      const chunks = [...inlineChapterText];
      for (const chapter of pendingChapters) {
        if (cancelled) return;
        if (!chapter.url) continue;
        try {
          const response = await fetch(chapter.url);
          if (!response.ok) continue;
          chunks.push(await response.text());
        } catch {
          /* a missing chapter does not invent a time */
        }
      }
      if (!cancelled) {
        setFetchedReadLabel(formatWritingReadLabel(chunks.join('\n\n')));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, canRead, pendingChapters, inlineChapterText]);

  const readLabel = inlineReadLabel ?? fetchedReadLabel;

  const workTitle =
    visibleWorkTitle(title) || readables[0]?.title?.trim() || '';
  const dialogName = workTitle || authorName || 'Writing';
  const inlineSvg = coverSvg?.trim() ? inlineSvgMarkup(coverSvg.trim()) : null;
  const rasterCover = cover?.trim() || null;
  const canZoomCover = Boolean(rasterCover || inlineSvg);
  const kindLabel = writingReaderKindLabel({
    writingFormat,
    chapterCount: readables.length,
  });
  const writingShelfHref = useMemo(
    () =>
      authorWritingShelfHref({
        authorId,
        sourcePostPath,
        pathname,
        search: typeof window === 'undefined' ? '' : window.location.search,
        openerHref: writingShelfOpenerHref(trail(), authorId || ''),
      }),
    [authorId, pathname, sourcePostPath, trail]
  );
  const dateline = issuedAt ? formatWritingShelfTimestamp(issuedAt) : null;
  const datelineIso = issuedAt ? postTimestampIso(issuedAt) : undefined;
  const hasWriting = readables.length > 0 || bookPdf != null;
  const onOpenCover = useCallback(() => setCoverOpen(true), []);
  const showAuthorStand = Boolean(
    authorId && !(viewerAccountId && accountIdsEqual(viewerAccountId, authorId))
  );

  return (
    <>
      <article className="portfolio-writing portfolio-writing-article">
        <div className="portfolio-writing-article-spread">
          {canZoomCover ? (
            <button
              type="button"
              className="portfolio-writing-article-cover is-photo"
              aria-label="View cover"
              onClick={onOpenCover}
            >
              {rasterCover ? (
                <PortfolioWritingCover
                  variant="article"
                  title={workTitle || dialogName}
                  coverUrl={rasterCover}
                  accountId={authorId || accountId || collectionId}
                  postId={collectionId}
                  issuedAt={issuedAt ?? 0}
                />
              ) : (
                <span
                  className="portfolio-writing-cover-card"
                  dangerouslySetInnerHTML={{ __html: inlineSvg ?? '' }}
                />
              )}
            </button>
          ) : (
            <div
              className="portfolio-writing-article-cover is-card"
              aria-hidden
            />
          )}
          <header className="portfolio-writing-masthead">
            <h1 className="portfolio-writing-article-title">{dialogName}</h1>
            <Divider
              variant="detail"
              className="portfolio-writing-article-rule"
            />
            <div className="portfolio-writing-article-meta">
              {dateline && datelineIso ? (
                <time
                  className="portfolio-writing-dateline"
                  dateTime={datelineIso}
                >
                  {dateline}
                </time>
              ) : null}
              <p className="portfolio-writing-byline">
                {writingShelfHref ? (
                  <AccountPlaceLink
                    href={writingShelfHref}
                    shelfFace={{
                      titleLabel: authorName,
                      avatarUrl: authorProfile?.avatarUrl ?? null,
                    }}
                  >
                    {kindLabel}
                  </AccountPlaceLink>
                ) : (
                  <span>{kindLabel}</span>
                )}
                {readLabel ? (
                  <>
                    <span className="portfolio-writing-byline-sep" aria-hidden>
                      ·
                    </span>
                    <span>{readLabel}</span>
                  </>
                ) : null}
              </p>
            </div>
          </header>
        </div>
        {authorId ? (
          <div className="portfolio-writing-article-author">
            <MediaFaceIdentity
              accountId={authorId}
              profileName={authorName}
              avatarUrl={authorProfile?.avatarUrl ?? null}
            />
            {showAuthorStand ? (
              <MediaFaceStandButton
                accountId={authorId}
                name={authorName}
                avatarUrl={authorProfile?.avatarUrl ?? null}
                className="portfolio-writing-article-stand"
              />
            ) : null}
          </div>
        ) : null}
        {hasWriting ? (
          <CollectionWritingReader
            collectionId={collectionId}
            accountId={accountId}
            readables={readables}
            bookPdf={bookPdf}
            writingFormat={writingFormat}
            textAlign={textAlign}
            canRead={canRead}
            lockedHint={lockedHint}
            immersive
            gestures={false}
            onChromeTap={onChromeTap}
            workTitle={workTitle || null}
          />
        ) : hydrateSettled ? (
          <p className="scarce-feed-medium-empty">
            Writing unavailable for this Drop.
          </p>
        ) : null}
      </article>
      {(rasterCover || inlineSvg) && coverOpen ? (
        <DropArtOverlay
          open={coverOpen}
          src={rasterCover ?? undefined}
          svg={inlineSvg && !rasterCover ? inlineSvg : null}
          label={dialogName}
          onClose={() => setCoverOpen(false)}
        />
      ) : null}
    </>
  );
}

function absoluteBookUrl(path: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return new URL(path, window.location.origin).toString();
  } catch {
    return '';
  }
}

/** Header share. Sends this book's page, including `t` when a copy is known. */
function BookReaderShareAction({
  open,
  title,
  path,
}: {
  open: boolean;
  title: string;
  path: string;
}) {
  const { setTxResult } = useAppTransactionFeedback();
  const [copied, setCopied] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (!open) setCopied(false);
  }
  const name = title.trim() || 'this book';

  return (
    <OsIconAction
      ariaLabel={copied ? 'Link copied' : 'Share this book'}
      title={copied ? 'Link copied' : 'Share'}
      onClick={() => {
        const url = absoluteBookUrl(path);
        if (!url) return;
        void (async () => {
          const result = await shareUrl({
            url,
            title: title.trim() || 'Book',
            text: `Read “${name}” on OnSocial`,
          });
          if (result === 'copied') {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
            return;
          }
          if (result === 'failed') {
            setTxResult({
              type: 'error',
              msg: 'Couldn’t share this book.',
            });
          }
        })();
      }}
    >
      {copied ? <CheckIcon aria-hidden /> : <ShareIcon aria-hidden />}
    </OsIconAction>
  );
}

/**
 * Writing reader — OS phone-card page scroll (body scroller, not a nested
 * text viewport). Jacket sticks at the top; post icons use the OS screen
 * footer so they sit above the summon dock and lift with reply/compose.
 * Scroll-down only tucks the jacket + dock.
 */
export function WritingReadSheet({
  open,
  onClose,
  onClosed,
  title,
  cover = null,
  coverSvg = null,
  collectionId,
  tokenId = null,
  accountId = null,
  creatorId = null,
  readables: readablesProp,
  bookPdf: bookPdfProp = null,
  writingFormat: writingFormatProp = null,
  textAlign: textAlignProp = null,
  publishedAt = null,
  canRead = true,
  lockedHint = '',
  footer = null,
  threadOpen = false,
  onDismissThread,
  pane = null,
  sourcePostPath = null,
  parked = false,
  yielded = false,
  layerId = null,
  onReadThread = null,
  onClickCapture,
}: {
  open: boolean;
  onClose: () => void;
  /** After the exit slide — parents drop the tree (overlay-idle). */
  onClosed?: () => void;
  title: string;
  cover?: string | null;
  coverSvg?: string | null;
  collectionId: string;
  /** When set, the share link names this copy (`?t=`). */
  tokenId?: string | null;
  accountId?: string | null;
  creatorId?: string | null;
  readables: ScarceReadableMedia[];
  bookPdf?: ScarceReadableMedia | null;
  writingFormat?: WritingReleaseFormat | null;
  textAlign?: 'left' | 'center' | 'justify' | null;
  /** Drop created time. Drives the date above Book / Issue. */
  publishedAt?: number | null;
  /** Writing is public. A caller passes false only to show `lockedHint`. */
  canRead?: boolean;
  lockedHint?: string;
  /**
   * Feed passes post chrome. Drop / Collectibles omit it — we fill the same
   * ArticleReadFooter once the source essay is known, with in-place Reply.
   */
  footer?: ReactNode;
  /**
   * Reply drawer. Feed can own these; Drop / Collectibles leave them unset
   * and this sheet opens the same face thread over the essay.
   */
  threadOpen?: boolean;
  onDismissThread?: () => void;
  pane?: ReactNode;
  sourcePostPath?: string | null;
  /** Covered by a place above, or a profile hop. Stay mounted. */
  parked?: boolean;
  /** Profile hop — leave paint so the App Router page shows through. */
  yielded?: boolean;
  /** Place-stack id when this sheet owns Reply — dock Back stays live. */
  layerId?: string | null;
  onReadThread?: ((id: string, open: boolean) => void) | null;
  /** Profile and other in-app links inside the page. */
  onClickCapture?: (event: MouseEvent<HTMLElement>) => void;
}) {
  const faceZ = postLayerOverlayZ(usePostLayerOwnerZ()).face;
  const { isConnected, connect, isLoading } = useAppWallet();
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const [wasOpen, setWasOpen] = useState(open);
  const [hydratedReadables, setHydratedReadables] = useState<
    ScarceReadableMedia[]
  >([]);
  const [hydratedBookPdf, setHydratedBookPdf] =
    useState<ScarceReadableMedia | null>(null);
  const [hydratedWritingFormat, setHydratedWritingFormat] =
    useState<WritingReleaseFormat | null>(null);
  const [hydratedTextAlign, setHydratedTextAlign] = useState<
    'left' | 'center' | 'justify' | null
  >(null);
  const [hydrateSettled, setHydrateSettled] = useState(false);
  const [hydratedPublishedAt, setHydratedPublishedAt] = useState<number | null>(
    null
  );
  const [hydratedCreatorId, setHydratedCreatorId] = useState<string | null>(
    null
  );
  const [hydratedSourcePostPath, setHydratedSourcePostPath] = useState<
    string | null
  >(null);
  const [essay, setEssay] = useState<PostRow | null>(
    () => peekDropRead(collectionId)?.essay ?? null
  );
  /** Drop / Collectibles reply when the caller did not pass a pane. */
  const [localThreadOpen, setLocalThreadOpen] = useState(false);
  const ownsLocalThread = pane == null && onDismissThread == null;
  const replyOpen = ownsLocalThread ? localThreadOpen : threadOpen;
  const dismissReply = ownsLocalThread
    ? () => setLocalThreadOpen(false)
    : onDismissThread;
  usePublishReadThread(
    layerId ?? '',
    Boolean(ownsLocalThread && layerId && open && localThreadOpen),
    onReadThread ?? noopReadThread
  );

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setHydratedReadables([]);
      setHydratedBookPdf(null);
      setHydratedWritingFormat(null);
      setHydratedTextAlign(null);
      setHydrateSettled(false);
      setHydratedPublishedAt(null);
      setHydratedCreatorId(null);
      setHydratedSourcePostPath(null);
      setEssay(peekDropRead(collectionId)?.essay ?? null);
      setLocalThreadOpen(false);
    }
  }

  const shelfAuthorId = creatorId?.trim() || hydratedCreatorId || '';
  const shelfSourcePostPath = sourcePostPath ?? hydratedSourcePostPath;

  const readables =
    readablesProp.length > 0 ? readablesProp : hydratedReadables;
  const bookPdf = bookPdfProp ?? hydratedBookPdf;
  const writingFormat = writingFormatProp ?? hydratedWritingFormat;
  const textAlign = textAlignProp ?? hydratedTextAlign;

  useEffect(() => {
    if (!open || footer != null) return;
    const path = shelfSourcePostPath?.trim() || null;
    if (!path) return;
    const peeked = peekDropRead(collectionId)?.essay ?? null;
    if (peeked) {
      setEssay(peeked);
      return;
    }
    let cancelled = false;
    void prefetchDropRead({
      collectionId,
      meta: {
        writingFormat: writingFormat ?? null,
        sourcePostPath: path,
      },
    }).then((ahead) => {
      if (cancelled || !ahead.essay) return;
      setEssay(ahead.essay);
    });
    return () => {
      cancelled = true;
    };
  }, [open, footer, collectionId, shelfSourcePostPath, writingFormat]);

  useEffect(() => {
    if (!open) return;
    if (readablesProp.length > 0 || bookPdfProp) {
      setHydrateSettled(true);
      return;
    }
    const id = collectionId.trim();
    if (!id) {
      setHydrateSettled(true);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const rows = await createReadOnlyOnSocialClient()
          .query.scarces.collectionsCurrentByIds([id])
          .catch(() => []);
        if (cancelled) return;
        const view = rows[0] ? collectionCurrentRowToView(rows[0]) : null;
        if (!view) return;
        if (view.creatorId?.trim()) {
          setHydratedCreatorId(view.creatorId.trim());
        }
        if (view.sourcePostPath?.trim()) {
          setHydratedSourcePostPath(view.sourcePostPath.trim());
        }
        const hydrated = await hydrateWritingManifest(view);
        if (cancelled) return;
        if (hydrated.readables.length > 0) {
          setHydratedReadables(hydrated.readables);
        }
        if (hydrated.bookPdf) setHydratedBookPdf(hydrated.bookPdf);
        if (hydrated.writingFormat) {
          setHydratedWritingFormat(hydrated.writingFormat);
        }
        setHydratedTextAlign(hydrated.textAlign ?? null);
        if (view.createdAtMs > 0) setHydratedPublishedAt(view.createdAtMs);
      } catch {
        /* settled empty below */
      } finally {
        if (!cancelled) setHydrateSettled(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, collectionId, readablesProp.length, bookPdfProp?.cid]);

  const writePinned = useWriteDockPinned();
  const dropSheetOpen = useOsDropSheetOpen();
  const { chromeQuiet, progress, wakeFooter, onChromeTap } =
    useArticleReadChrome(scrollRootRef, open, writePinned);
  const quiet = chromeQuiet && !writePinned;

  // Soft drop owns Mint/Back — do not tuck the pill under a quiet Read face.
  useRegisterImmersiveChromeQuiet(open && quiet && !dropSheetOpen);

  const dialogName =
    visibleWorkTitle(title) || readables[0]?.title?.trim() || 'Writing';
  const sharePath = bookReaderSharePath(collectionId, tokenId);
  const issuedAt =
    (publishedAt && publishedAt > 0 ? publishedAt : null) ??
    hydratedPublishedAt;
  const connectLocked = !canRead && !isConnected;
  const articleFooter =
    footer == null && essay && !connectLocked ? (
      <ArticleReadFooter
        post={essay}
        onReply={ownsLocalThread ? () => setLocalThreadOpen(true) : undefined}
      />
    ) : null;
  const postFooter = footer != null && !connectLocked ? footer : articleFooter;
  const connectFooter = connectLocked ? (
    <OsSheetFooter>
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction
          type="button"
          variant="primary"
          ready={!isLoading}
          pending={isLoading}
          pendingLabel="Connecting…"
          disabled={isLoading}
          onClick={() => void connect()}
        >
          Connect
        </OsSheetAction>
      </OsSheetActions>
    </OsSheetFooter>
  ) : null;
  const resolvedFooter = connectFooter ?? postFooter;
  const showWakeFooter = Boolean(resolvedFooter) && wakeFooter && !writePinned;
  const replyPane =
    pane ??
    (ownsLocalThread && essay ? (
      <FeedFaceThreadPane
        open={replyOpen}
        onDismiss={() => setLocalThreadOpen(false)}
        author={essay.accountId}
        postId={essay.postId}
        initialRoot={essay}
      />
    ) : null);
  const beforeClose = useCallback(() => {
    if (replyOpen) {
      dismissReply?.();
      return false;
    }
    return true;
  }, [dismissReply, replyOpen]);
  const readerCatchUp = useArticleReaderCatchUp({
    post: essay,
    open: open && !connectLocked,
  });

  return (
    <OsSlideOverScreen
      open={open}
      yielded={yielded}
      onClose={onClose}
      onBeforeClose={beforeClose}
      onClosed={onClosed}
      title={dialogName}
      heading={<></>}
      immersiveHeader
      closeAriaLabel="Back from article"
      closeIcon={<ChevronLeftIcon className="glass-sheet-close-icon" />}
      actions={
        <>
          {readerCatchUp.chip}
          {sharePath ? (
            <BookReaderShareAction
              open={open}
              title={dialogName}
              path={sharePath}
            />
          ) : null}
        </>
      }
      zIndex={faceZ}
      keepDock={parked || writePinned || replyOpen || dropSheetOpen}
      scrollRootRef={scrollRootRef}
      className={`${ARTICLE_READ_CLASS}${quiet ? ' is-chrome-quiet' : ''}${
        showWakeFooter ? ' is-wake-footer' : ''
      }${connectLocked ? ' is-connect-locked' : ''}${
        replyOpen ? ' feed-face-thread' : ''
      }`}
      contentClassName="feed-article-slide-body"
      footer={
        onClickCapture && resolvedFooter ? (
          <div style={{ display: 'contents' }} onClickCapture={onClickCapture}>
            {resolvedFooter}
          </div>
        ) : (
          resolvedFooter
        )
      }
      pane={replyPane}
    >
      {readerCatchUp.panel}
      <ArticleReadProgress progress={progress} />
      <div className="feed-article-read" onClickCapture={onClickCapture}>
        <WritingReadDocument
          open={open}
          title={title}
          cover={cover}
          coverSvg={coverSvg}
          collectionId={collectionId}
          accountId={accountId}
          creatorId={shelfAuthorId || creatorId}
          readables={readables}
          bookPdf={bookPdf}
          writingFormat={writingFormat}
          textAlign={textAlign}
          publishedAt={issuedAt}
          canRead={canRead}
          lockedHint={lockedHint}
          hydrateSettled={hydrateSettled}
          onChromeTap={onChromeTap}
          sourcePostPath={shelfSourcePostPath}
        />
      </div>
    </OsSlideOverScreen>
  );
}
