import { describe, expect, it } from 'vitest';
import {
  reachListShowsEmpty,
  reachListShowsPending,
} from '@/lib/reach-list-paint';

describe('reach list paint', () => {
  it('never shows empty while the indexer total promises rows', () => {
    expect(
      reachListShowsEmpty({
        settled: true,
        rowCount: 0,
        indexerTotal: 3,
        threadCountsReady: true,
      })
    ).toBe(false);
    expect(
      reachListShowsPending({
        settled: true,
        rowCount: 0,
        indexerTotal: 3,
        threadCountsReady: true,
      })
    ).toBe(true);
  });

  it('waits on thread counts before a true empty', () => {
    expect(
      reachListShowsEmpty({
        settled: true,
        rowCount: 0,
        indexerTotal: 0,
        threadCountsReady: false,
      })
    ).toBe(false);
    expect(
      reachListShowsEmpty({
        settled: true,
        rowCount: 0,
        indexerTotal: 0,
        threadCountsReady: true,
      })
    ).toBe(true);
  });
});