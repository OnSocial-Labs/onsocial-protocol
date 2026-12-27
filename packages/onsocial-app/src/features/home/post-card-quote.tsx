'use client';

import { useCallback, useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { PostRow } from '@onsocial/sdk';
import {
  Divider,
  PlayFillIcon,
  IpfsBlurPreview,
  IpfsImg,
  ipfsImgVariantUrl,
  MessageRoundIcon,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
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
  truncateQuoteText,
  type PostMediaItem,
} from '@/lib/post-media';
import { formatPostTimestamp, parsePostText } from '@/lib/post-display';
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
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import { useSheetMounted } from '@/hooks/use-sheet-mounted';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import type { ScarcePlayableMedia } from '@/features/market/market-listings';
import { ScarceFeedMediumSheet } from '@/features/scarces/scarce-feed-medium-sheet';
import { postScarceAudio } from '@/features/scarces/scarce-post-preview';
import { DeletedPostPlaceholder } from '@/features/home/deleted-post-placeholder';

/**
 * Structure seat for a quote inset while `refPath` soft-fills. Matches the
 * live rail + head + body chassis so the row does not grow on paint.
 */
export function QuotedPostInsetPending(props: { post?: PostRow } = {}) {
  const post = props.post;
  if (post) {
    const text = truncateQuoteText(parsePostText(post.value));
    const name = displayName(post.accountId);
    return (
      <div className="post-card-quote-inset">
        <Divider orientation="vertical" variant="detail" />
        <div className="post-card-quote-inset-content">
          <span className="post-card-quote-inset-head">
            <span className="post-identity-name">{name}</span>
          </span>
          <div className="post-card-quote-inset-body-row">
            <p className="post-card-quote-inset-body">{text}</p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div
      className="post-card-quote-inset post-card-quote-inset--pending"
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
  sheetContext = null,
}: {
  post: PostRow;
  authorProfile?: PostAuthorProfile;
  /** Navigate to the quoted post's own page (feed/thread surfaces). */
  href?: string;
  /** Opened post — quoted media at page size. Feed and compose stay the small thumb. */
  expanded?: boolean;
  sheetContext?: ThreadSheetContext | null;
}) {
  const router = useRouter();
  const { openPostThread } = usePostThreadLayer();
  const { safeMode } = useViewerSafeMode();
  const labels = parsePostContentLabels(post.value);
  const name = displayName(post.accountId, authorProfile?.displayName);
  const text = truncateQuoteText(parsePostText(post.value));
  const mediaItems = parsePostMedia(post.value).slice(0, 4);
  const compactMedia = !expanded && mediaItems.length > 0 ? mediaItems : null;
  const interactive = Boolean(href);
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
    router.push(href);
  };

  return (
    <>
      <div
        className={`post-card-quote-inset${interactive ? ' post-card-quote-inset--link' : ''}`}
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
            hasVisualMedia={mediaItems.length > 0}
          >
            {compactMedia || (expanded && mediaItems.length > 0) || text ? (
              <div
                className={[
                  'post-card-quote-inset-body-row',
                  compactMedia ? 'has-media' : '',
                  expanded && mediaItems.length > 0 ? 'is-expanded' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {compactMedia ? <QuoteMediaThumb items={compactMedia} /> : null}
                {text ? (
                  <p className="post-card-quote-inset-body">
                    <PostRichText text={text} />
                  </p>
                ) : null}
                {expanded && mediaItems.length > 0 ? (
                  <PostMediaStrip
                    items={mediaItems}
                    size="page"
                    onActivate={(index, tile) => {
                      setQuoteZoomOrigin(zoomOriginFromTile(tile, index));
                      setQuotePhotoIndex(index);
                      setQuotePhotoOpen(true);
                    }}
                    onAudioOpen={
                      quotePlayables.length > 0
                        ? () => setQuoteAudioOpen(true)
                        : undefined
                    }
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
                  aria-label="Reply to this post"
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
