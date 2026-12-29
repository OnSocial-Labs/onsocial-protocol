'use client';

import { useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { RepeatIcon } from '@onsocial/ui';
import { OsTextFold } from '@/components/ui/os-text-fold';
import { PostLinkSeat } from '@/features/home/post-link-seat';
import {
  postTextWithoutPrimaryLink,
  primaryPostLink,
} from '@/features/home/post-primary-link';
import { PostRichText } from '@/features/home/post-rich-text';
import { articleTeaseSource } from '@/lib/article-post-payload';
import { portfolioPath } from '@/lib/overlay-routes';
import {
  postFeedBodyOverflows,
  postFeedClosedLines,
  postFeedPreviewLimit,
  postPreviewNeedsExpand,
} from '@/lib/post-display';
import {
  formatPostRelationTarget,
  type PostRelationContext,
} from '@/lib/post-relation';

function PostCardRelationLine({
  relationContext,
  relationTargetProfileName,
}: {
  relationContext: PostRelationContext;
  relationTargetProfileName?: string | null;
}) {
  if (relationContext.kind === 'repost') {
    return (
      <span className="post-card-relation">
        <RepeatIcon className="post-card-relation-icon" aria-hidden />
        {relationContext.label}
      </span>
    );
  }

  const target = formatPostRelationTarget(
    relationContext.handle,
    relationTargetProfileName
  );

  return (
    <span className="post-card-relation">
      {relationContext.verb}{' '}
      <Link
        href={portfolioPath(relationContext.handle)}
        className="os-mention post-card-relation-target"
        scroll={false}
        onClick={(event) => {
          event.stopPropagation();
        }}
      >
        {target.name ? (
          <>
            <span className="post-card-relation-name">{target.name}</span>{' '}
            <span className="post-card-relation-handle">@{target.handle}</span>
          </>
        ) : (
          <span className="post-card-relation-handle">@{target.handle}</span>
        )}
      </Link>
    </span>
  );
}

export function PostCardBody({
  relationContext,
  relationTargetProfileName,
  text,
  hideText = false,
  hasMedia = false,
  /** Photo, drop, or article already owns the card — keep the host chip. */
  compactLink = false,
  hideLinkPreview = false,
  /** Thread focus / detail — open unfolded, with Show less to fold it back. */
  startExpanded = false,
  articleTitle = null,
  articleHref = null,
  onReadArticle = null,
  onArticleHrefClick = null,
  onArticleHrefNavigate = null,
}: {
  relationContext: PostRelationContext | null;
  relationTargetProfileName?: string | null;
  text: string;
  /** When the poll card already shows the question, skip duplicate body text. */
  hideText?: boolean;
  hasMedia?: boolean;
  compactLink?: boolean;
  hideLinkPreview?: boolean;
  startExpanded?: boolean;
  articleTitle?: string | null;
  articleHref?: string | null;
  /** Feed overlay reader — preferred over hard-nav when set. */
  onReadArticle?: (() => void) | null;
  onArticleHrefClick?: ((event: MouseEvent<HTMLAnchorElement>) => void) | null;
  onArticleHrefNavigate?: ((event: { preventDefault(): void }) => void) | null;
}) {
  const isArticle = Boolean(articleTitle && articleHref);
  const articleSource = isArticle ? articleTeaseSource(text) : '';
  const compactSeat = compactLink || hasMedia || isArticle || hideLinkPreview;
  const primaryLink =
    !hideText && (isArticle ? articleSource : text).trim()
      ? primaryPostLink(isArticle ? articleSource : text)
      : null;
  /** Card is the destination — keep the first URL off the body. */
  const hidePrimaryInBody = Boolean(primaryLink) && !compactSeat;
  const tease = hidePrimaryInBody
    ? postTextWithoutPrimaryLink(isArticle ? articleSource : text)
    : isArticle
      ? articleSource
      : text;
  const [expanded, setExpanded] = useState(startExpanded);
  const [bodyOverflows, setBodyOverflows] = useState(() =>
    postFeedBodyOverflows(tease, hasMedia)
  );
  const previewLimit = postFeedPreviewLimit(hasMedia);
  /** Photo posts peek shorter. The full text stays mounted; the clip folds it. */
  const closedLines = postFeedClosedLines(hasMedia);
  const foldBody = !isArticle && !hideText && tease.trim().length > 0;
  const showArticleRead =
    isArticle &&
    (Boolean(articleHref) || Boolean(onReadArticle)) &&
    (postPreviewNeedsExpand(text, previewLimit) || Boolean(articleTitle));

  const readControl =
    showArticleRead && onReadArticle ? (
      <button
        type="button"
        className="post-card-show-more post-card-read-more post-card-show-more--slot"
        aria-label="Read more"
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onReadArticle();
        }}
      >
        Read more
      </button>
    ) : showArticleRead && articleHref ? (
      <Link
        href={articleHref}
        className="post-card-show-more post-card-read-more post-card-show-more--slot"
        aria-label="Read more"
        scroll={false}
        prefetch={false}
        onClick={(event) => {
          event.stopPropagation();
          onArticleHrefClick?.(event);
        }}
        onNavigate={onArticleHrefNavigate ?? undefined}
      >
        Read more
      </Link>
    ) : null;
  const foldClosed = foldBody && bodyOverflows && !expanded;

  return (
    <>
      {relationContext ? (
        <PostCardRelationLine
          relationContext={relationContext}
          relationTargetProfileName={relationTargetProfileName}
        />
      ) : null}
      {articleTitle ? (
        <p className="post-card-article-title">{articleTitle}</p>
      ) : null}
      {!hideText && tease.trim() ? (
        <div
          className={`post-card-body-block${foldClosed ? ' is-fold-closed' : ''}`}
          onClick={
            foldClosed
              ? (event) => {
                  const target = event.target;
                  if (
                    target instanceof Element &&
                    target.closest(
                      'a, button, .os-hashtag, .os-mention, .os-ticker, .os-link'
                    )
                  ) {
                    return;
                  }
                  event.preventDefault();
                  event.stopPropagation();
                  setExpanded(true);
                }
              : undefined
          }
        >
          {foldBody ? (
            <OsTextFold
              open={expanded}
              closedLines={closedLines}
              capped
              contentKey={tease}
              onOverflow={setBodyOverflows}
            >
              <p className="post-card-body">
                {foldClosed ? (
                  <button
                    type="button"
                    className="post-card-show-more post-card-show-more--slot"
                    aria-expanded={false}
                    aria-label="Show more"
                    onClick={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      setExpanded(true);
                    }}
                  >
                    Show more
                  </button>
                ) : null}
                <PostRichText text={tease} />
              </p>
            </OsTextFold>
          ) : isArticle ? (
            <div className="post-card-article-clamp">
              <p className="post-card-body">
                {readControl}
                <PostRichText text={tease} inlineMarks />
              </p>
            </div>
          ) : (
            <p className="post-card-body">
              <PostRichText text={tease} />
            </p>
          )}
          {foldBody && bodyOverflows && expanded ? (
            <button
              type="button"
              className="post-card-show-more"
              aria-expanded
              aria-label="Show less"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                setExpanded(false);
              }}
            >
              Show less
            </button>
          ) : null}
        </div>
      ) : readControl ? (
        <div className="post-card-body-block">{readControl}</div>
      ) : null}
      {primaryLink ? (
        <PostLinkSeat
          key={primaryLink.href}
          href={primaryLink.href}
          compact={compactSeat}
        />
      ) : null}
    </>
  );
}
