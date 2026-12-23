// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPlayheadClock, ScarceLyricsView } from './scarce-lyrics-view';

const LRC = '[00:01.00]first line\n[00:05.00]second line\n[00:09.00]third line';

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn(() => ({ matches: false }))
  );
  Element.prototype.scrollTo = vi.fn();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function view(
  state: Parameters<typeof ScarceLyricsView>[0]['state'],
  overrides: Partial<Parameters<typeof ScarceLyricsView>[0]> = {}
) {
  const clock = createPlayheadClock();
  const onSeek = vi.fn();
  const onRetry = vi.fn();
  render(
    <ScarceLyricsView
      id="lyrics"
      className="scarce-clip-listen-lyrics"
      state={state}
      onRetry={onRetry}
      clock={clock}
      onSeek={onSeek}
      {...overrides}
    />
  );
  return { clock, onSeek, onRetry };
}

describe('ScarceLyricsView', () => {
  it('shows plain lyrics as written', () => {
    view({ status: 'ready', text: 'one\ntwo' });
    expect(document.querySelector('pre#lyrics')?.textContent).toBe('one\ntwo');
  });

  it('holds the panel with a status while loading', () => {
    view({ status: 'loading' });
    expect(screen.getByRole('status', { name: 'Loading lyrics' })).toBeTruthy();
  });

  it('offers to try again and keeps focus on the panel meanwhile', () => {
    const clock = createPlayheadClock();
    const onRetry = vi.fn();
    const props = {
      id: 'lyrics',
      className: 'scarce-clip-listen-lyrics',
      onRetry,
      clock,
      onSeek: vi.fn(),
    };
    const { rerender } = render(
      <ScarceLyricsView {...props} state={{ status: 'error' }} />
    );
    expect(screen.getByText('Couldn’t load lyrics.')).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Try again' });
    button.focus();
    fireEvent.click(button);
    expect(onRetry).toHaveBeenCalledOnce();
    rerender(<ScarceLyricsView {...props} state={{ status: 'loading' }} />);
    expect(document.activeElement?.id).toBe('lyrics');
    rerender(
      <ScarceLyricsView {...props} state={{ status: 'ready', text: LRC }} />
    );
    expect(document.activeElement?.id).toBe('lyrics');
  });

  it('follows the playhead on timed lyrics without re-rendering', () => {
    const { clock } = view({ status: 'ready', text: LRC });
    const rows = Array.from(document.querySelectorAll('#lyrics > li'));
    expect(rows).toHaveLength(3);
    expect(rows.some((row) => row.classList.contains('is-active'))).toBe(false);

    clock.emit(5.2);
    expect(rows[1]!.classList.contains('is-active')).toBe(true);
    expect(rows[1]!.getAttribute('aria-current')).toBe('true');

    clock.emit(9.5);
    expect(rows[1]!.classList.contains('is-active')).toBe(false);
    expect(rows[2]!.classList.contains('is-active')).toBe(true);
  });

  it('seeks to a line on tap and lights it before the media catches up', () => {
    const { onSeek } = view({ status: 'ready', text: LRC });
    fireEvent.click(screen.getByRole('button', { name: 'second line' }));
    expect(onSeek).toHaveBeenCalledWith(5);
    const rows = document.querySelectorAll('#lyrics > li');
    expect(rows[1]!.classList.contains('is-active')).toBe(true);
  });
});
