'use client';

import { useMemo, useState, type MouseEvent, type Ref } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { indexerTimestampMs, type PostRow } from '@onsocial/sdk';
import {
  ActionDrawer,
  BookmarkFillIcon,
  BookmarkIcon,
  CheckIcon,
  CopyIcon,
  Divider,
  HeartFillIcon,
  HeartIcon,
  MessageRoundIcon,
  ShareIcon,
  type ActionDrawerItem,
} from '@onsocial/ui';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { postLayerOverlayZ } from '@/lib/sheet-z';
import { PostLikesSheet } from '@/components/panels/post-likes-sheet';
import { RollingNumber } from '@/components/ui/rolling-number';
import { PortfolioBioBlocks } from '@/components/portfolio/portfolio-bio-blocks';
import {
  PortfolioWritingCover,
  previewWritingCoverSvg,
} from '@/components/portfolio/portfolio-writing-cover';
import { DropArtOverlay } from '@/features/scarces/drop-artwork-preview';
import { useOsInAppHrefs } from '@/components/providers/os-face-leave-provider';
import { AccountPlaceLink } from '@/components/portfolio/account-place-link';
import { MediaFaceIdentity } from '@/components/profile/media-face-identity';
import { MediaFaceStandButton } from '@/components/ui/media-face-stand-button';
import { accountIdsEqual } from '@/lib/account-match';
import { delegatedPostActorId } from '@/lib/delegated-post-actor';
import { PostActorAttribution } from '@/components/portfolio/post-actor-attribution';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  formatWritingLikeLabel,
  formatWritingReadLabel,
  parseArticleSnapshot,
  resolveArticleCover,
} from '@/lib/article-post-payload';
import type { WritingArticleCoverHint } from '@/lib/hydrate-writing-article-covers';
import {
  isWritingShelfPath,
  portfolioFromEssayPath,
  writingArticlePath,
  writingShelfHrefKeepingOpener,
  writingShelfOpenerHref,
} from '@/lib/overlay-routes';
import {
  formatWritingShelfTimestamp,
  parsePostText,
  postKey,
  postTimestampIso,
} from '@/lib/post-display';
import { useEssayReturnSearch } from '@/hooks/use-essay-return-search';
import { displayName } from '@/lib/profile-display';
import { personalPostPath } from '@/lib/post-routes';
import { shareUrl } from '@/lib/share-url';
import {
  EMPTY_POST_ENGAGEMENT,
  engagementCountSeatClass,
  usePostEngagement,
} from '@/hooks/use-post-engagement';
import { WritingMoreByAuthor } from '@/components/portfolio/writing-more-by-author';

export type PortfolioWritingArticlePanelProps = {
  accountId: string;
  titleLabel: string;
  avatarUrl?: string | null;
  post: PostRow;
  coverHint?: WritingArticleCoverHint | null;
  /** Like / save / thread / share after the essay. Off when a footer owns them. */
  showActions?: boolean;
  /** Author face + name row. Off when the jacket mast already shows them. */
  showAuthor?: boolean;
  /**
   * Writing permalink only. Quiet `Signed by @actor` beside the author row
   * when a delegate signed under this account. Overlay readers leave this off.
   */
  showActorAttribution?: boolean;
  /** Optional page title node (unused by quiet article chrome). */
  titleRef?: Ref<HTMLHeadingElement>;
  /**
   * This author's shelf is already open under the reader.
   * Writing closes back onto that list instead of pushing another one.
   */
  onReturnToShelf?: () => void;
  /**
   * This author's articles, newest first. Pass the shelf list (including
   * empty) so the reader does not fetch again. Omit on the feed.
   */
  articles?: readonly PostRow[];
  coverHints?: Record<string, WritingArticleCoverHint>;
  /** Shelf reader swaps the open piece instead of leaving the list. */
  onOpenArticle?: (post: PostRow) => void;
};

export function PortfolioWritingArticleActions({
  post,
  className,
  onReply,
  shareExtras,
  sharePath,
}: {
  post: PostRow;
  className?: string;
  /** Feed — pin the write dock. Omit to open the thread. */
  onReply?: () => void;
  /** Feed — quote / repost / amplify live in Share. */
  shareExtras?: ActionDrawerItem[];
  /**
   * Book / held-copy path (e.g. `/collection/id?t=`). When set, footer Share
   * sends this URL instead of the essay permalink — keeps Share out of the header.
   */
  sharePath?: string | null;
}) {
  const actionZ = postLayerOverlayZ(usePostLayerOwnerZ()).sheet;
  const article = parseArticleSnapshot(post.value);
  const articleHref = writingArticlePath(post.accountId, post.postId);
  const {
    engagement,
    toggleSave,
    toggleReaction,
    isSavePending,
    isReactionPending,
  } = usePostEngagement([post]);
  const { setTxResult } = useAppTransactionFeedback();
  const row = engagement[postKey(post)] ?? EMPTY_POST_ENGAGEMENT;
  const saved = row.viewerSaved;
  const liked = row.viewerReacted;
  const likeCount = row.reactionCount;
  const reactionCountsReady = row.reactionCountReady;
  const likeLabel = reactionCountsReady
    ? formatWritingLikeLabel(likeCount)
    : null;
  const savePending = isSavePending(post);
  const likePending = isReactionPending(post);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [likesOpen, setLikesOpen] = useState(false);
  const { accountId: viewerAccountId } = useAppWallet();
  const viewerColourReady = !viewerAccountId || row.viewerFlagsReady;
  const likeLocked = likePending || !viewerColourReady;
  const saveLocked = savePending || !viewerColourReady;
  const extras = shareExtras ?? [];

  const shareArticle = () => {
    const bookPath = sharePath?.trim();
    const url = bookPath
      ? absoluteArticleUrl(bookPath)
      : absoluteArticleUrl(articleHref);
    if (!url) return;
    const label = article?.title ?? (bookPath ? 'this book' : 'this article');
    void (async () => {
      const result = await shareUrl({
        url,
        title: article?.title ?? (bookPath ? 'Book' : 'Article'),
        text: `Read “${label}” on OnSocial`,
      });
      if (result === 'copied') {
        setShareCopied(true);
        window.setTimeout(() => setShareCopied(false), 1600);
        return;
      }
      if (result === 'failed') {
        setTxResult({
          type: 'error',
          msg: bookPath
            ? 'Could not share this book.'
            : 'Could not share this article.',
        });
      }
    })();
  };

  return (
    <div
      className={`portfolio-writing-article-actions${className ? ` ${className}` : ''}`}
    >
      <span
        className={`portfolio-writing-article-like${liked ? ' is-active' : ''}`}
      >
        <button
          type="button"
          className={`portfolio-writing-article-action os-confirm-icon${
            liked ? ' is-active' : ''
          }${
            likePending
              ? ' is-pending'
              : !viewerColourReady
                ? ' is-viewer-loading'
                : ''
          }`}
          disabled={likeLocked}
          aria-pressed={liked}
          aria-label={
            !viewerColourReady
              ? 'Loading your reaction'
              : liked
                ? 'Remove your like'
                : 'Like this article'
          }
          title={!viewerColourReady ? 'Loading' : liked ? 'Liked' : 'Like'}
          onClick={() => {
            if (likeLocked) return;
            void toggleReaction(post);
          }}
        >
          {liked ? (
            <HeartFillIcon className="portfolio-writing-article-action-icon" />
          ) : (
            <HeartIcon className="portfolio-writing-article-action-icon" />
          )}
        </button>
        <button
          type="button"
          className={`portfolio-writing-article-like-count${engagementCountSeatClass(
            likeCount,
            reactionCountsReady
          )}`}
          aria-label={likeLabel ? `View who liked — ${likeLabel}` : undefined}
          aria-hidden={likeLabel ? undefined : true}
          tabIndex={likeLabel ? undefined : -1}
          onClick={() => {
            if (!likeLabel) return;
            setLikesOpen(true);
          }}
        >
          <RollingNumber value={likeCount} rollSignal={row.reactionRoll} />
        </button>
      </span>
      <button
        type="button"
        className={`portfolio-writing-article-action os-confirm-icon${
          saved ? ' is-active' : ''
        }${
          savePending
            ? ' is-pending'
            : !viewerColourReady
              ? ' is-viewer-loading'
              : ''
        }`}
        disabled={saveLocked}
        aria-pressed={saved}
        aria-label={
          !viewerColourReady
            ? 'Loading save state'
            : saved
              ? 'Remove from saved'
              : 'Save this article'
        }
        title={!viewerColourReady ? 'Loading' : saved ? 'Saved' : 'Save'}
        onClick={() => {
          if (saveLocked) return;
          void toggleSave(post);
        }}
      >
        {saved ? (
          <BookmarkFillIcon className="portfolio-writing-article-action-icon" />
        ) : (
          <BookmarkIcon className="portfolio-writing-article-action-icon" />
        )}
      </button>
      {onReply ? (
        <button
          type="button"
          className="portfolio-writing-article-action"
          aria-label="Reply"
          title="Reply"
          onClick={onReply}
        >
          <MessageRoundIcon className="portfolio-writing-article-action-icon" />
        </button>
      ) : (
        <Link
          href={personalPostPath(post.accountId, post.postId)}
          className="portfolio-writing-article-action"
          scroll={false}
          prefetch={false}
          aria-label="Reply"
          title="Reply"
        >
          <MessageRoundIcon className="portfolio-writing-article-action-icon" />
        </Link>
      )}
      <button
        type="button"
        className={`portfolio-writing-article-action${
          shareCopied ? ' is-copied' : ''
        }`}
        aria-label={shareCopied ? 'Link copied' : 'Share this article'}
        title={shareCopied ? 'Link copied' : 'Share'}
        onClick={() => {
          if (extras.length > 0) {
            setShareOpen(true);
            return;
          }
          shareArticle();
        }}
      >
        {shareCopied ? (
          <CheckIcon className="portfolio-writing-article-action-icon" />
        ) : (
          <ShareIcon className="portfolio-writing-article-action-icon" />
        )}
      </button>
      {extras.length > 0 ? (
        <ActionDrawer
          open={shareOpen}
          onClose={() => setShareOpen(false)}
          label="Share"
          zIndex={actionZ}
          items={[
            {
              id: 'copy',
              label: shareCopied ? 'Link copied' : 'Copy link',
              leading: (
                <CopyIcon className="os-action-drawer-icon" aria-hidden />
              ),
              onSelect: () => {
                setShareOpen(false);
                shareArticle();
              },
            },
            ...extras.map((item) => ({
              ...item,
              onSelect: () => {
                setShareOpen(false);
                item.onSelect?.();
              },
            })),
          ]}
        />
      ) : null}
      <PostLikesSheet
        open={likesOpen}
        onClose={() => setLikesOpen(false)}
        postOwner={post.accountId}
        postId={post.postId}
        groupId={post.groupId}
        likeCount={likeCount}
        title={article?.title}
        viewerAccountId={viewerAccountId}
        viewerLiked={liked}
      />
    </div>
  );
}

function absoluteArticleUrl(href: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return new URL(href, window.location.origin).toString();
  } catch {
    return null;
  }
}

/**
 * Footer Share for a book / held-copy path when the essay post is not loaded
 * yet (chapter Read from Collectibles). Same control as the writing row.
 */
export function WritingReaderShareButton({
  path,
  title,
}: {
  path: string;
  title?: string;
}) {
  const { setTxResult } = useAppTransactionFeedback();
  const [shareCopied, setShareCopied] = useState(false);
  const name = title?.trim() || 'this book';

  return (
    <button
      type="button"
      className={`portfolio-writing-article-action${
        shareCopied ? ' is-copied' : ''
      }`}
      aria-label={shareCopied ? 'Link copied' : 'Share this article'}
      title={shareCopied ? 'Link copied' : 'Share'}
      onClick={() => {
        const url = absoluteArticleUrl(path);
        if (!url) return;
        void (async () => {
          const result = await shareUrl({
            url,
            title: title?.trim() || 'Book',
            text: `Read “${name}” on OnSocial`,
          });
          if (result === 'copied') {
            setShareCopied(true);
            window.setTimeout(() => setShareCopied(false), 1600);
            return;
          }
          if (result === 'failed') {
            setTxResult({
              type: 'error',
              msg: 'Could not share this book.',
            });
          }
        })();
      }}
    >
      {shareCopied ? (
        <CheckIcon className="portfolio-writing-article-action-icon" />
      ) : (
        <ShareIcon className="portfolio-writing-article-action-icon" />
      )}
    </button>
  );
}

export function PortfolioWritingArticlePanel({
  accountId,
  titleLabel,
  avatarUrl = null,
  post,
  coverHint = null,
  showActions = true,
  showAuthor = true,
  showActorAttribution = false,
  titleRef,
  onReturnToShelf,
  articles,
  coverHints,
  onOpenArticle,
}: PortfolioWritingArticlePanelProps) {
  const article = parseArticleSnapshot(post.value);
  const cover = resolveArticleCover({
    value: post.value,
    scarceMediaUrl: coverHint?.mediaUrl,
    scarceCardBg: coverHint?.cardBg,
  });
  const body = parsePostText(post.value);
  const authorName = displayName(post.accountId, titleLabel);
  const pathname = usePathname();
  const returnSearch = useEssayReturnSearch();
  const trail = useOsInAppHrefs();
  const authorHref = portfolioFromEssayPath(
    post.accountId,
    post.postId,
    pathname
  );
  const writingHref = writingShelfHrefKeepingOpener({
    accountId,
    postId: post.postId,
    pathname: pathname ?? '',
    search: returnSearch,
    openerHref: writingShelfOpenerHref(trail(), accountId),
  });
  const onShelf = isWritingShelfPath(accountId, pathname);
  const onWritingClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      event.button !== 0
    ) {
      return;
    }
    if (!onShelf) return;
    event.preventDefault();
    onReturnToShelf?.();
  };
  const { accountId: viewerAccountId } = useAppWallet();
  const [coverOpen, setCoverOpen] = useState(false);
  const readLabel = formatWritingReadLabel(body);
  const issuedAt = indexerTimestampMs(post.blockTimestamp);
  const dateline = formatWritingShelfTimestamp(post.blockTimestamp);
  const datelineIso = postTimestampIso(post.blockTimestamp);
  const articleTitle = article?.title ?? '';
  const delegateActorId = showActorAttribution
    ? delegatedPostActorId(post.actorId, post.accountId)
    : null;
  const coverSvg = useMemo(() => {
    if (!articleTitle || cover.coverUrl) return null;
    return previewWritingCoverSvg({
      title: articleTitle,
      accountId: post.accountId,
      displayName: authorName,
      avatarUrl,
      postId: post.postId,
      issuedAt,
      cardBg: cover.cardBg,
      format: cover.format,
      markShape: cover.markShape,
      markColor: cover.markColor,
    });
  }, [
    articleTitle,
    authorName,
    avatarUrl,
    cover.cardBg,
    cover.coverUrl,
    cover.format,
    cover.markColor,
    cover.markShape,
    issuedAt,
    post.accountId,
    post.postId,
  ]);

  if (!article) return null;

  return (
    <article className="portfolio-writing portfolio-writing-article">
      {/*
       * About spread: pinned cover is the print, masthead is the type
       * column — title, rule, "Writing", then the author line.
       */}
      <div className="portfolio-writing-article-spread">
        <button
          type="button"
          className={`portfolio-writing-article-cover${
            cover.coverUrl ? ' is-photo' : ' is-card'
          }`}
          aria-label="View cover"
          onClick={() => setCoverOpen(true)}
        >
          <PortfolioWritingCover
            variant="article"
            title={article.title}
            coverUrl={cover.coverUrl}
            cardBg={cover.cardBg}
            format={cover.format}
            markShape={cover.markShape}
            markColor={cover.markColor}
            accountId={post.accountId}
            displayName={authorName}
            avatarUrl={avatarUrl}
            postId={post.postId}
            issuedAt={issuedAt}
          />
        </button>

        <header className="portfolio-writing-masthead">
          <h1 ref={titleRef} className="portfolio-writing-article-title">
            {article.title}
          </h1>
          <Divider
            variant="detail"
            className="portfolio-writing-article-rule"
          />
          <div className="portfolio-writing-article-meta">
            {datelineIso ? (
              <time
                className="portfolio-writing-dateline"
                dateTime={datelineIso}
              >
                {dateline}
              </time>
            ) : null}
            <p className="portfolio-writing-byline">
              <AccountPlaceLink
                href={writingHref}
                onClick={onWritingClick}
                shelfFace={{
                  titleLabel: authorName,
                  avatarUrl: avatarUrl ?? null,
                }}
              >
                Writing
              </AccountPlaceLink>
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

      {showAuthor ? (
        <div className="portfolio-writing-article-author">
          <MediaFaceIdentity
            accountId={post.accountId}
            profileName={titleLabel}
            avatarUrl={avatarUrl}
            href={authorHref}
          />
          {!(
            viewerAccountId && accountIdsEqual(viewerAccountId, post.accountId)
          ) ? (
            <MediaFaceStandButton
              accountId={post.accountId}
              name={authorName}
              avatarUrl={avatarUrl}
              className="portfolio-writing-article-stand"
            />
          ) : null}
        </div>
      ) : null}

      {delegateActorId ? (
        <PostActorAttribution
          actorId={delegateActorId}
          className="portfolio-writing-article-actor"
        />
      ) : null}

      {body.trim() ? (
        <div
          className="portfolio-about-essay portfolio-about-rest portfolio-writing-essay"
          data-about-align={article.align}
        >
          <PortfolioBioBlocks text={body} />
        </div>
      ) : null}

      {showActions ? (
        <PortfolioWritingArticleActions post={post} className="is-afterword" />
      ) : null}

      <WritingMoreByAuthor
        accountId={post.accountId}
        name={authorName}
        avatarUrl={avatarUrl}
        postId={post.postId}
        articles={articles}
        coverHints={coverHints}
        onOpenArticle={onOpenArticle}
        onReturnToShelf={onReturnToShelf}
      />

      {coverOpen ? (
        <DropArtOverlay
          open={coverOpen}
          src={cover.coverUrl ?? undefined}
          svg={coverSvg}
          label={article.title}
          onClose={() => setCoverOpen(false)}
        />
      ) : null}
    </article>
  );
}
