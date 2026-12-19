/** @vitest-environment jsdom */

import { act, cleanup, render, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CollectiblesNowPlayingProvider,
  useCollectiblesNowPlaying,
  type CollectiblesNowPlayingSession,
} from '@/contexts/collectibles-now-playing-context';
import { PLAYBACK_UNREACHABLE_COPY } from '@/lib/playback-load';
import * as offline from '@/lib/collectibles-offline';

class FakeMetadata {
  constructor(readonly init: MediaMetadataInit) {}
}

const album: CollectiblesNowPlayingSession = {
  collectionId: 'night-drive',
  title: 'Night Drive',
  poster: 'https://example.com/cover.jpg',
  tracks: [
    {
      url: 'https://example.com/one.mp3',
      mime: 'audio/mpeg',
      title: 'One',
      artist: 'Alice',
    },
    {
      url: 'https://example.com/two.mp3',
      mime: 'audio/mpeg',
      title: 'Two',
      artist: 'Alice',
    },
  ],
};

const single: CollectiblesNowPlayingSession = {
  collectionId: 'postcard-note',
  title: 'Postcard Note',
  poster: null,
  tracks: [
    { url: 'https://example.com/note.mp3', mime: 'audio/mpeg', title: 'Note' },
  ],
};

function Harness({
  onReady,
}: {
  onReady: (api: ReturnType<typeof useCollectiblesNowPlaying>) => void;
}) {
  const api = useCollectiblesNowPlaying();
  useEffect(() => {
    onReady(api);
  }, [api, onReady]);
  return null;
}

describe('CollectiblesNowPlayingProvider media session', () => {
  const actions = new Map<string, MediaSessionActionHandler | null>();
  const positions: MediaPositionState[] = [];
  let metadata: MediaMetadata | null = null;
  let playbackState: MediaSessionPlaybackState = 'none';
  let originalPlay: HTMLMediaElement['play'];
  let originalPause: HTMLMediaElement['pause'];
  let originalLoad: HTMLMediaElement['load'];

  beforeEach(() => {
    localStorage.clear();
    actions.clear();
    positions.length = 0;
    metadata = null;
    playbackState = 'none';
    vi.stubGlobal('MediaMetadata', FakeMetadata);
    const session = {
      get metadata() {
        return metadata;
      },
      set metadata(next: MediaMetadata | null) {
        metadata = next;
      },
      get playbackState() {
        return playbackState;
      },
      set playbackState(next: MediaSessionPlaybackState) {
        playbackState = next;
      },
      setActionHandler(
        action: MediaSessionAction,
        handler: MediaSessionActionHandler | null
      ) {
        actions.set(action, handler);
      },
      setPositionState(state?: MediaPositionState) {
        if (state && Number.isFinite(state.duration)) positions.push(state);
      },
    };
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: session,
    });
    originalPlay = HTMLMediaElement.prototype.play;
    originalPause = HTMLMediaElement.prototype.pause;
    originalLoad = HTMLMediaElement.prototype.load;
    HTMLMediaElement.prototype.load = function load() {};
    HTMLMediaElement.prototype.play = function play() {
      Object.defineProperty(this, 'paused', {
        configurable: true,
        get: () => false,
      });
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };
    HTMLMediaElement.prototype.pause = function pause() {
      Object.defineProperty(this, 'paused', {
        configurable: true,
        get: () => true,
      });
      this.dispatchEvent(new Event('pause'));
    };
  });

  afterEach(() => {
    cleanup();
    HTMLMediaElement.prototype.play = originalPlay;
    HTMLMediaElement.prototype.pause = originalPause;
    HTMLMediaElement.prototype.load = originalLoad;
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      value: true,
    });
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function mount() {
    let api: ReturnType<typeof useCollectiblesNowPlaying> | null = null;
    render(
      <CollectiblesNowPlayingProvider>
        <Harness
          onReady={(next) => {
            api = next;
          }}
        />
      </CollectiblesNowPlayingProvider>
    );
    await waitFor(() => expect(api).not.toBeNull());
    return () => api!;
  }

  it('publishes lock-screen metadata and clears it on stop', async () => {
    const read = await mount();
    const audio = document.querySelector(
      'audio.collectibles-now-playing-host-audio'
    ) as HTMLAudioElement;
    let time = 12;
    Object.defineProperty(audio, 'duration', {
      configurable: true,
      get: () => 90,
    });
    Object.defineProperty(audio, 'currentTime', {
      configurable: true,
      get: () => time,
      set: (next: number) => {
        time = next;
      },
    });

    await act(async () => {
      read().playSession(album);
    });

    await waitFor(() => {
      expect(metadata).toBeInstanceOf(FakeMetadata);
    });
    expect((metadata as unknown as FakeMetadata).init).toMatchObject({
      title: 'One',
      artist: 'Alice',
      album: 'Night Drive',
      artwork: [{ src: 'https://example.com/cover.jpg' }],
    });
    expect(playbackState).toBe('playing');
    expect(typeof actions.get('play')).toBe('function');
    expect(typeof actions.get('pause')).toBe('function');
    expect(typeof actions.get('stop')).toBe('function');
    expect(typeof actions.get('seekto')).toBe('function');
    expect(typeof actions.get('previoustrack')).toBe('function');
    expect(typeof actions.get('nexttrack')).toBe('function');
    await waitFor(() => {
      expect(positions.some((state) => state.duration === 90)).toBe(true);
    });

    await act(async () => {
      actions.get('seekto')?.({ action: 'seekto', seekTime: 30 });
    });
    expect(time).toBe(30);

    await act(async () => {
      actions.get('nexttrack')?.({ action: 'nexttrack' });
    });
    await waitFor(() => {
      expect((metadata as unknown as FakeMetadata).init.title).toBe('Two');
    });

    await act(async () => {
      read().stop();
    });
    await waitFor(() => {
      expect(metadata).toBeNull();
    });
    expect(playbackState).toBe('none');
    expect(actions.get('play')).toBeNull();
    expect(actions.get('nexttrack')).toBeNull();
  });

  it('omits previous and next for a single track', async () => {
    const read = await mount();
    await act(async () => {
      read().playSession(single);
    });
    await waitFor(() => {
      expect(metadata).toBeInstanceOf(FakeMetadata);
    });
    expect(actions.get('previoustrack')).toBeNull();
    expect(actions.get('nexttrack')).toBeNull();
    expect(typeof actions.get('stop')).toBe('function');
  });

  it('restarts a track past three seconds and steps back before that', async () => {
    const read = await mount();
    const audio = document.querySelector(
      'audio.collectibles-now-playing-host-audio'
    ) as HTMLAudioElement;
    let time = 8;
    Object.defineProperty(audio, 'currentTime', {
      configurable: true,
      get: () => time,
      set: (next: number) => {
        time = next;
      },
    });
    await act(async () => {
      read().playSession(album);
    });
    await waitFor(() => expect(read().playing).toBe(true));

    await act(async () => {
      read().skip(-1);
    });
    expect(time).toBe(0);
    expect(read().activeIndex).toBe(0);

    time = 1;
    await act(async () => {
      read().skip(1);
    });
    await waitFor(() => expect(read().activeIndex).toBe(1));

    time = 1;
    await act(async () => {
      read().skip(-1);
    });
    await waitFor(() => expect(read().activeIndex).toBe(0));
  });

  it('does nothing when mediaSession is unavailable', async () => {
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      get() {
        return undefined;
      },
    });
    const read = await mount();
    await act(async () => {
      read().playSession(single);
    });
    await waitFor(() => expect(read().engaged).toBe(true));
    expect(metadata).toBeNull();
    await act(async () => {
      read().stop();
    });
    expect(read().session).toBeNull();
  });

  it('calls play in the tap, before any offline URL lookup', async () => {
    const read = await mount();
    const audio = document.querySelector(
      'audio.collectibles-now-playing-host-audio'
    ) as HTMLAudioElement;
    const resolve = vi
      .spyOn(offline, 'resolvePlayableSrc')
      .mockImplementation(() => new Promise(() => {}));
    let playedInTurn = false;
    HTMLMediaElement.prototype.play = function play() {
      playedInTurn = true;
      return Promise.resolve();
    };

    await act(async () => {
      read().playSession(album);
      expect(playedInTurn).toBe(true);
      expect(audio.src).toContain('one.mp3');
      expect(resolve).not.toHaveBeenCalled();
    });
  });

  it('falls back to the network URL when a cached blob fails', async () => {
    const read = await mount();
    const audio = document.querySelector(
      'audio.collectibles-now-playing-host-audio'
    ) as HTMLAudioElement;
    vi.spyOn(offline, 'resolvePlayableSrc').mockResolvedValue(
      'blob:http://localhost/one'
    );
    Object.defineProperty(navigator, 'onLine', {
      configurable: true,
      get: () => false,
    });
    const srcs: string[] = [];
    HTMLMediaElement.prototype.play = function play() {
      srcs.push(this.src);
      Object.defineProperty(this, 'paused', {
        configurable: true,
        get: () => false,
      });
      this.dispatchEvent(new Event('play'));
      return Promise.resolve();
    };

    await act(async () => {
      read().playSession({
        ...album,
        tracks: [
          {
            ...album.tracks[0]!,
            cid: 'bafkreigdabcdefghijklmnopqrstuvwx',
          },
          album.tracks[1]!,
        ],
      });
    });
    await waitFor(() => {
      expect(srcs.some((src) => src.startsWith('blob:'))).toBe(true);
    });
    expect(srcs[0]).toContain('one.mp3');

    await act(async () => {
      audio.dispatchEvent(new Event('error'));
    });
    await waitFor(() => {
      expect(audio.src).toContain('one.mp3');
    });
    expect(read().playbackFault).toBeNull();
  });

  it('shows a retry line only when the network file cannot play', async () => {
    const read = await mount();
    const audio = document.querySelector(
      'audio.collectibles-now-playing-host-audio'
    ) as HTMLAudioElement;
    await act(async () => {
      read().playSession(album);
    });
    await act(async () => {
      audio.dispatchEvent(new Event('error'));
    });
    await waitFor(() => {
      expect(read().playbackFault).toBe(PLAYBACK_UNREACHABLE_COPY);
    });
  });

  it('stays quiet when the tap is blocked', async () => {
    const read = await mount();
    HTMLMediaElement.prototype.play = function play() {
      return Promise.reject(new DOMException('blocked', 'NotAllowedError'));
    };
    await act(async () => {
      read().playSession(album);
    });
    await waitFor(() => {
      expect(read().playing).toBe(false);
    });
    expect(read().playbackFault).toBeNull();
  });
});
