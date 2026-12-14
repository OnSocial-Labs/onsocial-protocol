/** Lead before the name meets the bar. Matches `--os-immersive-title-lead` (1.5rem). */
const IMMERSIVE_TITLE_LEAD_PX = 24;

/** 0 while the page title is clear of the bar, 1 once it has passed under. */
export function immersiveTitleHandoff(
  titleTop: number,
  headerBottom: number,
  titleHeight: number
): number {
  const span = IMMERSIVE_TITLE_LEAD_PX + Math.max(titleHeight, 1);
  const traveled = IMMERSIVE_TITLE_LEAD_PX - (titleTop - headerBottom);
  return Math.max(0, Math.min(1, traveled / span));
}
