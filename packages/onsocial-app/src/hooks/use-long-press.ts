'use client';

import { useCallback, useEffect, useRef } from 'react';

/** Hold duration before a press counts as long-press (ms). */
export const LONG_PRESS_MS = 480;
/** Cancel long-press if the pointer moves more than this (px). */
export const LONG_PRESS_MOVE_PX = 10;

/**
 * A hold that already lasted long enough still counts if the timer has not
 * run yet. A busy main thread can deliver pointerup before the timeout.
 */
export function longPressReleaseFires(input: {
  alreadyFired: boolean;
  timerPending: boolean;
  heldMs: number;
  thresholdMs?: number;
}): boolean {
  if (input.alreadyFired || !input.timerPending) return false;
  return input.heldMs >= (input.thresholdMs ?? LONG_PRESS_MS);
}

export type LongPressHandlers = {
  onClick: (event: {
    preventDefault: () => void;
    stopPropagation?: () => void;
  }) => void;
  onLongPress: () => void;
};

/**
 * Tap vs long-press for a single hit target. Long-press suppresses the
 * following click so both handlers stay exclusive.
 */
export function useLongPress({ onClick, onLongPress }: LongPressHandlers) {
  const timerRef = useRef<number | null>(null);
  const longFiredRef = useRef(false);
  const startRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const onClickRef = useRef(onClick);
  const onLongPressRef = useRef(onLongPress);

  useEffect(() => {
    onClickRef.current = onClick;
    onLongPressRef.current = onLongPress;
  }, [onClick, onLongPress]);

  const clearTimer = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const fireLongPress = useCallback(() => {
    if (longFiredRef.current) return;
    clearTimer();
    longFiredRef.current = true;
    startRef.current = null;
    onLongPressRef.current();
  }, [clearTimer]);

  const onPointerDown = useCallback(
    (event: {
      button?: number;
      clientX: number;
      clientY: number;
      pointerId?: number;
      currentTarget?: EventTarget | null;
      timeStamp?: number;
    }) => {
      if (event.button != null && event.button !== 0) return;
      longFiredRef.current = false;
      startRef.current = {
        x: event.clientX,
        y: event.clientY,
        at:
          typeof event.timeStamp === 'number'
            ? event.timeStamp
            : performance.now(),
      };
      const node = event.currentTarget;
      if (
        node instanceof Element &&
        typeof node.setPointerCapture === 'function' &&
        typeof event.pointerId === 'number'
      ) {
        try {
          node.setPointerCapture(event.pointerId);
        } catch {
          /* pointer already gone */
        }
      }
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        fireLongPress();
      }, LONG_PRESS_MS);
    },
    [clearTimer, fireLongPress]
  );

  const onPointerMove = useCallback(
    (event: { clientX: number; clientY: number }) => {
      const start = startRef.current;
      if (!start || timerRef.current == null) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      if (dx * dx + dy * dy > LONG_PRESS_MOVE_PX * LONG_PRESS_MOVE_PX) {
        clearTimer();
        startRef.current = null;
      }
    },
    [clearTimer]
  );

  const onPointerUp = useCallback((event?: { timeStamp?: number }) => {
    const start = startRef.current;
    const pending = timerRef.current != null;
    const now =
      typeof event?.timeStamp === 'number' ? event.timeStamp : performance.now();
    const heldMs = start ? now - start.at : 0;
    if (
      longPressReleaseFires({
        alreadyFired: longFiredRef.current,
        timerPending: pending,
        heldMs,
      })
    ) {
      fireLongPress();
      return;
    }
    clearTimer();
    startRef.current = null;
  }, [clearTimer, fireLongPress]);

  const onPointerCancel = useCallback(() => {
    clearTimer();
    startRef.current = null;
    longFiredRef.current = false;
  }, [clearTimer]);

  const onClickCapture = useCallback(
    (event: { preventDefault: () => void; stopPropagation?: () => void }) => {
      if (longFiredRef.current) {
        event.preventDefault();
        event.stopPropagation?.();
        longFiredRef.current = false;
        return;
      }
      onClickRef.current(event);
    },
    []
  );

  const onContextMenu = useCallback((event: { preventDefault: () => void }) => {
    // Keep the peek path; native menus fight long-press on touch.
    event.preventDefault();
  }, []);

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClick: onClickCapture,
    onContextMenu,
  };
}
