/** First-row strip on the create form — rest live in the manage slide-over. */
export const VARIATION_SET_STRIP_LIMIT = 3;

/**
 * Form strip indexes — always includes the Cover seat when it is in-previews,
 * then fills with the earliest other seats (sorted). Keeps packaging identity
 * visible when Cover is past the first row.
 */
export function variationSetStripIndexes(
  previewCount: number,
  coverSeat: number,
  limit: number = VARIATION_SET_STRIP_LIMIT
): number[] {
  if (previewCount <= 0 || limit <= 0) return [];
  const capped = Math.min(previewCount, limit);
  if (previewCount <= limit) {
    return Array.from({ length: previewCount }, (_, i) => i);
  }
  const coverIndex =
    Number.isSafeInteger(coverSeat) &&
    coverSeat >= 1 &&
    coverSeat <= previewCount
      ? coverSeat - 1
      : null;
  const picked = new Set<number>();
  if (coverIndex != null) picked.add(coverIndex);
  for (let i = 0; i < previewCount && picked.size < capped; i++) {
    picked.add(i);
  }
  return [...picked].sort((a, b) => a - b);
}
