'use client';

import { useEffect, useMemo, useRef } from 'react';
import { PulsingDots } from '@onsocial/ui';
import { OsEmptyAction } from '@/lib/os-empty-action';
import {
  activeSyncedLineIndex,
  parseSyncedLyrics,
  plainLyricsText,
} from '@/features/scarces/track-lyrics';
import type { TrackLyricsState } from '@/features/scarces/use-track-lyrics';

/** Playhead in seconds, read on each paint — never through React state. */
export interface PlayheadClock {
  now(): number;
  subscribe(listener: (seconds: number) => void): () => void;
}

export function createPlayheadClock(): PlayheadClock & {
  emit(seconds: number): void;
} {
  let current = 0;
  const listeners = new Set<(seconds: number) => void>();
  return {
    now: () => current,
    emit(seconds) {
      current = seconds;
      for (const listener of listeners) listener(seconds);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/** After the listener scrolls lyrics by hand, stop following for a moment. */
const FOLLOW_PAUSE_MS = 3_000;

/**
 * Lyrics for one track. Plain text reads as written; LRC highlights the line
 * being sung, follows it, and a tap on a line seeks there.
 */
export function ScarceLyricsView({
  id,
  className,
  state,
  onRetry,
  clock,
  onSeek,
}: {
  id: string;
  /** Scroll box for this surface (inline, Listen, or now-playing drawer). */
  className: string;
  state: TrackLyricsState;
  onRetry: () => void;
  clock: PlayheadClock;
  onSeek: (seconds: number) => void;
}) {
  const text = state.status === 'ready' ? state.text : '';
  const synced = useMemo(() => (text ? parseSyncedLyrics(text) : null), [text]);
  const listRef = useRef<HTMLOListElement | null>(null);
  /** Paints a tapped line before the media reports it (unloaded track). */
  const showLineRef = useRef<((seconds: number) => void) | null>(null);
  /** Try again unmounts its button; focus stays on the panel instead. */
  const holdFocusRef = useRef(false);

  useEffect(() => {
    if (!holdFocusRef.current) return;
    document.getElementById(id)?.focus({ preventScroll: true });
    if (state.status !== 'loading') holdFocusRef.current = false;
  }, [id, state.status]);

  useEffect(() => {
    const list = listRef.current;
    if (!list || !synced) return;
    const rows = Array.from(list.children) as HTMLElement[];
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    let shown = -2;
    let heldUntil = 0;
    const hold = () => {
      heldUntil = performance.now() + FOLLOW_PAUSE_MS;
    };
    const paint = (seconds: number, jump: boolean) => {
      const index = activeSyncedLineIndex(synced, seconds * 1_000);
      if (index === shown) return;
      rows[shown]?.classList.remove('is-active');
      rows[shown]?.removeAttribute('aria-current');
      shown = index;
      const row = rows[index];
      if (!row) return;
      row.classList.add('is-active');
      row.setAttribute('aria-current', 'true');
      if (!jump && performance.now() < heldUntil) return;
      list.scrollTo({
        top: row.offsetTop - (list.clientHeight - row.offsetHeight) / 2,
        behavior: jump || reduceMotion ? 'auto' : 'smooth',
      });
    };
    paint(clock.now(), true);
    showLineRef.current = (seconds) => paint(seconds, true);
    const unsubscribe = clock.subscribe((seconds) => paint(seconds, false));
    list.addEventListener('wheel', hold, { passive: true });
    list.addEventListener('touchmove', hold, { passive: true });
    return () => {
      showLineRef.current = null;
      unsubscribe();
      list.removeEventListener('wheel', hold);
      list.removeEventListener('touchmove', hold);
    };
  }, [clock, synced]);

  if (state.status === 'loading' || state.status === 'none') {
    return (
      <div id={id} tabIndex={-1} className={`${className} is-status`}>
        <PulsingDots size="sm" label="Loading lyrics" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div id={id} tabIndex={-1} className={`${className} is-status`}>
        <p className="scarce-lyrics-status">Couldn’t load lyrics.</p>
        <OsEmptyAction
          onClick={() => {
            holdFocusRef.current = true;
            onRetry();
          }}
        >
          Try again
        </OsEmptyAction>
      </div>
    );
  }

  if (!synced) {
    return (
      <pre id={id} tabIndex={-1} className={className}>
        {plainLyricsText(text)}
      </pre>
    );
  }

  return (
    <ol
      id={id}
      tabIndex={-1}
      ref={listRef}
      className={`${className} scarce-lyrics-lines`}
      aria-label="Lyrics"
    >
      {synced.map((line, index) => (
        <li key={`${line.timeMs}-${index}`} className="scarce-lyrics-line">
          {/* The scrubber is the keyboard seek; lines stay out of tab order. */}
          <button
            type="button"
            tabIndex={-1}
            className="scarce-lyrics-line-seek"
            onClick={() => {
              const seconds = line.timeMs / 1_000;
              onSeek(seconds);
              showLineRef.current?.(seconds);
            }}
          >
            {line.text || '♪'}
          </button>
        </li>
      ))}
    </ol>
  );
}
