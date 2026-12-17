import { isRenderablePostAudioMime } from '@/lib/post-media';

/** Lock-screen / system media snapshot. `null` clears the session. */
export interface NowPlayingMediaSessionSnapshot {
  title: string;
  artist: string;
  album: string;
  artwork: string | null;
  /** More than one playable audio track — register previous/next. */
  hasQueue: boolean;
}

export interface NowPlayingMediaSessionHandlers {
  play: () => void;
  pause: () => void;
  stop: () => void;
  seekTo: (seconds: number) => void;
  previousTrack: () => void;
  nextTrack: () => void;
}

const SESSION_ACTIONS = [
  'play',
  'pause',
  'stop',
  'seekto',
  'previoustrack',
  'nexttrack',
] as const satisfies readonly MediaSessionAction[];

export function readMediaSession(): MediaSession | null {
  if (typeof navigator === 'undefined') return null;
  try {
    return navigator.mediaSession ?? null;
  } catch {
    return null;
  }
}

/** True when previous/next belong on the lock screen and in the drawer. */
export function nowPlayingAudioQueue(
  tracks: readonly { mime?: string | null }[]
): boolean {
  let count = 0;
  for (const track of tracks) {
    if (!isRenderablePostAudioMime(track.mime)) continue;
    count += 1;
    if (count > 1) return true;
  }
  return false;
}

/** Another renderable audio track exists in `delta`'s direction. */
export function nowPlayingHasNeighbor(
  tracks: readonly { mime?: string | null }[],
  index: number,
  delta: -1 | 1
): boolean {
  for (
    let cursor = index + delta;
    cursor >= 0 && cursor < tracks.length;
    cursor += delta
  ) {
    const track = tracks[cursor];
    if (track && isRenderablePostAudioMime(track.mime)) return true;
  }
  return false;
}

function setAction(
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null
): void {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // This browser does not support the action.
  }
}

/** Drop metadata, handlers, playback state, and the playhead. */
export function clearNowPlayingMediaSession(
  session: MediaSession | null
): void {
  if (!session) return;
  for (const action of SESSION_ACTIONS) setAction(session, action, null);
  try {
    session.metadata = null;
  } catch {
    // Ignore a locked metadata slot.
  }
  try {
    session.playbackState = 'none';
  } catch {
    // Ignore.
  }
  try {
    session.setPositionState();
  } catch {
    // Ignore.
  }
}

function assignMetadata(
  session: MediaSession,
  snapshot: NowPlayingMediaSessionSnapshot,
  artwork: string
): void {
  session.metadata = new MediaMetadata({
    title: snapshot.title,
    artist: snapshot.artist,
    album: snapshot.album,
    ...(artwork ? { artwork: [{ src: artwork }] } : {}),
  });
}

/**
 * Publish title / artwork / handlers. Playback state and position stay
 * separate so play/pause and `timeupdate` do not rebuild this.
 */
export function bindNowPlayingMediaSession(
  session: MediaSession | null,
  snapshot: NowPlayingMediaSessionSnapshot | null,
  handlers: NowPlayingMediaSessionHandlers
): void {
  if (!session) return;
  if (!snapshot) {
    clearNowPlayingMediaSession(session);
    return;
  }
  const artwork = snapshot.artwork?.trim() || '';
  try {
    assignMetadata(session, snapshot, artwork);
  } catch {
    // A rejected cover must not drop the title. A missing MediaMetadata
    // throws again and is ignored.
    try {
      assignMetadata(session, snapshot, '');
    } catch {
      // MediaMetadata is unavailable.
    }
  }
  setAction(session, 'play', () => {
    handlers.play();
  });
  setAction(session, 'pause', () => {
    handlers.pause();
  });
  setAction(session, 'stop', () => {
    handlers.stop();
  });
  setAction(session, 'seekto', (details) => {
    const time = details.seekTime;
    if (typeof time !== 'number' || !Number.isFinite(time)) return;
    try {
      handlers.seekTo(time);
    } catch {
      // currentTime before metadata throws InvalidStateError.
    }
  });
  setAction(
    session,
    'previoustrack',
    snapshot.hasQueue ? () => handlers.previousTrack() : null
  );
  setAction(
    session,
    'nexttrack',
    snapshot.hasQueue ? () => handlers.nextTrack() : null
  );
}

/** Play / pause only. Does not touch metadata or action handlers. */
export function publishNowPlayingPlaybackState(
  session: MediaSession | null,
  playing: boolean
): void {
  if (!session) return;
  try {
    session.playbackState = playing ? 'playing' : 'paused';
  } catch {
    // Ignore.
  }
}

/** Lock-screen playhead. Skipped when duration is not a finite length. */
export function publishNowPlayingPosition(
  session: MediaSession | null,
  duration: number,
  position: number,
  playbackRate: number
): void {
  if (!session) return;
  if (!Number.isFinite(duration) || duration <= 0) return;
  if (!Number.isFinite(position)) return;
  const rate =
    Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;
  const capped = Math.min(Math.max(0, position), duration);
  try {
    session.setPositionState({
      duration,
      playbackRate: rate,
      position: capped,
    });
  } catch {
    // A browser can reject a position that races the element.
  }
}
