'use client';

import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  DirectionUpRightIcon,
  Divider,
  NextFillIcon,
  PauseFillIcon,
  PlayFillIcon,
  PreviousFillIcon,
  StopIcon,
  noteGlassSheetHistoryLeave,
} from '@onsocial/ui';
import {
  ActionDrawer,
  type ActionDrawerItem,
} from '@/components/ui/action-drawer';
import { useCollectiblesNowPlayingOptional } from '@/contexts/collectibles-now-playing-context';
import {
  ClipProgressTrack,
  paintClipProgress,
} from '@/features/home/feed-media-progress';
import {
  APP_COLLECTIBLES_PLAY_PATH,
  APP_COLLECTION_PATH,
  collectionPath,
} from '@/lib/app-routes';
import { trackHasLyrics } from '@/features/scarces/track-lyrics';
import { OsChipAction } from '@/lib/os-chip-action';
import { ScarceClipPlayer } from '@/features/scarces/scarce-clip-player';
import type { ListenView } from '@/features/scarces/scarce-clip-listen-sheet';
import { audioPartsTitle } from '@/features/scarces/drop-audio';
import {
  nowPlayingAudioQueue,
  nowPlayingHasNeighbor,
} from '@/lib/now-playing-media-session';

/**
 * Dock-native now-playing: cover between summon grip and compose.
 * One tap opens the audio drawer. Playback status stays on this indicator.
 */
export function CollectiblesNowPlayingDockChip() {
  const np = useCollectiblesNowPlayingOptional();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [listenView, setListenView] = useState<ListenView | null>(null);
  /** The drawer chip that opened Listen is gone by then; focus returns here. */
  const chipRef = useRef<HTMLButtonElement | null>(null);

  const close = useCallback(() => setMenuOpen(false), []);
  const openListen = (view: ListenView) => {
    // Listen takes its own history seat. Drop the drawer dummy in place so
    // closing the drawer does not Back out of Listen.
    noteGlassSheetHistoryLeave();
    setMenuOpen(false);
    setListenView(view);
  };

  const jumpToDrop = useCallback(() => {
    const collectionId = np?.session?.collectionId;
    if (!collectionId) return;
    noteGlassSheetHistoryLeave();
    setMenuOpen(false);
    router.push(collectionPath(collectionId), { scroll: false });
  }, [np?.session?.collectionId, router]);

  const stopPlayback = useCallback(() => {
    setMenuOpen(false);
    np?.stop();
  }, [np]);

  const session = np?.session ?? null;
  const engaged = Boolean(np?.engaged);
  const activeIndex = np?.activeIndex ?? 0;
  const playing = Boolean(np?.playing);
  const track = session?.tracks[activeIndex] ?? session?.tracks[0];
  const albumTitle = session?.title?.trim() || '';
  const trackTitle = track?.title?.trim() || albumTitle || 'Now playing';
  const artist = track?.artist?.trim() || '';
  const albumLine = albumTitle && albumTitle !== trackTitle ? albumTitle : '';
  const playbackFault = np?.playbackFault ?? null;
  const albumArtist = [artist, albumLine].filter(Boolean).join(' · ');
  const subtitle = playbackFault
    ? [albumArtist, playbackFault].filter(Boolean).join(' · ')
    : albumArtist;
  const cover = session?.poster?.trim() || null;
  const tracks = session?.tracks ?? [];
  const showQueue = nowPlayingAudioQueue(tracks);
  const canNext = nowPlayingHasNeighbor(tracks, activeIndex, 1);
  const hasLyrics = trackHasLyrics(track);

  const menuItems: ActionDrawerItem[] = useMemo(
    () => [
      {
        id: 'drop',
        label: 'Jump to drop',
        description: 'Open this drop',
        leading: (
          <DirectionUpRightIcon className="os-action-drawer-icon" aria-hidden />
        ),
        onSelect: jumpToDrop,
      },
      {
        id: 'stop',
        label: 'Stop',
        description: 'Clear now playing',
        leading: <StopIcon className="os-action-drawer-icon" aria-hidden />,
        destructive: true,
        onSelect: stopPlayback,
      },
    ],
    [jumpToDrop, stopPlayback]
  );

  const onPlaySurface =
    pathname === APP_COLLECTIBLES_PLAY_PATH ||
    pathname.startsWith(`${APP_COLLECTIBLES_PLAY_PATH}/`);
  const onThisDrop = Boolean(
    session &&
      (pathname === collectionPath(session.collectionId) ||
        pathname === `${APP_COLLECTION_PATH}/${session.collectionId}`)
  );
  const visible = Boolean(session && engaged && !onPlaySurface && !onThisDrop);

  if (!session || !np) return null;

  /* Listen outlives the chip: it stays up if the dock chip hides under it. */
  const listen =
    listenView && session.tracks[0] ? (
      <ScarceClipPlayer
        key={`dock-listen-${session.collectionId}`}
        clip={session.tracks[0]}
        tracks={session.tracks}
        poster={cover}
        layout="cover"
        showTransport
        showTracks={false}
        immersiveListen
        listenStartView={listenView}
        onListenClose={() => {
          setListenView(null);
          chipRef.current?.focus({ preventScroll: true });
        }}
        persist={{ collectionId: session.collectionId, title: session.title }}
      />
    ) : null;

  if (!visible) return listen;

  return (
    <>
      {listen}
      <Divider
        orientation="vertical"
        variant="detail"
        className="portfolio-summon-divider"
      />
      <button
        ref={chipRef}
        type="button"
        className={`portfolio-summon-now-playing${cover ? ' has-media' : ''}`}
        aria-label={
          playbackFault
            ? playbackFault
            : `Now playing ${trackTitle}, ${playing ? 'playing' : 'paused'}`
        }
        aria-haspopup="dialog"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen(true)}
      >
        <span className="portfolio-summon-now-playing-cover" aria-hidden>
          {cover ? <img src={cover} alt="" draggable={false} /> : null}
        </span>
        <span className="portfolio-summon-now-playing-glyph" aria-hidden>
          {playing ? (
            <PauseFillIcon className="portfolio-summon-now-playing-icon" />
          ) : (
            <PlayFillIcon className="portfolio-summon-now-playing-icon portfolio-summon-now-playing-icon--play" />
          )}
        </span>
      </button>
      <ActionDrawer
        open={menuOpen}
        onClose={close}
        label="Now playing"
        title={
          <span className="now-playing-drawer-identity">
            <span className="now-playing-drawer-cover" aria-hidden>
              {cover ? <img src={cover} alt="" draggable={false} /> : null}
            </span>
            <span className="now-playing-drawer-copy">
              <span className="now-playing-drawer-title">{trackTitle}</span>
              {subtitle ? (
                <span className="now-playing-drawer-sub">{subtitle}</span>
              ) : null}
            </span>
          </span>
        }
        listAriaLabel="Now playing"
        panelClassName="now-playing-drawer-panel"
        items={menuItems}
      >
        <NowPlayingDrawerControls
          trackKey={track?.url || trackTitle}
          trackTitle={trackTitle}
          playing={playing}
          playbackFault={playbackFault}
          showQueue={showQueue}
          canNext={canNext}
          getAudio={np.getAudio}
          onToggle={() => {
            void np.toggle();
          }}
          onSeek={np.seek}
          onSkip={np.skip}
          views={
            hasLyrics || showQueue ? (
              <div className="scarce-clip-listen-views">
                {hasLyrics ? (
                  <OsChipAction onClick={() => openListen('lyrics')}>
                    Lyrics
                  </OsChipAction>
                ) : null}
                {showQueue ? (
                  <OsChipAction onClick={() => openListen('tracks')}>
                    {audioPartsTitle('album')}
                  </OsChipAction>
                ) : null}
              </div>
            ) : null
          }
        />
      </ActionDrawer>
    </>
  );
}

function formatPlaybackClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const whole = Math.floor(seconds);
  const minutes = Math.floor(whole / 60);
  const remain = whole % 60;
  return `${minutes}:${remain.toString().padStart(2, '0')}`;
}

function finiteDuration(audio: HTMLAudioElement): number {
  return Number.isFinite(audio.duration) && audio.duration > 0
    ? audio.duration
    : 0;
}

function NowPlayingDrawerControls({
  trackKey,
  trackTitle,
  playing,
  playbackFault,
  showQueue,
  canNext,
  getAudio,
  onToggle,
  onSeek,
  onSkip,
  views,
}: {
  trackKey: string;
  trackTitle: string;
  playing: boolean;
  playbackFault: string | null;
  showQueue: boolean;
  canNext: boolean;
  getAudio: () => HTMLAudioElement;
  onToggle: () => void;
  onSeek: (seconds: number) => void;
  onSkip: (delta: -1 | 1) => void;
  /** Lyrics / Tracks chips — each opens full-screen Listen at that view. */
  views: ReactNode;
}) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<HTMLInputElement | null>(null);
  const elapsedRef = useRef<HTMLSpanElement | null>(null);
  const scrubbingRef = useRef(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [duration, setDuration] = useState(() => finiteDuration(getAudio()));

  const paint = useCallback((time: number, total: number) => {
    const label = formatPlaybackClock(time);
    paintClipProgress(
      railRef.current,
      scrubRef.current,
      elapsedRef.current,
      time,
      total,
      label,
      label
    );
  }, []);

  useLayoutEffect(() => {
    const audio = getAudio();
    const sync = () => {
      const total = finiteDuration(audio);
      setDuration((prev) => (prev === total ? prev : total));
      if (scrubbingRef.current) return;
      const time = Number.isFinite(audio.currentTime) ? audio.currentTime : 0;
      paint(time, total);
    };
    sync();
    audio.addEventListener('timeupdate', sync);
    audio.addEventListener('durationchange', sync);
    audio.addEventListener('loadedmetadata', sync);
    audio.addEventListener('seeked', sync);
    return () => {
      audio.removeEventListener('timeupdate', sync);
      audio.removeEventListener('durationchange', sync);
      audio.removeEventListener('loadedmetadata', sync);
      audio.removeEventListener('seeked', sync);
    };
  }, [getAudio, paint, trackKey]);

  return (
    <div className="scarce-clip-listen-controls now-playing-drawer-controls">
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
              {formatPlaybackClock(duration)}
            </span>
          </span>
        </div>
        <ClipProgressTrack
          railRef={railRef}
          scrubRef={scrubRef}
          duration={duration}
          progressKey={trackKey}
          ariaLabel="Seek"
          scrubbing={scrubbing}
          onScrubStart={() => {
            scrubbingRef.current = true;
            setScrubbing(true);
          }}
          onPreview={(time) => {
            paint(time, duration);
          }}
          onCommit={(time) => {
            scrubbingRef.current = false;
            setScrubbing(false);
            const total = finiteDuration(getAudio()) || duration;
            const capped =
              total > 0
                ? Math.min(Math.max(0, time), total)
                : Math.max(0, time);
            onSeek(capped);
            paint(capped, total);
          }}
        />
      </div>
      <div className="scarce-clip-transport scarce-clip-listen-transport">
        {showQueue ? (
          <button
            type="button"
            className="scarce-clip-transport-btn os-disabled-ink"
            aria-label="Previous track"
            onClick={() => onSkip(-1)}
          >
            <PreviousFillIcon
              className="scarce-clip-transport-icon"
              aria-hidden
            />
          </button>
        ) : null}
        <button
          type="button"
          className="scarce-clip-transport-btn os-disabled-ink scarce-clip-transport-btn--play"
          aria-label={
            playbackFault && !playing
              ? playbackFault
              : playing
                ? `Pause ${trackTitle}`
                : `Play ${trackTitle}`
          }
          onClick={onToggle}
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
        {showQueue ? (
          <button
            type="button"
            className="scarce-clip-transport-btn os-disabled-ink"
            aria-label="Next track"
            disabled={!canNext}
            onClick={() => onSkip(1)}
          >
            <NextFillIcon className="scarce-clip-transport-icon" aria-hidden />
          </button>
        ) : null}
      </div>
      {views}
    </div>
  );
}
