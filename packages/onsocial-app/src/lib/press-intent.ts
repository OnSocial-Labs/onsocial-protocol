/** A finger that rests this long is pressing, not starting a scroll. */
export const PRESS_INTENT_HOLD_MS = 70;
const PRESS_INTENT_SLOP_PX = 8;

type PressStart = Pick<
  PointerEvent,
  'pointerType' | 'pointerId' | 'clientX' | 'clientY'
>;

/**
 * Run `warm` for a press. A mouse warms at once; touch waits until the
 * finger holds still, so the start of a scroll does not fetch.
 * Returns a cancel function.
 */
export function onPressIntent(event: PressStart, warm: () => void): () => void {
  if (event.pointerType !== 'touch') {
    warm();
    return () => {};
  }
  const { pointerId, clientX, clientY } = event;
  const cancel = () => {
    window.clearTimeout(timer);
    window.removeEventListener('pointermove', onMove, true);
    window.removeEventListener('pointerup', onEnd, true);
    window.removeEventListener('pointercancel', onEnd, true);
  };
  const onMove = (move: PointerEvent) => {
    if (move.pointerId !== pointerId) return;
    if (
      Math.abs(move.clientX - clientX) > PRESS_INTENT_SLOP_PX ||
      Math.abs(move.clientY - clientY) > PRESS_INTENT_SLOP_PX
    ) {
      cancel();
    }
  };
  const onEnd = (end: PointerEvent) => {
    if (end.pointerId === pointerId) cancel();
  };
  const timer = window.setTimeout(() => {
    cancel();
    warm();
  }, PRESS_INTENT_HOLD_MS);
  window.addEventListener('pointermove', onMove, true);
  window.addEventListener('pointerup', onEnd, true);
  window.addEventListener('pointercancel', onEnd, true);
  return cancel;
}
