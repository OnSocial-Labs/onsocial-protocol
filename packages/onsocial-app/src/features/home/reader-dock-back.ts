/**
 * Dock Back on a place screen.
 *
 * A post or quotes sheet keeps the pill. A Read keeps it only while the
 * write dock or that Read's reply thread is open — otherwise the pill is
 * tucked and header Back is the leave control.
 */

export type ReaderDockPlaceKind = 'post' | 'quotes' | 'read' | 'drop';

export function readerDockBackLive(input: {
  kind: ReaderDockPlaceKind | null;
  topOpen: boolean;
  onProfileHop: boolean;
  /** Write dock, or the top Read's reply thread. The pill is on screen. */
  readDockVisible: boolean;
}): boolean {
  if (!input.topOpen || input.onProfileHop || input.kind == null) return false;
  if (input.kind === 'post' || input.kind === 'quotes') return true;
  if (input.kind === 'read') return input.readDockVisible;
  return false;
}

/** Reply thread of the Read that is the top place. Buried Reads do not count. */
export function topReadThreadOpen(
  topId: string | null,
  threads: ReadonlyMap<string, boolean>
): boolean {
  if (topId == null) return false;
  return threads.get(topId) === true;
}
