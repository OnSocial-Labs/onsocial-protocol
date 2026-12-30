export type DmDayAnchor = {
  day: string;
  top: number;
};

/**
 * Day showing at the stick line. Anchors are in thread order. The last
 * anchor that has reached the line is the day on screen.
 */
export function dmStuckDayKey(
  anchors: readonly DmDayAnchor[],
  stickTop: number
): string | null {
  if (anchors.length === 0) return null;
  let current = anchors[0]!.day;
  for (const anchor of anchors) {
    if (anchor.top <= stickTop + 1) current = anchor.day;
    else break;
  }
  return current;
}

/** The in-flow day label has reached the stick line and the stuck pill replaces it. */
export function dmDayRuleIsCovered(
  ruleTop: number | null,
  stickTop: number
): boolean {
  return ruleTop != null && ruleTop <= stickTop + 1;
}

/**
 * How far the stuck pill moves up as the next day's pill arrives.
 * Zero while that pill is still clear of the stuck pill and the gap.
 */
export function dmDayStickShift(opts: {
  stuckBottom: number;
  gap: number;
  nextRuleTop: number | null;
}): number {
  if (opts.nextRuleTop == null) return 0;
  const clear = opts.stuckBottom + Math.max(0, opts.gap);
  if (opts.nextRuleTop >= clear) return 0;
  return opts.nextRuleTop - clear;
}
