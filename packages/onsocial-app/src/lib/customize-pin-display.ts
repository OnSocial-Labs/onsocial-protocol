/** Keep the Song / Book row on first paint when a pin is already saved. */
export function customizePinSeatVisible(opts: {
  pinnedId: string | null;
  choicesReady: boolean;
  choiceCount: number;
}): boolean {
  if (opts.pinnedId) return true;
  return opts.choicesReady && opts.choiceCount > 0;
}

/** Name the pin, or keep a blank seat until the title arrives. Never `Saved`. */
export function customizePinSummary(opts: {
  noneLabel: string;
  pinnedId: string | null;
  title: string | null;
  eligible: boolean | null;
}): { label: string; pending: boolean } {
  if (!opts.pinnedId || opts.eligible === false) {
    return { label: opts.noneLabel, pending: false };
  }
  if (opts.title) return { label: opts.title, pending: false };
  return { label: '\u00a0', pending: true };
}
