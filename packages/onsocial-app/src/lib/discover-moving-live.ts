/** How often Moving replaces the board while the tab is open. */
export const MOVING_BOARD_POLL_MS = 20_000;

/** Tick relative clocks between board replacements. */
export const MOVING_CLOCK_TICK_MS = 30_000;

/**
 * Soft poll empty strips: keep the prior strip through this many empty
 * boards, then clear. Stops a one-off empty fetch from collapsing a section.
 */
export const MOVING_STRIP_EMPTY_HOLD_POLLS = 2;

/**
 * Pause when offline, the document is hidden, Moving is not the visible
 * Discover tab, or a fetch is already in flight.
 */
export function canRefreshMovingBoard(opts: {
  hidden: boolean;
  inFlight: boolean;
  /** False while Discover shows another tab (panel stays mounted `hidden`). */
  active?: boolean;
  /** False when the browser reports offline — keep the painted board. */
  online?: boolean;
}): boolean {
  if (opts.active === false) return false;
  if (opts.online === false) return false;
  return !opts.hidden && !opts.inFlight;
}
