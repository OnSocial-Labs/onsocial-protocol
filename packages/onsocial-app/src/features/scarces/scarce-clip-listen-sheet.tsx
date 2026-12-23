'use client';

import {
  useCallback,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import type { PostRow } from '@onsocial/sdk';
import {
  HeartFillIcon,
  HeartIcon,
  BookmarkFillIcon,
  BookmarkIcon,
  NextFillIcon,
  PauseFillIcon,
  PlayFillIcon,
  PreviousFillIcon,
  IpfsImg,
  ipfsImgSrcSet,
} from '@onsocial/ui';
import { OsMediaFaceShell } from '@/components/os/os-media-face-shell';
import { SCARCE_HERO_WIDTHS, SQUARE_ART_SIZES } from '@/lib/hero-img-variants';
import { FeedFaceThreadPane } from '@/features/home/feed-media-thread-sheet';
import { useFeedThreadBand } from '@/features/home/use-feed-thread-band';
import { ClipProgressTrack } from '@/features/home/feed-media-progress';
import { ScarceClipShareButton } from '@/features/scarces/scarce-clip-share-button';
import { usePostLayerOwnerZ } from '@/features/home/post-layer-owner-z';
import { useOsDropSheetOpen } from '@/hooks/use-os-drop-sheet-open';
import { OsChipAction } from '@/lib/os-chip-action';
import { postLayerOverlayZ } from '@/lib/sheet-z';

/** Listen's one screen: the cover, or lyrics / the song list in its place. */
export type ListenView = 'cover' | 'lyrics' | 'tracks';

/**
 * Listen enlarge — shared media-face jacket + frost footer; transport in body.
 */
export function ScarceClipListenSheet({
  open,
  onClose,
  cover,
  albumTitle,
  trackTitle,
  playing,
  playbackFault = null,
  view,
  viewId,
  lyrics,
  tracks,
  tracksLabel,
  onViewChange,
  canPrev,
  canNext,
  playDisabled,
  scrubbing,
  duration,
  elapsedRef,
  railRef,
  scrubInputRef,
  shareTitle = null,
  shareCollectionId = null,
  shareMediaUrl = null,
  loved = false,
  loveCount = 0,
  lovePending = false,
  onToggleLove = null,
  saved = false,
  savePending = false,
  onToggleSave = null,
  onTogglePlay,
  onSkip,
  onScrubStart,
  onPreview,
  onCommit,
  footer = null,
  keepDock = false,
  faceOwnerId = null,
  historySeat = true,
  threadOpen = false,
  onDismissThread,
  threadAuthor = null,
  threadPostId = null,
  threadRoot = null,
}: {
  open: boolean;
  onClose: () => void;
  cover: string | null;
  albumTitle: string;
  trackTitle: string;
  playing: boolean;
  /** Set when the file itself could not be loaded. Play retries. */
  playbackFault?: string | null;
  view: ListenView;
  /** Id the open view renders with — its chip controls it. */
  viewId: string;
  /** Null when the track has no lyrics. */
  lyrics: ReactNode | null;
  /** Null for a single-part release. */
  tracks: ReactNode | null;
  /** "Tracks" / "Episodes" / "Chapters". */
  tracksLabel: string;
  onViewChange: (view: ListenView) => void;
  canPrev: boolean;
  canNext: boolean;
  playDisabled: boolean;
  scrubbing: boolean;
  duration: number;
  elapsedRef: RefObject<HTMLSpanElement | null>;
  railRef: RefObject<HTMLDivElement | null>;
  scrubInputRef: RefObject<HTMLInputElement | null>;
  shareTitle?: string | null;
  shareCollectionId?: string | null;
  shareMediaUrl?: string | null;
  loved?: boolean;
  loveCount?: number;
  lovePending?: boolean;
  onToggleLove?: (() => void) | null;
  /** Collection-level private bookmark (not track love). */
  saved?: boolean;
  savePending?: boolean;
  onToggleSave?: (() => void) | null;
  onTogglePlay: () => void;
  onSkip: (delta: -1 | 1) => void;
  onScrubStart: () => void;
  onPreview: (time: number) => void;
  onCommit: (time: number) => void;
  /** Optional post chrome under love/share (Mint/Buy + engagement). */
  footer?: ReactNode;
  /** True only while Reply has the compose dock up. */
  keepDock?: boolean;
  /** Stable per-open id for media-face history (not the track title). */
  faceOwnerId?: string | null;
  /**
   * False when Listen is nested under a feed cover that already holds the
   * history seat. Drop-page Listen keeps the default (true).
   */
  historySeat?: boolean;
  /** Feed reply drawer. The track keeps playing; transport stays above it. */
  threadOpen?: boolean;
  onDismissThread?: () => void;
  threadAuthor?: string | null;
  threadPostId?: string | null;
  threadRoot?: PostRow | null;
}) {
  const faceZ = postLayerOverlayZ(usePostLayerOwnerZ()).face;
  const dropSheetOpen = useOsDropSheetOpen();
  const showLyrics = view === 'lyrics' && lyrics != null;
  const showTracks = view === 'tracks' && tracks != null;
  const showLove = Boolean(onToggleLove);
  const showShare = Boolean(shareTitle?.trim());
  const showSave = Boolean(onToggleSave);
  const showActions = showLove || showShare || showSave;
  const track = trackTitle.trim();
  const album = albumTitle.trim();
  const screenTitle = track || album || 'Listen';
  const albumLine = album && album !== screenTitle ? album : '';
  const threadActive = Boolean(threadOpen && threadAuthor && threadPostId);
  const dismissThread = useCallback(() => {
    onDismissThread?.();
  }, [onDismissThread]);
  const { band, dragging, gripHandlers } = useFeedThreadBand(
    threadActive,
    dismissThread
  );
  const requestClose = useCallback(() => {
    if (threadOpen) {
      onDismissThread?.();
      return;
    }
    onClose();
  }, [onClose, onDismissThread, threadOpen]);
  const coverSrcSet = ipfsImgSrcSet(cover, SCARCE_HERO_WIDTHS);

  return (
    <OsMediaFaceShell
      open={open}
      onClose={requestClose}
      onLeave={() => {
        onDismissThread?.();
        onClose();
      }}
      title={screenTitle}
      faceOwnerId={faceOwnerId}
      // Never share the cover key — keyless feedEnlarge covers also use
      // faceOwnerId; Listen must claim/release its own seat only.
      mediaPostKey={faceOwnerId?.trim() ? `listen:${faceOwnerId.trim()}` : null}
      historySeat={historySeat}
      closeAriaLabel="Back from listen"
      zIndex={faceZ}
      keepDock={keepDock || threadActive || dropSheetOpen}
      screenHeader
      footer={threadActive ? null : footer}
      stageLayout={threadActive ? 'fixed' : 'scroll'}
      className={`scarce-listen-slide${
        threadActive ? ' feed-photo-slide--thread' : ''
      }${dragging ? ' is-thread-dragging' : ''}`}
      contentClassName="scarce-listen-slide-body"
      bodyStyle={
        threadActive
          ? ({
              '--feed-thread-band': `${(band * 100).toFixed(1)}%`,
            } as CSSProperties)
          : undefined
      }
      pane={
        <FeedFaceThreadPane
          open={threadActive}
          onDismiss={dismissThread}
          author={threadAuthor}
          postId={threadPostId}
          initialRoot={threadRoot}
          band={band}
          gripHandlers={gripHandlers}
          dragging={dragging}
        />
      }
    >
      <div
        className={`scarce-clip-listen${
          showLyrics || showTracks ? ' is-view' : ''
        }`}
      >
        <div className="scarce-clip-listen-art">
          {cover ? (
            <IpfsImg
              src={cover}
              srcSet={coverSrcSet}
              sizes={coverSrcSet ? SQUARE_ART_SIZES : undefined}
              alt=""
              className="scarce-clip-listen-cover"
              decoding="async"
            />
          ) : (
            <div
              className="scarce-clip-listen-cover scarce-clip-listen-cover--empty"
              aria-hidden
            />
          )}
          {albumLine ? (
            <p className="scarce-clip-listen-album">{albumLine}</p>
          ) : null}
        </div>

        {showLyrics ? lyrics : null}
        {showTracks ? (
          <div id={viewId} className="scarce-clip-listen-tracks" tabIndex={-1}>
            {tracks}
          </div>
        ) : null}

        <div className="scarce-clip-listen-controls">
          <div className="scarce-clip-progress scarce-clip-progress--stacked">
            <div className="scarce-clip-progress-meta">
              <span className="scarce-clip-cover-time-pill scarce-clip-listen-time-pill">
                <span
                  ref={elapsedRef}
                  className="scarce-clip-time-elapsed"
                  suppressHydrationWarning
                >
                  0:00
                </span>
                <span className="scarce-clip-time-sep" aria-hidden>
                  /
                </span>
                <span className="scarce-clip-time-total">
                  {formatListenTime(duration)}
                </span>
              </span>
            </div>
            <ClipProgressTrack
              railRef={railRef}
              scrubRef={scrubInputRef}
              duration={duration}
              disabled={playDisabled}
              scrubbing={scrubbing}
              onScrubStart={onScrubStart}
              onPreview={onPreview}
              onCommit={onCommit}
            />
          </div>

          {playbackFault ? (
            <p className="now-playing-drawer-sub">{playbackFault}</p>
          ) : null}
          <div className="scarce-clip-transport scarce-clip-listen-transport">
            <button
              type="button"
              className="scarce-clip-transport-btn os-disabled-ink"
              aria-label="Previous track"
              disabled={!canPrev}
              onClick={() => onSkip(-1)}
            >
              <PreviousFillIcon
                className="scarce-clip-transport-icon"
                aria-hidden
              />
            </button>
            <button
              type="button"
              className="scarce-clip-transport-btn os-disabled-ink scarce-clip-transport-btn--play"
              aria-label={
                playDisabled
                  ? 'Unavailable offline'
                  : playbackFault && !playing
                    ? playbackFault
                    : playing
                      ? 'Pause'
                      : 'Play'
              }
              disabled={playDisabled}
              onClick={onTogglePlay}
            >
              {playing ? (
                <PauseFillIcon
                  className="scarce-clip-transport-icon scarce-clip-transport-icon--pause"
                  aria-hidden
                />
              ) : (
                <PlayFillIcon
                  className="scarce-clip-transport-icon scarce-clip-transport-icon--play"
                  aria-hidden
                />
              )}
            </button>
            <button
              type="button"
              className="scarce-clip-transport-btn os-disabled-ink"
              aria-label="Next track"
              disabled={!canNext}
              onClick={() => onSkip(1)}
            >
              <NextFillIcon
                className="scarce-clip-transport-icon"
                aria-hidden
              />
            </button>
          </div>

          {showActions ? (
            <div className="scarce-clip-listen-actions">
              {showLove ? (
                <button
                  type="button"
                  className={`scarce-clip-listen-love os-confirm-icon${
                    loved ? ' is-loved' : ''
                  }${lovePending ? ' is-pending' : ''}`}
                  aria-label={
                    lovePending
                      ? `Confirming love for ${trackTitle}`
                      : loved
                        ? `Unlove ${trackTitle}`
                        : `Love ${trackTitle}`
                  }
                  aria-pressed={loved}
                  aria-busy={lovePending}
                  disabled={lovePending}
                  onClick={() => onToggleLove?.()}
                >
                  {loved ? (
                    <HeartFillIcon
                      className="scarce-clip-listen-love-icon"
                      aria-hidden
                    />
                  ) : (
                    <HeartIcon
                      className="scarce-clip-listen-love-icon"
                      aria-hidden
                    />
                  )}
                  {loveCount > 0 ? (
                    <span className="scarce-clip-listen-love-count">
                      {loveCount}
                    </span>
                  ) : null}
                </button>
              ) : null}
              {showSave ? (
                <button
                  type="button"
                  className={`scarce-clip-listen-save os-confirm-icon${
                    saved ? ' is-saved' : ''
                  }${savePending ? ' is-pending' : ''}`}
                  aria-label={
                    saved
                      ? `Remove ${albumTitle} bookmark`
                      : `Bookmark ${albumTitle}`
                  }
                  aria-pressed={saved}
                  disabled={savePending}
                  onClick={() => onToggleSave?.()}
                >
                  {saved ? (
                    <BookmarkFillIcon
                      className="scarce-clip-listen-save-icon"
                      aria-hidden
                    />
                  ) : (
                    <BookmarkIcon
                      className="scarce-clip-listen-save-icon"
                      aria-hidden
                    />
                  )}
                </button>
              ) : null}
              {showShare ? (
                <ScarceClipShareButton
                  title={shareTitle!.trim()}
                  className="scarce-clip-listen-share"
                  collectionId={shareCollectionId}
                  mediaUrl={shareMediaUrl}
                  mediumKind="audio"
                />
              ) : null}
            </div>
          ) : null}

          {lyrics != null || tracks != null ? (
            <div className="scarce-clip-listen-views">
              {lyrics != null ? (
                <OsChipAction
                  active={showLyrics}
                  aria-expanded={showLyrics}
                  aria-controls={viewId}
                  onClick={() => onViewChange(showLyrics ? 'cover' : 'lyrics')}
                >
                  Lyrics
                </OsChipAction>
              ) : null}
              {tracks != null ? (
                <OsChipAction
                  active={showTracks}
                  aria-expanded={showTracks}
                  aria-controls={viewId}
                  onClick={() => onViewChange(showTracks ? 'cover' : 'tracks')}
                >
                  {tracksLabel}
                </OsChipAction>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </OsMediaFaceShell>
  );
}

function formatListenTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
