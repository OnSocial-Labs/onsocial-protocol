/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CollectiblesNowPlayingDockChip } from '@/components/os/collectibles-now-playing-dock-chip';

const harness = vi.hoisted(() => ({
  push: vi.fn(),
  pathname: { current: '/drops' },
  toggle: vi.fn(async () => undefined),
  stop: vi.fn(),
  seek: vi.fn(),
  skip: vi.fn(),
  playing: true,
  playbackFault: null as string | null,
  activeIndex: 0,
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
  ] as {
    url: string;
    mime: string;
    title: string;
    artist?: string;
    lyrics?: string;
  }[],
}));

vi.mock('next/navigation', () => ({
  usePathname: () => harness.pathname.current,
  useRouter: () => ({
    push: harness.push,
    replace: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock('@/contexts/collectibles-now-playing-context', () => ({
  useCollectiblesNowPlayingOptional: () => ({
    session: {
      collectionId: 'night-drive',
      title: 'Night Drive',
      poster: 'https://example.com/cover.jpg',
      tracks: harness.tracks,
    },
    activeIndex: harness.activeIndex,
    playing: harness.playing,
    engaged: true,
    toggle: harness.toggle,
    stop: harness.stop,
    seek: harness.seek,
    skip: harness.skip,
    playbackFault: harness.playbackFault,
    getAudio: () => harnessAudio(),
  }),
}));

vi.mock('@/features/scarces/scarce-clip-player', () => ({
  ScarceClipPlayer: (props: {
    listenStartView?: string;
    persist?: { collectionId: string };
    onListenClose?: () => void;
  }) => (
    <div
      data-testid="listen"
      data-view={props.listenStartView}
      data-collection={props.persist?.collectionId}
    >
      <button type="button" onClick={props.onListenClose}>
        Back from listen
      </button>
    </div>
  ),
}));

let audio: HTMLAudioElement;

function harnessAudio(): HTMLAudioElement {
  return audio;
}

function matchMediaStub(query: string) {
  return {
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  };
}

describe('CollectiblesNowPlayingDockChip', () => {
  beforeEach(() => {
    harness.push.mockClear();
    harness.toggle.mockClear();
    harness.stop.mockClear();
    harness.seek.mockClear();
    harness.skip.mockClear();
    harness.pathname.current = '/drops';
    harness.playing = true;
    harness.playbackFault = null;
    harness.activeIndex = 0;
    harness.tracks = [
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
    ];
    audio = document.createElement('audio');
    Object.defineProperty(audio, 'duration', {
      configurable: true,
      get: () => 125,
    });
    Object.defineProperty(audio, 'currentTime', {
      configurable: true,
      writable: true,
      value: 4,
    });
    vi.stubGlobal('matchMedia', matchMediaStub);
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('opens the audio drawer on tap and does not toggle playback', async () => {
    render(<CollectiblesNowPlayingDockChip />);
    const chip = screen.getByRole('button', {
      name: /Now playing One, playing/,
    });
    fireEvent.pointerDown(chip);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(harness.toggle).not.toHaveBeenCalled();

    fireEvent.click(chip);
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeTruthy();
    expect(harness.toggle).not.toHaveBeenCalled();
    expect(screen.getByText('Alice · Night Drive')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pause One' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Previous track' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Next track' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Seek' })).toBeTruthy();
    await waitFor(() => {
      expect(screen.getByText('0:04')).toBeTruthy();
      expect(screen.getByText('2:05')).toBeTruthy();
    });
  });

  it('runs play, seek, next, and stop from the drawer', async () => {
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(
      screen.getByRole('button', { name: /Now playing One, playing/ })
    );
    await screen.findByRole('dialog');

    fireEvent.click(screen.getByRole('button', { name: 'Pause One' }));
    expect(harness.toggle).toHaveBeenCalledTimes(1);

    fireEvent.change(screen.getByRole('slider', { name: 'Seek' }), {
      target: { value: '30' },
    });
    expect(harness.seek).toHaveBeenCalledWith(30);

    fireEvent.click(screen.getByRole('button', { name: 'Next track' }));
    expect(harness.skip).toHaveBeenCalledWith(1);

    fireEvent.click(screen.getByRole('menuitem', { name: /^Stop/ }));
    expect(harness.stop).toHaveBeenCalledTimes(1);
    expect(
      screen
        .getByRole('button', { name: /Now playing One, playing/ })
        .getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('jumps to the drop and closes the drawer', async () => {
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(
      screen.getByRole('button', { name: /Now playing One, playing/ })
    );
    await screen.findByRole('dialog');
    fireEvent.click(screen.getByRole('menuitem', { name: /Jump to drop/ }));
    expect(harness.push).toHaveBeenCalledWith('/collection/night-drive', {
      scroll: false,
    });
    expect(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          'collectibles-now-playing-dock-chip.tsx'
        ),
        'utf8'
      )
    ).toContain('noteGlassSheetHistoryLeave()');
    expect(
      screen
        .getByRole('button', { name: /Now playing One, playing/ })
        .getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('hides previous and next for a single track', async () => {
    harness.tracks = [
      {
        url: 'https://example.com/note.mp3',
        mime: 'audio/mpeg',
        title: 'Note',
      },
    ];
    harness.playing = false;
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(
      screen.getByRole('button', { name: /Now playing Note, paused/ })
    );
    await screen.findByRole('dialog');
    expect(screen.getByRole('button', { name: 'Play Note' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Previous track' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Next track' })).toBeNull();
  });

  it('disables next on the last track of a queue', async () => {
    harness.activeIndex = 1;
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(
      screen.getByRole('button', { name: /Now playing Two, playing/ })
    );
    await screen.findByRole('dialog');
    expect(
      (screen.getByRole('button', { name: 'Next track' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(
      (
        screen.getByRole('button', {
          name: 'Previous track',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);
  });

  it('shows the retry line when the file cannot play', async () => {
    harness.playing = false;
    harness.playbackFault = 'Couldn’t play — tap to retry';
    render(<CollectiblesNowPlayingDockChip />);
    expect(
      screen.getByRole('button', { name: 'Couldn’t play — tap to retry' })
    ).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Couldn’t play — tap to retry' })
    );
    await screen.findByRole('dialog');
    expect(screen.getByText(/Night Drive/)).toBeTruthy();
    expect(screen.getByText(/Couldn’t play — tap to retry/)).toBeTruthy();
    expect(
      screen.getAllByRole('button', { name: 'Couldn’t play — tap to retry' })
    ).toHaveLength(2);
  });

  it('Lyrics closes the drawer and opens Listen on the lyrics view', async () => {
    harness.tracks = [
      {
        url: 'https://example.com/one.mp3',
        mime: 'audio/mpeg',
        title: 'One',
        lyrics: '[00:02.00]first light\n[00:06.00]second wind',
      },
    ];
    render(<CollectiblesNowPlayingDockChip />);
    const chip = screen.getByRole('button', {
      name: /Now playing One, playing/,
    });
    fireEvent.click(chip);
    await screen.findByRole('dialog');
    expect(screen.queryByRole('list', { name: 'Lyrics' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Lyrics' }));
    expect(chip.getAttribute('aria-expanded')).toBe('false');
    const listen = screen.getByTestId('listen');
    expect(listen.dataset.view).toBe('lyrics');
    expect(listen.dataset.collection).toBe('night-drive');
    expect(screen.queryByRole('button', { name: 'Tracks' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Back from listen' }));
    expect(screen.queryByTestId('listen')).toBeNull();
    expect(document.activeElement).toBe(chip);
  });

  it('Tracks opens Listen on the song list', async () => {
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(
      screen.getByRole('button', { name: /Now playing One, playing/ })
    );
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Lyrics' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Tracks' }));
    expect(screen.getByTestId('listen').dataset.view).toBe('tracks');
  });

  it('has no view chips for a single track without lyrics', async () => {
    harness.tracks = [
      {
        url: 'https://example.com/note.mp3',
        mime: 'audio/mpeg',
        title: 'Note',
      },
    ];
    render(<CollectiblesNowPlayingDockChip />);
    fireEvent.click(screen.getByRole('button', { name: /Now playing Note/ }));
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Lyrics' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tracks' })).toBeNull();
  });

  it('stays off the drop that is already on screen', () => {
    harness.pathname.current = '/collection/night-drive';
    const { container } = render(<CollectiblesNowPlayingDockChip />);
    expect(container.innerHTML).toBe('');
  });
});
