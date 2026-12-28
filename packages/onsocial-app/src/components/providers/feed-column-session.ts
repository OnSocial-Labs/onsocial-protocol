/**
 * The feed column under an open place screen. The session host stays live
 * so the phone card (the portal) is not covered. The column itself pauses.
 */
export function feedColumnSession(placeDepth: number): 'covered' | null {
  return placeDepth > 0 ? 'covered' : null;
}

const GUARDED_INPUT = [
  'pointerdown',
  'pointerup',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
] as const;

function blockInput(event: Event): void {
  event.preventDefault();
  event.stopImmediatePropagation();
}

function blockActivationKey(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') blockInput(event);
}

/**
 * Keep taps off a covered column. `inert` and `pointer-events` restyle every
 * row underneath, so input is stopped as it arrives instead.
 */
export function guardCoveredFeedColumn(column: HTMLElement): () => void {
  for (const type of GUARDED_INPUT) {
    column.addEventListener(type, blockInput, true);
  }
  column.addEventListener('keydown', blockActivationKey, true);
  return () => {
    column.removeEventListener('keydown', blockActivationKey, true);
    for (const type of GUARDED_INPUT) {
      column.removeEventListener(type, blockInput, true);
    }
  };
}
