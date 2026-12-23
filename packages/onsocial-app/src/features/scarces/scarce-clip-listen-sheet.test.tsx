/** @vitest-environment jsdom */

import { useState, type ReactNode } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ScarceClipListenSheet,
  type ListenView,
} from '@/features/scarces/scarce-clip-listen-sheet';

vi.mock('@/components/os/os-media-face-shell', () => ({
  OsMediaFaceShell: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));
vi.mock('@/features/home/feed-media-thread-sheet', () => ({
  FeedFaceThreadPane: () => null,
}));
vi.mock('@/features/home/use-feed-thread-band', () => ({
  useFeedThreadBand: () => ({ band: 0, dragging: false, gripHandlers: {} }),
}));
vi.mock('@/features/home/feed-media-progress', () => ({
  ClipProgressTrack: () => null,
}));
vi.mock('@/features/scarces/scarce-clip-share-button', () => ({
  ScarceClipShareButton: () => null,
}));

function Harness({
  lyrics = <p id="view">la la</p>,
  tracks = <ol aria-label="Tracks" />,
  tracksLabel = 'Tracks',
}: {
  lyrics?: ReactNode | null;
  tracks?: ReactNode | null;
  tracksLabel?: string;
}) {
  const [view, setView] = useState<ListenView>('cover');
  return (
    <ScarceClipListenSheet
      open
      onClose={() => undefined}
      cover={null}
      albumTitle="Night Drive"
      trackTitle="One"
      playing={false}
      view={view}
      viewId="view"
      lyrics={lyrics}
      tracks={tracks}
      tracksLabel={tracksLabel}
      onViewChange={setView}
      canPrev
      canNext
      playDisabled={false}
      scrubbing={false}
      duration={90}
      elapsedRef={{ current: null }}
      railRef={{ current: null }}
      scrubInputRef={{ current: null }}
      onTogglePlay={() => undefined}
      onSkip={() => undefined}
      onScrubStart={() => undefined}
      onPreview={() => undefined}
      onCommit={() => undefined}
    />
  );
}

function listenRoot(): HTMLElement {
  return document.querySelector('.scarce-clip-listen') as HTMLElement;
}

describe('ScarceClipListenSheet views', () => {
  afterEach(() => cleanup());

  it('opens on the cover with Lyrics and Tracks chips closed', () => {
    render(<Harness />);
    expect(listenRoot().classList.contains('is-view')).toBe(false);
    expect(screen.queryByText('la la')).toBeNull();
    expect(screen.queryByRole('list', { name: 'Tracks' })).toBeNull();
    for (const name of ['Lyrics', 'Tracks']) {
      expect(
        screen.getByRole('button', { name }).getAttribute('aria-expanded')
      ).toBe('false');
    }
  });

  it('swaps the cover for lyrics, and the open chip returns to the cover', () => {
    render(<Harness />);
    const chip = screen.getByRole('button', { name: 'Lyrics' });
    fireEvent.click(chip);
    expect(screen.getByText('la la')).toBeTruthy();
    expect(listenRoot().classList.contains('is-view')).toBe(true);
    expect(chip.getAttribute('aria-expanded')).toBe('true');
    expect(screen.queryByRole('button', { name: 'Hide lyrics' })).toBeNull();

    fireEvent.click(chip);
    expect(screen.queryByText('la la')).toBeNull();
    expect(listenRoot().classList.contains('is-view')).toBe(false);
  });

  it('shows the song list under the format noun, one view at a time', () => {
    render(<Harness tracksLabel="Episodes" />);
    fireEvent.click(screen.getByRole('button', { name: 'Lyrics' }));
    fireEvent.click(screen.getByRole('button', { name: 'Episodes' }));
    expect(screen.getByRole('list', { name: 'Tracks' })).toBeTruthy();
    expect(screen.queryByText('la la')).toBeNull();
    expect(
      screen
        .getByRole('button', { name: 'Lyrics' })
        .getAttribute('aria-expanded')
    ).toBe('false');
  });

  it('has no view chips for a single track without lyrics', () => {
    render(<Harness lyrics={null} tracks={null} />);
    expect(screen.queryByRole('button', { name: 'Lyrics' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tracks' })).toBeNull();
    expect(document.querySelector('.scarce-clip-listen-views')).toBeNull();
  });
});
