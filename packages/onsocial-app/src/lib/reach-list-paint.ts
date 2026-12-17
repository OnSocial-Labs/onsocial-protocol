/** When to paint true empty vs loading skeleton on Post reach tabs. */
export function reachListShowsEmpty(input: {
  settled: boolean;
  rowCount: number;
  indexerTotal: number;
  threadCountsReady?: boolean;
}): boolean {
  if (input.rowCount > 0) return false;
  if (!input.settled) return false;
  if (input.indexerTotal > 0) return false;
  if (input.threadCountsReady === false) return false;
  if (input.threadCountsReady !== true) return false;
  return true;
}

export function reachListShowsPending(input: {
  settled: boolean;
  rowCount: number;
  indexerTotal: number;
  threadCountsReady?: boolean;
}): boolean {
  if (input.rowCount > 0) return false;
  return !reachListShowsEmpty(input);
}