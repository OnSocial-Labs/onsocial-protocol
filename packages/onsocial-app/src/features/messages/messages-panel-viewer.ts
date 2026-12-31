/**
 * Last Messages viewer across any remount of the Messages panel.
 * `undefined` means this visit has not mounted Messages yet.
 */
let lastMessagesPanelViewer: string | null | undefined;

function sameMessagesViewer(
  left: string | null,
  right: string | null
): boolean {
  if (!left || !right) return left === right;
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/**
 * Drop `?thread=` / `?peer=` only after a real signed-in viewer leaves.
 * First paint and first sign-in keep the query so a shared inbox link still
 * opens.
 */
export function dropMessagesThreadOnViewerChange(
  previousViewer: string | null | undefined,
  nextViewer: string | null
): boolean {
  if (previousViewer == null || previousViewer === '') return false;
  return !sameMessagesViewer(previousViewer, nextViewer);
}

/** Record this Messages viewer and say whether the thread seed must drop. */
export function takeMessagesPanelViewerDrop(
  nextViewer: string | null
): boolean {
  const previous = lastMessagesPanelViewer;
  const drop = dropMessagesThreadOnViewerChange(previous, nextViewer);
  lastMessagesPanelViewer = nextViewer;
  return drop;
}

export function resetMessagesPanelViewerForTests(): void {
  lastMessagesPanelViewer = undefined;
}
