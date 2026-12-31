'use client';

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { navigateAppHref } from '@/lib/profile-place-open';
import { indexerTimestampMs, type PostRow } from '@onsocial/sdk';
import type { PollTally } from '@/lib/poll-votes';
import {
  Divider,
  PlayFillIcon,
  IpfsBlurPreview,
  IpfsImg,
  ipfsImgVariantUrl,
  MessageRoundIcon,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { PortfolioWritingCover } from '@/components/portfolio/portfolio-writing-cover';
import { displayName } from '@/lib/profile-display';
import { FeedPhotoEnlargeScreen } from '@/features/home/feed-photo-enlarge-screen';
import {
  zoomOriginFromTile,
  type FeedPhotoZoomOrigin,
} from '@/features/home/feed-photo-zoom';
import type { ThreadSheetContext } from '@/lib/guild-thread-card-context';
import { portfolioPath } from '@/lib/overlay-routes';
import { parsePostContentLabels } from '@/lib/post-content-labels';
import {
  collageCellStyle,
  collageHero,
  formatMediaDuration,
  isRenderablePostAudioMime,
  isRenderablePostVideoMime,
  parsePostMedia,
  type PostMediaItem,
} from '@/lib/post-media';
import { formatPostTimestamp } from '@/lib/post-display';
import { isAppPostSheetHref } from '@/lib/post-routes';
import {
  PostMediaStrip,
  feedMediaVideoSettleHandlers,
  useFeedMediaResolveFallback,
  useFeedMediaResolved,
} from '@/features/home/post-media';
import { usePostVideoPlayback } from '@/hooks/use-post-list-video';
import { PostIdentityMeta } from '@/features/home/post-identity-meta';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { PostRichText } from '@/features/home/post-rich-text';
import { PostSensitiveGate } from '@/features/home/post-sensitive-gate';
import { PostLinkSeat } from '@/features/home/post-link-seat';
import { PostPollEmbedCard } from '@/features/home/post-poll-embed';
import {
  fetchPostLinkPreview,
  linkPreviewImageSrc,
  postLinkPreviewCache,
} from '@/features/home/post-link-preview';
import {
  quotedPostAttachment,
  quotedPostBodyText,
  quotedPostHasCompactThumb,
  quotedPostHasVisual,
  type QuotedPostAttachment,
} from '@/features/home/quoted-post-attachment';
import { autolinkDisplayHost } from '@/features/home/post-rich-segments';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import { useAppCacheKeys } from '@/hooks/use-app-cache-keys';
import { useSheetMounted } from '@/hooks/use-sheet-mounted';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import type { ScarcePlayableMedia } from '@/features/market/market-listings';
import { ScarceFeedMediumSheet } from '@/features/scarces/scarce-feed-medium-sheet';
import {
  ScarcePostPreview,
  postScarceAudio,
} from '@/features/scarces/scarce-post-preview';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';
import { useQuotedScarceEmbed } from '@/features/home/use-quoted-scarce-embed';

/**
 * Structure seat for a quote inset while `refPath` soft-fills. Matches the
 * live rail + head + body chassis so the row does not grow on paint.
 */
export function QuotedPostInsetPending(
  props: { post?: PostRow; compact?: boolean } = {}
) {
  const post = props.post;
  const compact = Boolean(props.compact);
  if (post) {
    const text = quotedPostBodyText(post);
    const name = displayName(post.accountId);
    const thumb =
      compact && quotedPostHasCompactThumb(quotedPostAttachment(post));
    return (
      <div className="post-card-quote-inset">
        <Divider orientation="vertical" variant="detail" />
        <div className="post-card-quote-inset-content">
          <span className="post-card-quote-inset-head">
            <span className="post-identity-name">{name}</span>
          </span>
          <div
            className={`post-card-quote-inset-body-row${thumb ? ' has-media' : ''}${compact ? '' : ' is-readable'}`}
          >
            {thumb ? (
              <span className="post-card-quote-thumb" aria-hidden />
            ) : null}
            <p className="post-card-quote-inset-body">{text}</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className={`post-card-quote-inset post-card-quote-inset--pending${compact ? '' : ' post-card-quote-inset--pending-readable'}`}
      aria-hidden
    >
      <Divider orientation="vertical" variant="detail" />
      <div className="post-card-quote-inset-content">
        <span className="post-card-quote-inset-head">
          <span className="standing-row-shimmer post-card-quote-inset-avatar-bone" />
          <span className="post-card-quote-inset-identity-bone">
            <span className="standing-row-shimmer post-row-skeleton-line" />
            <span className="standing-row-shimmer post-row-skeleton-line-sm" />
          </span>
        </span>
        <div className="post-card-quote-inset-body-row">
          <p className="post-card-quote-inset-body">
            <span className="standing-row-shimmer post-row-skeleton-line-body" />
          </p>
        </div>
      </div>
    </div>
  );
}

/** Settled-missing quote — quiet inset, same rail as a live quote. */
export function QuotedPostInsetDeleted() {
  return (
    <div className="post-card-quote-inset post-card-quote-inset--deleted">
      <Divider orientation="vertical" variant="detail" />
      <div className="post-card-quote-inset-content">
        <DeletedPostPlaceholder variant="quote" />
      </div>
    </div>
  );
}

export function QuotedPostInset({
  post,
  authorProfile,
  href,
  expanded = false,
  compactAttachment = false,
  nestedPreview = false,
  nestedPost,
  nestedAuthorProfile,
  nestedPollTally,
  sheetContext = null,
  pollTally,
}: {
  post: PostRow;
  authorProfile?: PostAuthorProfile;
  /** Navigate to the quoted post's own page (feed/thread surfaces). */
  href?: string;
  /** Opened post — quoted media at page size. */
  expanded?: boolean;
  /**
   * Quoting post already has its own photo or video. Keep the small thumb
   * so the feed does not stack two full media blocks.
   */
  compactAttachment?: boolean;
  /** Inner quote preview — compact, two lines, no further nesting. */
  nestedPreview?: boolean;
  nestedPost?: PostRow;
  nestedAuthorProfile?: PostAuthorProfile;
  nestedPollTally?: PollTally;
  sheetContext?: ThreadSheetContext | null;
  /** Quoted poll results. Voting stays on the original post. */
  pollTally?: PollTally;
}) {
  const router = useRouter();
  const { openPostThread } = usePostThreadLayer();
  const { safeMode } = useViewerSafeMode();
  const labels = parsePostContentLabels(post.value);
  const name = displayName(post.accountId, authorProfile?.displayName);
  const { embed: scarceEmbed, scarceRef } = useQuotedScarceEmbed(post);
  const attachment = quotedPostAttachment(post, scarceEmbed);
  const text = quotedPostBodyText(post, scarceEmbed);
  const mediaItems =
    attachment.kind === 'media' ? parsePostMedia(post.value).slice(0, 4) : [];
  const compact = nestedPreview || (!expanded && compactAttachment);
  const readable = !compact;
  const compactMedia = compact && mediaItems.length > 0 ? mediaItems : null;
  const compactThumb =
    compact && quotedPostHasCompactThumb(attachment) && !compactMedia;
  const interactive = Boolean(href) && !nestedPreview;
  const [quotePhotoOpen, setQuotePhotoOpen] = useState(false);
  const [quotePhotoIndex, setQuotePhotoIndex] = useState(0);
  const [quoteZoomOrigin, setQuoteZoomOrigin] =
    useState<FeedPhotoZoomOrigin | null>(null);
  const [quoteThreadOpen, setQuoteThreadOpen] = useState(false);
  const [quoteAudioOpen, setQuoteAudioOpen] = useState(false);
  const quoteAudioSheet = useSheetMounted(quoteAudioOpen);
  const quotePhotoSheet = useSheetMounted(quotePhotoOpen);
  const quoteAudio = postScarceAudio(post);
  const quotePlayables: ScarcePlayableMedia[] = quoteAudio?.url
    ? [
        {
          url: quoteAudio.url,
          mime: quoteAudio.mime || 'audio/mpeg',
          ...(quoteAudio.cid ? { cid: quoteAudio.cid } : {}),
        },
      ]
    : [];
  const quoteListenTitle = quoteAudio?.alt?.trim() || 'Audio';

  const open = (event: {
    preventDefault(): void;
    stopPropagation(): void;
    target?: EventTarget | null;
  }) => {
    if (!href) return;
    // Let nested # / @ / $ / external links win over the inset navigate.
    if (
      event.target instanceof Element &&
      event.target.closest('a[href], button')
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (isAppPostSheetHref(href)) {
      openPostThread({ href, root: post, context: sheetContext });
      return;
    }
    navigateAppHref(router, href);
  };

  return (
    <>
      <div
        ref={scarceRef}
        className={`post-card-quote-inset${interactive ? ' post-card-quote-inset--link' : ''}${nestedPreview ? ' post-card-quote-inset--nested' : ''}`}
        role={interactive ? 'link' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-label={interactive ? `View quoted post by ${name}` : undefined}
        onClick={interactive ? open : undefined}
        onKeyDown={
          interactive
            ? (event) => {
                if (event.key === 'Enter' || event.key === ' ') open(event);
              }
            : undefined
        }
      >
        <Divider orientation="vertical" variant="detail" />
        <div className="post-card-quote-inset-content">
          <span className="post-card-quote-inset-head">
            <AccountAvatar
              accountId={post.accountId}
              kind={authorProfile?.kind}
              src={authorProfile?.avatarUrl ?? null}
              fallbackInitial={name}
              size="sm"
              className="post-card-quote-inset-avatar"
            />
            <PostIdentityMeta
              name={name}
              accountId={post.accountId}
              timestamp={post.blockTimestamp}
            />
          </span>
          <PostSensitiveGate
            labels={labels}
            safeMode={safeMode}
            compact
            hasVisualMedia={
              mediaItems.length > 0 || quotedPostHasVisual(attachment)
            }
          >
            {compactMedia ||
            compactThumb ||
            (readable && mediaItems.length > 0) ||
            text ||
            attachment.kind === 'poll' ||
            attachment.kind === 'link' ||
            (readable &&
              (attachment.kind === 'article' || attachment.kind === 'drop')) ||
            nestedPost ? (
              <div
                className={[
                  'post-card-quote-inset-body-row',
                  compactMedia || compactThumb ? 'has-media' : '',
                  readable ? 'is-readable' : '',
                  expanded ||
                  (!readable &&
                    (attachment.kind === 'poll' ||
                      (attachment.kind === 'link' && attachment.dismissed)))
                    ? 'is-expanded'
                    : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {compactMedia ? <QuoteMediaThumb items={compactMedia} /> : null}
                {compactThumb ? (
                  <QuoteAttachmentThumb
                    post={post}
                    attachment={attachment}
                    authorProfile={authorProfile}
                  />
                ) : null}
                {text ? (
                  <p className="post-card-quote-inset-body">
                    <PostRichText text={text} />
                  </p>
                ) : null}
                {readable && mediaItems.length > 0 ? (
                  <PostMediaStrip
                    items={mediaItems}
                    size={expanded ? 'page' : 'compact'}
                    playbackDisabled={!expanded}
                    onActivate={
                      expanded
                        ? (index, tile) => {
                            setQuoteZoomOrigin(zoomOriginFromTile(tile, index));
                            setQuotePhotoIndex(index);
                            setQuotePhotoOpen(true);
                          }
                        : undefined
                    }
                    onAudioOpen={
                      expanded && quotePlayables.length > 0
                        ? () => setQuoteAudioOpen(true)
                        : undefined
                    }
                  />
                ) : null}
                {readable && attachment.kind === 'article' ? (
                  <QuoteArticleCover
                    post={post}
                    title={attachment.title}
                    cover={attachment.cover}
                    authorProfile={authorProfile}
                  />
                ) : null}
                {readable && attachment.kind === 'drop' ? (
                  <div className="post-card-quote-jacket" aria-hidden>
                    <ScarcePostPreview
                      post={post}
                      variant="feed"
                      mediaUrl={attachment.mediaUrl}
                      disableLiveSvg={Boolean(attachment.mediaUrl)}
                      audio={attachment.audio}
                      creatorDisplayName={authorProfile?.displayName}
                      interactive={false}
                    />
                  </div>
                ) : null}
                {attachment.kind === 'poll' && !nestedPreview ? (
                  <div className="post-card-quote-poll">
                    <PostPollEmbedCard
                      poll={{ ...attachment.poll, question: '' }}
                      tally={pollTally}
                      revealResults
                    />
                  </div>
                ) : null}
                {attachment.kind === 'link' &&
                (readable || attachment.dismissed) ? (
                  <PostLinkSeat
                    href={attachment.href}
                    compact={attachment.dismissed}
                    interactive={interactive}
                  />
                ) : null}
                {nestedPost && !nestedPreview ? (
                  <QuotedPostInset
                    post={nestedPost}
                    authorProfile={nestedAuthorProfile}
                    nestedPreview
                    pollTally={nestedPollTally}
                  />
                ) : null}
              </div>
            ) : (
              <p className="post-card-quote-inset-body">…</p>
            )}
          </PostSensitiveGate>
        </div>
      </div>
      {expanded && mediaItems.length > 0 && quotePhotoSheet.mounted ? (
        <FeedPhotoEnlargeScreen
          open={quotePhotoOpen}
          onOpenChange={(open) => {
            setQuotePhotoOpen(open);
            if (!open) {
              setQuoteThreadOpen(false);
              setQuoteZoomOrigin(null);
            }
          }}
          onClosed={quotePhotoSheet.onClosed}
          title={
            mediaItems.some((item) => isRenderablePostVideoMime(item.mime))
              ? 'Media'
              : 'Photos'
          }
          caption={text.trim() ? text : null}
          captionDate={
            post.blockTimestamp
              ? formatPostTimestamp(post.blockTimestamp)
              : null
          }
          photos={mediaItems}
          initialIndex={quotePhotoIndex}
          zoomOrigin={quoteZoomOrigin}
          threadOpen={quoteThreadOpen}
          onDismissThread={() => setQuoteThreadOpen(false)}
          threadAuthor={post.accountId}
          threadPostId={post.postId}
          threadRoot={post}
          peekIdentity={
            <div className="feed-photo-caption-identity-row">
              <Link
                href={portfolioPath(post.accountId)}
                className="os-media-face-identity"
                scroll={false}
                aria-label={`View ${name}'s profile`}
                onClick={() => {
                  setQuotePhotoOpen(false);
                  setQuoteThreadOpen(false);
                }}
              >
                <AccountAvatar
                  accountId={post.accountId}
                  kind={authorProfile?.kind}
                  src={authorProfile?.avatarUrl ?? null}
                  fallbackInitial={name}
                  size="lg"
                  className="post-card-avatar"
                />
                <span className="os-media-face-identity-copy">
                  <span className="os-media-face-identity-name-row">
                    <span className="os-media-face-identity-name">{name}</span>
                  </span>
                  <span className="os-media-face-identity-handle">
                    @{post.accountId}
                  </span>
                </span>
              </Link>
            </div>
          }
          engagement={
            <div className="post-card-engagement">
              <div className="post-card-engagement-actions">
                <button
                  type="button"
                  className="post-card-stat post-card-stat-button"
                  onClick={() => setQuoteThreadOpen(true)}
                >
                  <MessageRoundIcon aria-hidden />
                  Reply
                </button>
              </div>
            </div>
          }
        />
      ) : null}
      {expanded && quoteAudioSheet.mounted ? (
        <ScarceFeedMediumSheet
          open={quoteAudioOpen}
          onOpenChange={setQuoteAudioOpen}
          onClosed={quoteAudioSheet.onClosed}
          mode="audio"
          title={quoteListenTitle}
          creatorId={post.accountId}
          playables={quotePlayables}
          feedEnlarge
        />
      ) : null}
    </>
  );
}

/** Quote collage cell — exported for settle regression tests. */
export function QuoteThumbTile({
  item,
  style,
  onRatio,
  onDuration,
}: {
  item: PostMediaItem;
  style?: CSSProperties;
  onRatio: (url: string, ratio: number) => void;
  onDuration?: (url: string, duration: number) => void;
}) {
  const isVideo = isRenderablePostVideoMime(item.mime);
  const { containerRef, bindVideoEl, videoPreload, videoMounted } =
    usePostVideoPlayback(isVideo ? 'poster' : null);
  const { resolved, markResolved, bind } = useFeedMediaResolved(item.url);
  const posterReady = Boolean(item.posterUrl?.trim());
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoHasFrame = useCallback(
    () => posterReady || (videoRef.current?.readyState ?? 0) >= 2,
    [posterReady]
  );
  useFeedMediaResolveFallback(
    isVideo && videoMounted,
    resolved,
    markResolved,
    videoHasFrame
  );
  const remember = (width: number, height: number) => {
    if (width > 0 && height > 0) onRatio(item.url, width / height);
  };
  const bindVideo = (node: HTMLVideoElement | null) => {
    videoRef.current = node;
    bind(node);
    bindVideoEl(node);
  };
  const mediaClassName = [
    'post-card-quote-thumb-media',
    resolved ? 'is-resolved' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const videoSettle = feedMediaVideoSettleHandlers(
    markResolved,
    remember,
    posterReady
  );
  return (
    <span
      className="post-card-quote-thumb-cell"
      style={style}
      ref={containerRef}
    >
      {resolved ? null : (
        <span
          className="post-media-skeleton standing-row-shimmer"
          aria-hidden
        />
      )}
      {isVideo ? (
        item.posterUrl ? (
          <IpfsBlurPreview src={item.posterUrl} mime="image/jpeg" />
        ) : null
      ) : (
        <IpfsBlurPreview src={item.url} mime={item.mime} />
      )}
      {isVideo ? (
        // Far-off quote thumbs unmount; cell + poster stand-in hold height.
        videoMounted ? (
          <video
            ref={bindVideo}
            src={item.url}
            muted
            playsInline
            preload={videoPreload}
            {...(item.posterUrl ? { poster: item.posterUrl } : {})}
            className={mediaClassName}
            {...videoSettle}
            onLoadedMetadata={(event) => {
              videoSettle.onLoadedMetadata(event);
              const duration = event.currentTarget.duration;
              if (Number.isFinite(duration) && duration > 0) {
                onDuration?.(item.url, duration);
              }
            }}
          />
        ) : null
      ) : (
        <IpfsImg
          ref={bind}
          src={ipfsImgVariantUrl(item.url, 384, item.mime) ?? item.url}
          mime={item.mime}
          alt=""
          className={mediaClassName}
          loading="lazy"
          decoding="async"
          onLoad={(event) => {
            const img = event.currentTarget;
            remember(img.naturalWidth, img.naturalHeight);
            markResolved();
          }}
          onError={markResolved}
        />
      )}
    </span>
  );
}

function QuoteMediaThumb({ items }: { items: PostMediaItem[] }) {
  const visible = items
    .filter((item) => !isRenderablePostAudioMime(item.mime))
    .slice(0, 4);
  const audioOnly =
    visible.length === 0 &&
    items.some((item) => isRenderablePostAudioMime(item.mime));
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const onRatio = useCallback((url: string, ratio: number) => {
    setRatios((current) =>
      current[url] === ratio ? current : { ...current, [url]: ratio }
    );
  }, []);
  const hero = collageHero(
    visible.length,
    visible.map((item) => ratios[item.url] ?? null)
  );
  const singleVideoUrl =
    visible.length === 1 && isRenderablePostVideoMime(visible[0]?.mime)
      ? visible[0].url
      : null;
  const [durationByUrl, setDurationByUrl] = useState<{
    url: string;
    label: string;
  } | null>(null);
  const noteDuration = useCallback((url: string, duration: number) => {
    setDurationByUrl({ url, label: formatMediaDuration(duration) });
  }, []);
  const durationLabel =
    singleVideoUrl && durationByUrl?.url === singleVideoUrl
      ? durationByUrl.label
      : '';

  if (audioOnly) {
    return (
      <div
        className="post-card-quote-thumb post-card-quote-thumb--audio"
        aria-hidden
      >
        <PlayFillIcon className="post-card-quote-thumb-audio-icon" />
      </div>
    );
  }

  if (visible.length === 0) return null;

  return (
    <div
      className={[
        'post-card-quote-thumb',
        visible.length > 1 ? `is-collage is-${visible.length}` : '',
        hero ? `is-${hero.mode}` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-hidden
    >
      {visible.map((item, index) => (
        <QuoteThumbTile
          key={`${item.cid ?? item.url}:${index}`}
          item={item}
          style={collageCellStyle(index, visible.length, hero)}
          onRatio={onRatio}
          onDuration={noteDuration}
        />
      ))}
      {durationLabel ? (
        <span className="post-card-quote-thumb-duration">{durationLabel}</span>
      ) : null}
    </div>
  );
}

function QuoteStillThumb({ src }: { src: string }) {
  return (
    <div className="post-card-quote-thumb" aria-hidden>
      <IpfsImg
        src={ipfsImgVariantUrl(src, 384) ?? src}
        mime="image/jpeg"
        alt=""
        className="post-card-quote-thumb-media is-resolved"
        loading="lazy"
        decoding="async"
      />
    </div>
  );
}

function QuoteLinkThumb({ href }: { href: string }) {
  const host = autolinkDisplayHost(href);
  useAppCacheKeys(postLinkPreviewCache, href);
  const preview = postLinkPreviewCache.peek(href);
  const [failedImageHref, setFailedImageHref] = useState<string | null>(null);

  useEffect(() => {
    if (postLinkPreviewCache.peek(href)) return;
    const abort = new AbortController();
    void postLinkPreviewCache
      .load(href, (signal) => fetchPostLinkPreview(href, signal), {
        signal: abort.signal,
        finish: true,
      })
      .catch(() => {
        /* Host seat stays. */
      });
    return () => abort.abort();
  }, [href]);

  const image =
    preview?.image && failedImageHref !== href ? preview.image : null;
  const face = image ? (
    <img
      src={linkPreviewImageSrc(image)}
      alt=""
      width={58}
      height={58}
      onError={() => setFailedImageHref(href)}
    />
  ) : (
    <span className="post-card-quote-thumb-host">{host}</span>
  );

  return (
    <span className="post-card-quote-thumb post-card-quote-thumb--link">
      {face}
    </span>
  );
}

function QuoteAttachmentThumb({
  post,
  attachment,
  authorProfile,
}: {
  post: PostRow;
  attachment: QuotedPostAttachment;
  authorProfile?: PostAuthorProfile;
}) {
  if (attachment.kind === 'link') {
    return <QuoteLinkThumb href={attachment.href} />;
  }
  if (attachment.kind === 'article') {
    if (attachment.cover.coverUrl) {
      return <QuoteStillThumb src={attachment.cover.coverUrl} />;
    }
    return (
      <div
        className="post-card-quote-thumb post-card-quote-thumb--card"
        aria-hidden
      >
        <PortfolioWritingCover
          variant="list"
          title={attachment.title}
          coverUrl={attachment.cover.coverUrl}
          cardBg={attachment.cover.cardBg}
          format={attachment.cover.format}
          markShape={attachment.cover.markShape}
          markColor={attachment.cover.markColor}
          accountId={post.accountId}
          displayName={authorProfile?.displayName}
          avatarUrl={authorProfile?.avatarUrl}
          postId={post.postId}
          issuedAt={indexerTimestampMs(post.blockTimestamp)}
        />
      </div>
    );
  }
  if (attachment.kind === 'drop') {
    if (attachment.mediaUrl) {
      return <QuoteStillThumb src={attachment.mediaUrl} />;
    }
    return (
      <div
        className="post-card-quote-thumb post-card-quote-thumb--card"
        aria-hidden
      >
        <ScarcePostPreview
          post={post}
          variant="feed"
          mediaUrl={attachment.mediaUrl}
          disableLiveSvg={Boolean(attachment.mediaUrl)}
          audio={attachment.audio}
          creatorDisplayName={authorProfile?.displayName}
          interactive={false}
        />
      </div>
    );
  }
  return null;
}

function QuoteArticleCover({
  post,
  title,
  cover,
  authorProfile,
}: {
  post: PostRow;
  title: string;
  cover: Extract<QuotedPostAttachment, { kind: 'article' }>['cover'];
  authorProfile?: PostAuthorProfile;
}) {
  return (
    <div
      className={[
        'scarce-post-preview',
        'scarce-post-preview--feed',
        cover.coverUrl
          ? 'scarce-post-preview--cover'
          : 'scarce-post-preview--card',
        'post-card-article-cover',
        'post-card-quote-jacket',
        cover.coverUrl ? 'is-photo' : 'is-card',
      ].join(' ')}
      aria-hidden
    >
      <div className="portfolio-writing-cover post-card-article-cover-face">
        <PortfolioWritingCover
          variant="article"
          title={title}
          coverUrl={cover.coverUrl}
          cardBg={cover.cardBg}
          format={cover.format}
          markShape={cover.markShape}
          markColor={cover.markColor}
          accountId={post.accountId}
          displayName={authorProfile?.displayName}
          avatarUrl={authorProfile?.avatarUrl}
          postId={post.postId}
          issuedAt={indexerTimestampMs(post.blockTimestamp)}
        />
      </div>
    </div>
  );
}
