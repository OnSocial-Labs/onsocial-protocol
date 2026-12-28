'use client';

import {
  useLayoutEffect,
  useState,
  type AnimationEvent,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { readMotionAppearMs } from '@/lib/os-motion-appear';

/** Cover, title/meta, mint card, then activity/tracks. */
export const DROP_ENTER_BLOCK_COUNT = 4;

/** 60ms sits in the 50–80ms stagger window. */
export const DROP_ENTER_DELAY_STEP_MS = 60;

/**
 * First paint already has a real drop: route seed, view cache, or the
 * now-playing session. Same order as the panel's `useState` initializer.
 */
export function readDropFirstPaint<T>(opts: {
  initial: T | null;
  cached: T | null;
  nowPlayingSeed: T | null;
}): T | null {
  if (opts.initial) return opts.initial;
  if (opts.cached) return opts.cached;
  return opts.nowPlayingSeed;
}

export function dropEnterDelayMs(
  index: number,
  stepMs = DROP_ENTER_DELAY_STEP_MS
): number {
  const slot = Number.isFinite(index) ? Math.max(0, Math.floor(index)) : 0;
  return slot * stepMs;
}

/**
 * Four-block rise only for a cold first paint. A seed, cache, or
 * now-playing open (`openedWithContent`) stays opaque — soft-nav remount
 * must not fade Collectibles / Show pass. A rise that already played
 * stays opaque. Refresh and wallet hydration are not inputs.
 */
export function dropEnterShouldPlay(opts: {
  reducedMotion: boolean;
  openedWithContent: boolean;
  ready: boolean;
  played?: boolean;
}): boolean {
  if (
    opts.reducedMotion ||
    opts.openedWithContent ||
    opts.played ||
    !opts.ready
  ) {
    return false;
  }
  return true;
}

export function CollectionDropEnter({
  play,
  index,
  className,
  children,
}: {
  play: boolean;
  index: number;
  className?: string;
  children?: ReactNode;
}) {
  const [settled, setSettled] = useState(!play);
  const playing = play && !settled;
  useLayoutEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(
      () => setSettled(true),
      dropEnterDelayMs(index) + readMotionAppearMs()
    );
    return () => window.clearTimeout(timer);
  }, [playing, index]);

  const style: CSSProperties | undefined = playing
    ? ({
        ['--drop-enter-delay' as string]: `${dropEnterDelayMs(index)}ms`,
      } as CSSProperties)
    : undefined;
  const enterClass = [
    'collection-drop-enter',
    className ?? '',
    playing ? 'is-play' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div
      className={enterClass}
      style={style}
      data-drop-enter={playing ? 'stagger' : 'instant'}
      data-drop-rose={play ? '' : undefined}
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        if (event.target !== event.currentTarget) return;
        setSettled(true);
      }}
    >
      {children}
    </div>
  );
}

/** Reserved tracks / activity seat: content swaps in place of the skeleton. */
export function CollectionSeatSettle({
  pending,
  skeleton,
  children,
}: {
  pending: boolean;
  skeleton: ReactNode;
  children?: ReactNode;
}) {
  return pending ? skeleton : children;
}
