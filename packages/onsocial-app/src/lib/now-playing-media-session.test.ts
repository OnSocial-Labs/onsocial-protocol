import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bindNowPlayingMediaSession,
  clearNowPlayingMediaSession,
  nowPlayingAudioQueue,
  nowPlayingHasNeighbor,
  publishNowPlayingPlaybackState,
  publishNowPlayingPosition,
  readMediaSession,
  type NowPlayingMediaSessionHandlers,
} from '@/lib/now-playing-media-session';

class FakeMetadata {
  constructor(readonly init: MediaMetadataInit) {}
}

function handlers(): NowPlayingMediaSessionHandlers & {
  calls: string[];
} {
  const calls: string[] = [];
  return {
    calls,
    play: () => calls.push('play'),
    pause: () => calls.push('pause'),
    stop: () => calls.push('stop'),
    seekTo: (seconds) => calls.push(`seek:${seconds}`),
    previousTrack: () => calls.push('previous'),
    nextTrack: () => calls.push('next'),
  };
}

function fakeSession() {
  const actions = new Map<string, MediaSessionActionHandler | null>();
  const positions: MediaPositionState[] = [];
  let cleared = 0;
  const session = {
    metadata: null as MediaMetadata | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setActionHandler(
      action: string,
      handler: MediaSessionActionHandler | null
    ) {
      actions.set(action, handler);
    },
    setPositionState(state?: MediaPositionState) {
      if (!state || Object.keys(state).length === 0) {
        cleared += 1;
        return;
      }
      positions.push(state);
    },
    actions,
    positions,
    get cleared() {
      return cleared;
    },
  };
  return session;
}

describe('now playing media session', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('treats a single audio track as no queue and a second as a queue', () => {
    expect(nowPlayingAudioQueue([{ mime: 'audio/mpeg' }])).toBe(false);
    expect(
      nowPlayingAudioQueue([{ mime: 'audio/mpeg' }, { mime: 'image/jpeg' }])
    ).toBe(false);
    expect(
      nowPlayingAudioQueue([{ mime: 'audio/mpeg' }, { mime: 'audio/mp4' }])
    ).toBe(true);
    expect(nowPlayingHasNeighbor([{ mime: 'audio/mpeg' }], 0, 1)).toBe(false);
    expect(
      nowPlayingHasNeighbor(
        [{ mime: 'audio/mpeg' }, { mime: 'audio/mpeg' }],
        0,
        1
      )
    ).toBe(true);
    expect(
      nowPlayingHasNeighbor(
        [{ mime: 'audio/mpeg' }, { mime: 'audio/mpeg' }],
        0,
        -1
      )
    ).toBe(false);
  });

  it('reads nothing when mediaSession is missing', () => {
    vi.stubGlobal('navigator', {});
    expect(readMediaSession()).toBeNull();
  });

  it('publishes metadata and queue actions, then clears them', () => {
    vi.stubGlobal('MediaMetadata', FakeMetadata);
    const session = fakeSession();
    const api = handlers();
    bindNowPlayingMediaSession(
      session as unknown as MediaSession,
      {
        title: 'One',
        artist: 'Alice',
        album: 'Night Drive',
        artwork: 'https://example.com/cover.jpg',
        hasQueue: true,
      },
      api
    );
    expect(session.metadata).toBeInstanceOf(FakeMetadata);
    expect((session.metadata as unknown as FakeMetadata).init).toMatchObject({
      title: 'One',
      artist: 'Alice',
      album: 'Night Drive',
      artwork: [{ src: 'https://example.com/cover.jpg' }],
    });
    expect(session.playbackState).toBe('none');
    publishNowPlayingPlaybackState(session as unknown as MediaSession, true);
    expect(session.playbackState).toBe('playing');
    session.actions.get('play')?.({ action: 'play' });
    session.actions.get('pause')?.({ action: 'pause' });
    session.actions.get('stop')?.({ action: 'stop' });
    session.actions.get('seekto')?.({ action: 'seekto', seekTime: 12 });
    session.actions.get('seekto')?.({ action: 'seekto' });
    session.actions.get('nexttrack')?.({ action: 'nexttrack' });
    expect(api.calls).toEqual(['play', 'pause', 'stop', 'seek:12', 'next']);

    bindNowPlayingMediaSession(
      session as unknown as MediaSession,
      {
        title: 'Note',
        artist: '',
        album: 'Postcard',
        artwork: null,
        hasQueue: false,
      },
      api
    );
    expect(session.playbackState).toBe('playing');
    publishNowPlayingPlaybackState(session as unknown as MediaSession, false);
    expect(session.playbackState).toBe('paused');
    expect(session.actions.get('previoustrack')).toBeNull();
    expect(session.actions.get('nexttrack')).toBeNull();
    expect(
      (session.metadata as unknown as FakeMetadata).init.artwork
    ).toBeUndefined();

    clearNowPlayingMediaSession(session as unknown as MediaSession);
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(session.cleared).toBe(1);
    expect(session.actions.get('play')).toBeNull();
    expect(session.actions.get('stop')).toBeNull();
  });

  it('keeps the title when artwork is rejected', () => {
    class RejectCoverMetadata {
      constructor(readonly init: MediaMetadataInit) {
        if (init.artwork?.length) {
          throw new Error('bad artwork');
        }
      }
    }
    vi.stubGlobal('MediaMetadata', RejectCoverMetadata);
    const session = fakeSession();
    bindNowPlayingMediaSession(
      session as unknown as MediaSession,
      {
        title: 'One',
        artist: 'Alice',
        album: 'Night Drive',
        artwork: 'https://example.com/cover.jpg',
        hasQueue: false,
      },
      handlers()
    );
    const init = (session.metadata as unknown as RejectCoverMetadata).init;
    expect(init.title).toBe('One');
    expect(init.artist).toBe('Alice');
    expect(init.artwork).toBeUndefined();
  });

  it('does not throw when seek runs before the element can accept it', () => {
    vi.stubGlobal('MediaMetadata', FakeMetadata);
    const session = fakeSession();
    const api = handlers();
    api.seekTo = () => {
      throw new DOMException(
        'The media element has no source',
        'InvalidStateError'
      );
    };
    bindNowPlayingMediaSession(
      session as unknown as MediaSession,
      {
        title: 'One',
        artist: '',
        album: 'Night Drive',
        artwork: null,
        hasQueue: false,
      },
      api
    );
    expect(() =>
      session.actions.get('seekto')?.({ action: 'seekto', seekTime: 4 })
    ).not.toThrow();
  });

  it('sets the playhead only when duration is finite', () => {
    const session = fakeSession();
    const api = session as unknown as MediaSession;
    publishNowPlayingPosition(api, Number.NaN, 1, 1);
    publishNowPlayingPosition(api, Number.POSITIVE_INFINITY, 1, 1);
    publishNowPlayingPosition(api, 0, 1, 1);
    publishNowPlayingPosition(api, 90, 100, 0);
    expect(session.positions).toEqual([
      { duration: 90, playbackRate: 1, position: 90 },
    ]);
    publishNowPlayingPosition(null, 90, 4, 1);
    expect(session.positions).toHaveLength(1);
  });
});
