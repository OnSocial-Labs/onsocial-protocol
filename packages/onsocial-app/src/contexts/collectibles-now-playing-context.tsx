'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { ScarcePlayableMedia } from '@/features/market/market-listings';
import {
  cachedTrackCids,
  clearPersistedNowPlayingSession,
  isTrackCached,
  persistNowPlayingSession,
  readPersistedNowPlayingSession,
  resolvePlayableSrc,
  trackCidFromPlayable,
} from '@/lib/collectibles-offline';
import {
  beginPlaybackLoad,
  gesturePlayableSrc,
  isBenignPlayRejection,
  PLAYBACK_UNREACHABLE_COPY,
  playbackFailureAction,
  playbackLoadIsCurrent,
  shouldApplyPlaybackSrc,
} from '@/lib/playback-load';
import {
  bindNowPlayingMediaSession,
  clearNowPlayingMediaSession,
  nowPlayingAudioQueue,
  publishNowPlayingPlaybackState,
  publishNowPlayingPosition,
  readMediaSession,
} from '@/lib/now-playing-media-session';
import { isRenderablePostAudioMime } from '@/lib/post-media';
import { nextDockHoldForForeignMedia } from '@/features/scarces/drop-preview-dock';
import {
  reclaimSpeakersForLauncher,
  setDockBorrowListener,
  SPEAKER_RELOADING_ATTR,
  speakerClaimPending,
  speakerIsReloading,
  startJoinedMedia,
} from '@/lib/single-media-playback';
import { shouldAdoptPlaybackSession } from '@/features/scarces/scarce-playback-session';

export interface CollectiblesNowPlayingSession {
  collectionId: string;
  title: string;
  poster: string | null;
  tracks: ScarcePlayableMedia[];
  /** Track that starts playback, counting from 0. Omitted starts at the first. */
  startIndex?: number;
  /** Restored offline library — skip uncached tracks. */
  localOnly?: boolean;
}

interface CollectiblesNowPlayingContextValue {
  session: CollectiblesNowPlayingSession | null;
  activeIndex: number;
  playing: boolean;
  engaged: boolean;
  /** Set only when the file itself cannot be loaded. Tap play to retry. */
  playbackFault: string | null;
  getAudio: () => HTMLAudioElement;
  /** Register this release when the dock is free or already on it. Does not autoplay, and does not replace a different release. */
  ensureSession: (session: CollectiblesNowPlayingSession) => void;
  /** Replace the dock with this release and start the opening track. One source load. */
  playSession: (session: CollectiblesNowPlayingSession) => void;
  setTrack: (index: number, autoplay?: boolean) => void;
  toggle: () => Promise<void>;
  pause: () => void;
  seek: (seconds: number) => void;
  /**
   * Previous restarts the track after 3s, otherwise steps to the prior
   * audio track (or restarts on the first). Next steps forward.
   */
  skip: (delta: -1 | 1) => void;
  stop: () => void;
}

const CollectiblesNowPlayingContext =
  createContext<CollectiblesNowPlayingContextValue | null>(null);

function tracksSignature(tracks: ScarcePlayableMedia[]): string {
  return tracks.map((t) => t.url).join('\0');
}

function openingTrackIndex(
  startIndex: number | undefined,
  trackCount: number
): number {
  if (!trackCount) return 0;
  if (typeof startIndex !== 'number' || !Number.isInteger(startIndex)) return 0;
  if (startIndex < 0 || startIndex >= trackCount) return 0;
  return startIndex;
}

export function CollectiblesNowPlayingProvider({
  children,
}: {
  children: ReactNode;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const loadGenRef = useRef(0);
  const sessionRef = useRef<CollectiblesNowPlayingSession | null>(null);
  const activeIndexRef = useRef(0);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const [session, setSession] = useState<CollectiblesNowPlayingSession | null>(
    null
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  /** True after the user has started playback at least once this session. */
  const [engaged, setEngaged] = useState(false);
  const [playbackFault, setPlaybackFault] = useState<string | null>(null);
  const attemptRef = useRef<{
    issued: number;
    networkUrl: string;
    /** Source last assigned. `currentSrc` can lag a blob that fails immediately. */
    assignedSrc: string;
    fellBack: boolean;
    waitingForBlob: boolean;
    faulted: boolean;
    sawFailure: boolean;
  } | null>(null);

  const resolveSrc = useCallback(async (track: ScarcePlayableMedia) => {
    const preferOffline =
      Boolean(sessionRef.current?.localOnly) ||
      (typeof navigator !== 'undefined' && navigator.onLine === false);
    const cid = trackCidFromPlayable(track);
    // Never reuse a blob URL while online — stale/corrupt OPFS can decode with
    // a timeline but no audible samples.
    if (preferOffline && cid) {
      const existing = blobUrlsRef.current.get(cid);
      if (existing) return existing;
    }
    const src = await resolvePlayableSrc(track, { preferOffline });
    if (preferOffline && cid && src.startsWith('blob:')) {
      blobUrlsRef.current.set(cid, src);
    }
    return src;
  }, []);

  const issueLoad = useCallback(() => {
    const step = beginPlaybackLoad(loadGenRef.current);
    loadGenRef.current = step.next;
    return step.issued;
  }, []);

  const loadIsCurrent = useCallback(
    (issued: number) => playbackLoadIsCurrent(issued, loadGenRef.current),
    []
  );

  const prefersOfflinePlayback = useCallback(() => {
    return (
      Boolean(sessionRef.current?.localOnly) ||
      (typeof navigator !== 'undefined' && navigator.onLine === false)
    );
  }, []);

  const noteUnreachable = useCallback(
    (attempt: NonNullable<(typeof attemptRef)['current']>) => {
      if (attempt.faulted || !loadIsCurrent(attempt.issued)) return;
      attempt.faulted = true;
      setPlaying(false);
      setPlaybackFault(PLAYBACK_UNREACHABLE_COPY);
    },
    [loadIsCurrent]
  );

  const getAudio = useCallback(() => {
    if (!audioRef.current) {
      // Fallback before the host <audio> mounts (should be rare).
      audioRef.current = new Audio();
      audioRef.current.preload = 'metadata';
    }
    return audioRef.current;
  }, []);

  /** Detached / restored hosts can end up muted — arm before every play. */
  const armAudible = useCallback((audio: HTMLAudioElement) => {
    audio.muted = false;
    audio.volume = 1;
  }, []);

  /**
   * `play()` has to run in the tap, before `resolveSrc`. A blob that fails
   * to decode retries the network URL once. Only that second failure is
   * the "couldn't play" line.
   */
  const failPlayback = useCallback(
    (audio: HTMLAudioElement, error?: unknown) => {
      const attempt = attemptRef.current;
      if (!attempt || attempt.faulted || !loadIsCurrent(attempt.issued)) {
        return;
      }
      if (error && isBenignPlayRejection(error)) {
        setPlaying(false);
        return;
      }
      if (attempt.waitingForBlob) {
        attempt.sawFailure = true;
        return;
      }
      const action = playbackFailureAction({
        failedSrc: attempt.assignedSrc || audio.currentSrc || audio.src || '',
        networkUrl: attempt.networkUrl,
        fellBack: attempt.fellBack,
        mediaErrorCode: audio.error?.code ?? null,
      });
      if (action.type === 'ignore') return;
      if (action.type === 'fallback') {
        attempt.fellBack = true;
        attempt.assignedSrc = action.src;
        audio.src = action.src;
        audio.load();
        armAudible(audio);
        void audio.play().catch((cause: unknown) => {
          if (!loadIsCurrent(attempt.issued) || attempt.faulted) return;
          if (isBenignPlayRejection(cause)) {
            setPlaying(false);
            return;
          }
          noteUnreachable(attempt);
        });
        return;
      }
      noteUnreachable(attempt);
    },
    [armAudible, loadIsCurrent, noteUnreachable]
  );

  const startTrack = useCallback(
    (
      track: ScarcePlayableMedia,
      opts: {
        session: CollectiblesNowPlayingSession;
        replace: boolean;
        autoplay: boolean;
        reclaim?: boolean;
      }
    ) => {
      const audio = getAudio();
      const issued = issueLoad();
      const networkUrl = track.url;
      const cid = trackCidFromPlayable(track);
      const cachedBlob =
        prefersOfflinePlayback() && cid
          ? (blobUrlsRef.current.get(cid) ?? null)
          : null;
      const waitingForBlob = Boolean(
        prefersOfflinePlayback() && cid && !cachedBlob
      );
      const first = gesturePlayableSrc({
        networkUrl,
        cachedBlobUrl: cachedBlob,
      });
      const attempt = {
        issued,
        networkUrl,
        assignedSrc: first,
        fellBack: false,
        waitingForBlob,
        faulted: false,
        sawFailure: false,
      };
      attemptRef.current = attempt;
      if (opts.replace && audio.currentSrc !== first && audio.src !== first) {
        audio.src = first;
        audio.load();
      }
      if (opts.autoplay) {
        setPlaybackFault(null);
        setEngaged(true);
        armAudible(audio);
        if (opts.reclaim && typeof document !== 'undefined') {
          reclaimSpeakersForLauncher(document);
        }
        void audio.play().catch((cause: unknown) => {
          failPlayback(audio, cause);
        });
      }
      if (!waitingForBlob) return;
      void resolveSrc(track).then((src) => {
        if (!loadIsCurrent(issued) || sessionRef.current !== opts.session) {
          return;
        }
        attempt.waitingForBlob = false;
        if (cid && src.startsWith('blob:')) blobUrlsRef.current.set(cid, src);
        if (src.startsWith('blob:')) attempt.assignedSrc = src;
        if (
          src.startsWith('blob:') &&
          audio.src !== src &&
          audio.currentSrc !== src
        ) {
          audio.src = src;
          audio.load();
          if (opts.autoplay) {
            armAudible(audio);
            void audio.play().catch((cause: unknown) => {
              failPlayback(audio, cause);
            });
          }
          return;
        }
        if (attempt.sawFailure) failPlayback(audio);
      });
    },
    [
      armAudible,
      failPlayback,
      getAudio,
      issueLoad,
      loadIsCurrent,
      prefersOfflinePlayback,
      resolveSrc,
    ]
  );

  // Audible video (a scarce, a post, a message) borrows the dock.
  // Create-drop preview sets data-os-dock-borrow and handles itself.
  useEffect(() => {
    const active = new Set<HTMLMediaElement>();
    let holding = false;
    let resumeTimer = 0;
    let resumeGeneration = 0;

    const foreign = (target: EventTarget | null): HTMLMediaElement | null => {
      if (!(target instanceof HTMLMediaElement)) return null;
      if (target === audioRef.current) return null;
      if (target.dataset.osDockBorrow) return null;
      return target;
    };

    const audible = (media: HTMLMediaElement) =>
      !media.muted && media.volume > 0 && !media.paused && !media.ended;

    const apply = () => {
      const audio = audioRef.current;
      const next = nextDockHoldForForeignMedia({
        dockPaused: audio ? audio.paused : true,
        holdingDock: holding,
        activeForeign: active.size,
      });
      // Keep the hold until the song actually starts. Clearing it while a
      // post is still claiming the speakers would forget to resume.
      if (next.resumeDock && speakerClaimPending(document)) {
        window.clearTimeout(resumeTimer);
        resumeTimer = window.setTimeout(apply, 50);
        return;
      }
      holding = next.holdingDock;
      if (next.pauseDock) audio?.pause();
      if (next.resumeDock && audio) {
        armAudible(audio);
        // Explicit so a still-open media face does not treat this as a
        // covered passive copy and stop it. The face stays on screen, muted.
        void startJoinedMedia(audio, 'explicit')
          .then(() => {
            if (active.size > 0 && !audio.paused) {
              holding = true;
              audio.pause();
            }
          })
          .catch(() => setPlaying(false));
      }
    };

    const cancelResume = () => {
      resumeGeneration += 1;
      if (!resumeTimer) return;
      window.clearTimeout(resumeTimer);
      resumeTimer = 0;
    };

    const release = (media: HTMLMediaElement) => {
      if (!active.delete(media)) return;
      cancelResume();
      if (active.size > 0) {
        apply();
        return;
      }
      // Same turn as the close click, so the song is allowed to play again.
      const generation = resumeGeneration;
      queueMicrotask(() => {
        if (generation !== resumeGeneration) return;
        if (active.size > 0) return;
        apply();
      });
    };

    const takeSpeakers = (media: HTMLMediaElement) => {
      cancelResume();
      // One post holds the speakers. A film already paused under a reply
      // is not still holding them, so a later pause can bring the song back.
      for (const node of [...active]) {
        if (node === media) continue;
        active.delete(node);
        if (!node.paused && !node.ended) node.pause();
      }
      active.add(media);
      apply();
    };

    const onPlay = (event: Event) => {
      const media = foreign(event.target);
      if (!media || !audible(media)) return;
      takeSpeakers(media);
    };

    const onStop = (event: Event) => {
      const media = foreign(event.target);
      if (!media) return;
      // Swapping src pauses the element. That is not the post ending.
      if (speakerIsReloading(media)) {
        media.removeAttribute(SPEAKER_RELOADING_ATTR);
        return;
      }
      release(media);
    };

    const onVolume = (event: Event) => {
      const media = foreign(event.target);
      if (!media) return;
      if (audible(media)) {
        takeSpeakers(media);
        return;
      }
      release(media);
    };

    setDockBorrowListener((media, phase) => {
      if (media === audioRef.current || media.dataset.osDockBorrow) return;
      if (phase === 'start') {
        takeSpeakers(media);
        return;
      }
      release(media);
    });

    const dock = audioRef.current;
    const onDockPlay = () => {
      // The chip started the song itself. The next post has to be able to pause it.
      if (active.size === 0) holding = false;
    };
    dock?.addEventListener('play', onDockPlay);

    document.addEventListener('play', onPlay, true);
    document.addEventListener('pause', onStop, true);
    document.addEventListener('ended', onStop, true);
    document.addEventListener('volumechange', onVolume, true);
    return () => {
      cancelResume();
      setDockBorrowListener(null);
      dock?.removeEventListener('play', onDockPlay);
      document.removeEventListener('play', onPlay, true);
      document.removeEventListener('pause', onStop, true);
      document.removeEventListener('ended', onStop, true);
      document.removeEventListener('volumechange', onVolume, true);
    };
  }, [armAudible]);

  useEffect(() => {
    const audio = getAudio();
    const onPlay = () => {
      setPlaying(true);
      setEngaged(true);
      setPlaybackFault(null);
    };
    const onPause = () => setPlaying(false);
    const onError = () => {
      failPlayback(audio);
    };
    const onEnded = () => {
      const current = sessionRef.current;
      const index = activeIndexRef.current;
      if (!current) {
        setPlaying(false);
        return;
      }
      void (async () => {
        const restrict =
          Boolean(current.localOnly) || navigator.onLine === false;
        let next = index + 1;
        while (next < current.tracks.length) {
          const track = current.tracks[next];
          if (!track || !isRenderablePostAudioMime(track.mime)) {
            next += 1;
            continue;
          }
          if (restrict) {
            const cid = trackCidFromPlayable(track);
            if (!cid || !(await isTrackCached(cid))) {
              next += 1;
              continue;
            }
          }
          if (sessionRef.current !== current) return;
          activeIndexRef.current = next;
          setActiveIndex(next);
          persistNowPlayingSession({
            ...current,
            activeIndex: next,
          });
          startTrack(track, {
            session: current,
            replace: true,
            autoplay: true,
          });
          return;
        }
        setPlaying(false);
      })();
    };
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    return () => {
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, [failPlayback, getAudio, startTrack]);

  const ensureSession = useCallback(
    (next: CollectiblesNowPlayingSession) => {
      const audio = getAudio();
      const prev = sessionRef.current;
      if (
        !shouldAdoptPlaybackSession({
          currentId: prev?.collectionId ?? null,
          nextId: next.collectionId,
        })
      ) {
        return;
      }
      const sameCollection =
        prev != null && prev.collectionId === next.collectionId;
      const sameTracks =
        sameCollection &&
        tracksSignature(prev!.tracks) === tracksSignature(next.tracks);
      const sameMeta =
        sameTracks &&
        prev!.title === next.title &&
        (prev!.poster ?? null) === (next.poster ?? null);

      // No-op when nothing changed — avoids setState loops from mount effects.
      if (sameMeta) {
        if (prev?.localOnly) {
          const live = { ...next, localOnly: false };
          sessionRef.current = live;
          setSession(live);
        }
        persistNowPlayingSession({
          ...next,
          localOnly: false,
          activeIndex: activeIndexRef.current,
        });
        return;
      }

      // Same drop, different track-list shape (e.g. Buy sheet hydrates fewer
      // playables than the album page) — keep playback; prefer the richer list.
      if (sameCollection) {
        const tracks =
          next.tracks.length >= prev!.tracks.length
            ? next.tracks
            : prev!.tracks;
        const live = { ...next, tracks, localOnly: false };
        sessionRef.current = live;
        setSession(live);
        persistNowPlayingSession({
          ...live,
          activeIndex: activeIndexRef.current,
        });
        return;
      }

      const live = { ...next, localOnly: false };
      sessionRef.current = live;
      setSession(live);
      persistNowPlayingSession({
        ...live,
        activeIndex: 0,
      });
      activeIndexRef.current = 0;
      setActiveIndex(0);
      const first = next.tracks[0];
      if (first && isRenderablePostAudioMime(first.mime)) {
        const issued = issueLoad();
        void resolveSrc(first).then((src) => {
          if (!loadIsCurrent(issued) || sessionRef.current !== live) return;
          // A Listen tap may already be playing this URL. Reloading would cut it.
          if (audio.currentSrc === src || audio.src === src) return;
          audio.src = src;
          audio.load();
        });
      }
    },
    [getAudio, issueLoad, loadIsCurrent, resolveSrc]
  );

  const playSession = useCallback(
    (next: CollectiblesNowPlayingSession) => {
      const audio = getAudio();
      const live = { ...next, localOnly: false };
      const switching = sessionRef.current?.collectionId !== live.collectionId;
      const startIndex = openingTrackIndex(live.startIndex, live.tracks.length);
      sessionRef.current = live;
      setSession(live);
      activeIndexRef.current = startIndex;
      setActiveIndex(startIndex);
      persistNowPlayingSession({ ...live, activeIndex: startIndex });
      const track = live.tracks[startIndex];
      if (!track || !isRenderablePostAudioMime(track.mime)) return;
      if (switching && !audio.paused) audio.pause();
      startTrack(track, {
        session: live,
        replace: true,
        autoplay: true,
      });
    },
    [getAudio, startTrack]
  );

  const setTrack = useCallback(
    (index: number, autoplay = false) => {
      const current = sessionRef.current;
      const audio = getAudio();
      if (!current) return;
      const track = current.tracks[index];
      if (!track || !isRenderablePostAudioMime(track.mime)) return;
      const indexChanged = index !== activeIndexRef.current;
      if (indexChanged) {
        activeIndexRef.current = index;
        setActiveIndex(index);
      }
      persistNowPlayingSession({ ...current, activeIndex: index });
      const replace = shouldApplyPlaybackSrc({
        mode: 'if-needed',
        indexChanged,
        hasSrc: Boolean(audio.src),
      });
      if (!replace) {
        if (!autoplay) return;
        setPlaybackFault(null);
        setEngaged(true);
        armAudible(audio);
        void audio.play().catch((cause: unknown) => {
          failPlayback(audio, cause);
        });
        return;
      }
      startTrack(track, {
        session: current,
        replace: true,
        autoplay,
      });
    },
    [armAudible, failPlayback, getAudio, startTrack]
  );

  const toggle = useCallback((): Promise<void> => {
    const audio = getAudio();
    const current = sessionRef.current;
    if (!current) return Promise.resolve();
    if (!audio.paused) {
      audio.pause();
      return Promise.resolve();
    }
    const track = current.tracks[activeIndexRef.current] ?? current.tracks[0];
    if (!audio.src) {
      if (!track) return Promise.resolve();
      startTrack(track, {
        session: current,
        replace: true,
        autoplay: true,
        reclaim: true,
      });
      return Promise.resolve();
    }
    const srcNow = audio.currentSrc || audio.src;
    if (!attemptRef.current && track) {
      const issued = issueLoad();
      attemptRef.current = {
        issued,
        networkUrl: track.url,
        assignedSrc: srcNow,
        fellBack: !srcNow.startsWith('blob:'),
        waitingForBlob: false,
        faulted: false,
        sawFailure: false,
      };
    }
    const failedBlob =
      attemptRef.current?.faulted && srcNow.startsWith('blob:');
    const network = attemptRef.current?.networkUrl || track?.url || '';
    if (failedBlob && network && !network.startsWith('blob:')) {
      const issued = issueLoad();
      attemptRef.current = {
        issued,
        networkUrl: network,
        assignedSrc: network,
        fellBack: true,
        waitingForBlob: false,
        faulted: false,
        sawFailure: false,
      };
      audio.src = network;
      audio.load();
    } else if (attemptRef.current) {
      attemptRef.current.faulted = false;
    }
    setPlaybackFault(null);
    setEngaged(true);
    armAudible(audio);
    // The chip is an ask for this song. Pause or silence whatever else
    // is audible first, so the two never play together.
    reclaimSpeakersForLauncher(document);
    return audio.play().catch((cause: unknown) => {
      failPlayback(audio, cause);
    });
  }, [armAudible, failPlayback, getAudio, issueLoad, startTrack]);

  const pause = useCallback(() => {
    getAudio().pause();
  }, [getAudio]);

  const seek = useCallback(
    (seconds: number) => {
      const audio = getAudio();
      if (!Number.isFinite(seconds)) return;
      audio.currentTime = Math.max(0, seconds);
    },
    [getAudio]
  );

  const stop = useCallback(() => {
    const audio = getAudio();
    attemptRef.current = null;
    setPlaybackFault(null);
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    sessionRef.current = null;
    activeIndexRef.current = 0;
    setSession(null);
    setActiveIndex(0);
    setPlaying(false);
    setEngaged(false);
    clearPersistedNowPlayingSession();
    for (const url of blobUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current.clear();
  }, [getAudio]);

  const skip = useCallback(
    (delta: -1 | 1) => {
      const current = sessionRef.current;
      const audio = getAudio();
      if (!current) return;
      // Same restart window as the listen player.
      if (delta < 0 && audio.currentTime > 3) {
        audio.currentTime = 0;
        return;
      }
      const restrict =
        Boolean(current.localOnly) ||
        (typeof navigator !== 'undefined' && navigator.onLine === false);
      void (async () => {
        let index = activeIndexRef.current + delta;
        while (index >= 0 && index < current.tracks.length) {
          const track = current.tracks[index];
          if (!track || !isRenderablePostAudioMime(track.mime)) {
            index += delta;
            continue;
          }
          if (restrict) {
            const cid = trackCidFromPlayable(track);
            if (!cid || !(await isTrackCached(cid))) {
              index += delta;
              continue;
            }
          }
          if (sessionRef.current !== current) return;
          setTrack(index, true);
          return;
        }
        if (delta < 0 && sessionRef.current === current) {
          audio.currentTime = 0;
        }
      })();
    },
    [getAudio, setTrack]
  );

  useEffect(() => {
    const api = readMediaSession();
    if (!api) return;
    if (session && engaged) {
      const track = session.tracks[activeIndex] ?? session.tracks[0];
      const title =
        track?.title?.trim() || session.title.trim() || 'Now playing';
      bindNowPlayingMediaSession(
        api,
        {
          title,
          artist: track?.artist?.trim() || '',
          album: session.title.trim(),
          artwork: session.poster,
          hasQueue: nowPlayingAudioQueue(session.tracks),
        },
        {
          play: () => {
            if (!getAudio().paused) return;
            void toggle();
          },
          pause,
          stop,
          seekTo: seek,
          previousTrack: () => skip(-1),
          nextTrack: () => skip(1),
        }
      );
    } else {
      clearNowPlayingMediaSession(api);
    }
    return () => {
      clearNowPlayingMediaSession(api);
    };
  }, [
    activeIndex,
    engaged,
    getAudio,
    pause,
    seek,
    session,
    skip,
    stop,
    toggle,
  ]);

  useEffect(() => {
    const api = readMediaSession();
    if (!api || !session || !engaged) return;
    // Track changes clear playbackState in the metadata effect's cleanup.
    publishNowPlayingPlaybackState(api, playing);
  }, [activeIndex, engaged, playing, session]);

  useEffect(() => {
    const api = readMediaSession();
    if (!api || !session || !engaged) return;
    const audio = getAudio();
    const publish = () => {
      publishNowPlayingPosition(
        api,
        audio.duration,
        audio.currentTime,
        audio.playbackRate
      );
    };
    audio.addEventListener('timeupdate', publish);
    audio.addEventListener('durationchange', publish);
    audio.addEventListener('seeked', publish);
    publish();
    return () => {
      audio.removeEventListener('timeupdate', publish);
      audio.removeEventListener('durationchange', publish);
      audio.removeEventListener('seeked', publish);
    };
  }, [activeIndex, engaged, getAudio, session]);

  useEffect(() => {
    const saved = readPersistedNowPlayingSession();
    if (!saved || sessionRef.current) return;
    let cancelled = false;
    void (async () => {
      const audio = getAudio();
      const cids = saved.tracks
        .map((track) => trackCidFromPlayable(track))
        .filter((cid): cid is string => Boolean(cid));
      const cached = await cachedTrackCids(cids);
      if (cancelled || cached.size === 0) return;
      let index = Math.min(
        Math.max(0, saved.activeIndex),
        Math.max(0, saved.tracks.length - 1)
      );
      const indexCid = trackCidFromPlayable(saved.tracks[index] ?? {});
      if (!indexCid || !cached.has(indexCid)) {
        const fallback = saved.tracks.findIndex((track) => {
          const cid = trackCidFromPlayable(track);
          return Boolean(cid && cached.has(cid));
        });
        if (fallback < 0) return;
        index = fallback;
      }
      const track = saved.tracks[index];
      if (!track || !isRenderablePostAudioMime(track.mime)) return;
      const restored = { ...saved, localOnly: true };
      // Mark localOnly before resolve so OPFS blobs are eligible offline-first.
      sessionRef.current = restored;
      const issued = issueLoad();
      const src = await resolveSrc(track);
      if (cancelled || !loadIsCurrent(issued)) return;
      activeIndexRef.current = index;
      setSession(restored);
      setActiveIndex(index);
      setEngaged(true);
      armAudible(audio);
      audio.src = src;
      audio.load();
      attemptRef.current = {
        issued,
        networkUrl: track.url,
        assignedSrc: src,
        fellBack: false,
        waitingForBlob: false,
        faulted: false,
        sawFailure: false,
      };
    })();
    return () => {
      cancelled = true;
    };
  }, [armAudible, getAudio, issueLoad, loadIsCurrent, resolveSrc]);

  const value = useMemo(
    () => ({
      session,
      activeIndex,
      playing,
      engaged,
      playbackFault,
      getAudio,
      ensureSession,
      playSession,
      setTrack,
      toggle,
      pause,
      seek,
      skip,
      stop,
    }),
    [
      session,
      activeIndex,
      playing,
      engaged,
      playbackFault,
      getAudio,
      ensureSession,
      playSession,
      setTrack,
      toggle,
      pause,
      seek,
      skip,
      stop,
    ]
  );

  return (
    <CollectiblesNowPlayingContext.Provider value={value}>
      {children}
      {/* Keep the host in the document — detached `new Audio()` can advance
          currentTime with no audible output on some browsers. */}
      <audio
        ref={(node) => {
          if (node) audioRef.current = node;
        }}
        preload="metadata"
        className="collectibles-now-playing-host-audio"
        aria-hidden
      />
    </CollectiblesNowPlayingContext.Provider>
  );
}

export function useCollectiblesNowPlaying() {
  const context = useContext(CollectiblesNowPlayingContext);
  if (!context) {
    throw new Error(
      'useCollectiblesNowPlaying must be used within CollectiblesNowPlayingProvider'
    );
  }
  return context;
}

export function useCollectiblesNowPlayingOptional() {
  return useContext(CollectiblesNowPlayingContext);
}
