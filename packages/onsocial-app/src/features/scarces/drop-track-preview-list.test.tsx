// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DropTrackPreviewList } from './drop-track-preview-list';

function mp3(name: string): File {
  return new File(['audio'], name, { type: 'audio/mpeg' });
}

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:track');
  URL.revokeObjectURL = vi.fn();
  HTMLMediaElement.prototype.pause = vi.fn();
  HTMLMediaElement.prototype.load = vi.fn();
});

afterEach(() => {
  cleanup();
});

function toggle(name: string) {
  return screen
    .getByRole('button', { name: `Remove ${name}` })
    .closest('li')!
    .querySelector<HTMLButtonElement>('.drop-track-lyrics-toggle button')!;
}

describe('DropTrackPreviewList lyrics', () => {
  it('keeps an open editor on its track when a track above is removed', () => {
    const files = [mp3('night.wav'), mp3('alpha.wav'), mp3('bravo.wav')];
    const lyrics = ['', 'alpha words', ''];
    const props = {
      onRemove: vi.fn(),
      onLyricsChange: vi.fn(),
    };
    const { rerender } = render(
      <DropTrackPreviewList files={files} lyrics={lyrics} {...props} />
    );

    fireEvent.click(toggle('alpha'));
    expect(screen.getByLabelText('Lyrics for alpha')).toBeTruthy();

    rerender(
      <DropTrackPreviewList
        files={files.slice(1)}
        lyrics={lyrics.slice(1)}
        {...props}
      />
    );

    expect(
      (screen.getByLabelText('Lyrics for alpha') as HTMLTextAreaElement).value
    ).toBe('alpha words');
    expect(screen.queryByLabelText('Lyrics for bravo')).toBeNull();
    expect(toggle('alpha').getAttribute('aria-expanded')).toBe('true');
    expect(toggle('bravo').getAttribute('aria-expanded')).toBe('false');
  });

  it('marks timed lyrics in the counter', () => {
    render(
      <DropTrackPreviewList
        files={[mp3('alpha.wav')]}
        lyrics={['[00:01.00]hello']}
        onRemove={vi.fn()}
        onLyricsChange={vi.fn()}
      />
    );
    fireEvent.click(toggle('alpha'));
    expect(screen.getByText(/^Timed · 15 \/ 8,000$/)).toBeTruthy();
  });
});
