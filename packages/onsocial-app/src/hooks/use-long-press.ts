'use client';

import { useCallback, useEffect, useRef } from 'react';

/** Hold duration before a press counts as long-press (ms). */
export const LONG_PRESS_MS = 480;
/** Cancel long-press if the pointer moves more than this (px). */
export const LONG_PRESS_MOVE_PX = 10;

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
  const startRef = useRef<{ x: number; y: number } | null>(null);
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

  const onPointerDown = useCallback(
    (event: { button?: number; clientX: number; clientY: number }) => {
      if (event.button != null && event.button !== 0) return;
      longFiredRef.current = false;
      startRef.current = { x: event.clientX, y: event.clientY };
      clearTimer();
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        longFiredRef.current = true;
        onLongPressRef.current();
      }, LONG_PRESS_MS);
    },
    [clearTimer]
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

  const onPointerUp = useCallback(() => {
    clearTimer();
    startRef.current = null;
  }, [clearTimer]);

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
