/**
 * Dock Back on a place screen.
 *
 * A post or quotes sheet keeps the pill. A Read keeps it only while the
 * write dock or a reply thread is open — otherwise the pill is tucked and
 * header Back is the leave control.
 */

export type ReaderDockPlaceKind = 'post' | 'quotes' | 'read' | 'drop';

export function readerDockBackLive(input: {
  kind: ReaderDockPlaceKind | null;
  topOpen: boolean;
  onProfileHop: boolean;
  /** Write dock or reply thread. The pill is on screen for this Read. */
  readDockVisible: boolean;
}): boolean {
  if (!input.topOpen || input.onProfileHop || input.kind == null) return false;
  if (input.kind === 'post' || input.kind === 'quotes') return true;
  if (input.kind === 'read') return input.readDockVisible;
  return false;
}

let readReplyDock = false;
const readReplyListeners = new Set<() => void>();

/** Place-stack Read has its reply thread open. */
export function setReadReplyDock(open: boolean): void {
  if (readReplyDock === open) return;
  readReplyDock = open;
  for (const listener of readReplyListeners) listener();
}

export function readReplyDockNow(): boolean {
  return readReplyDock;
}

export function subscribeReadReplyDock(listener: () => void): () => void {
  readReplyListeners.add(listener);
  return () => {
    readReplyListeners.delete(listener);
  };
}
