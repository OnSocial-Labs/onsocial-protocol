import { afterEach, describe, expect, it } from 'vitest';
import {
  discoverTabHistoryCanPop,
  noteDiscoverTabPop,
  noteDiscoverTabPush,
  resetDiscoverTabHistory,
} from './discover-tab-history';

afterEach(() => {
  resetDiscoverTabHistory();
});

describe('discover tab history', () => {
  it('lets dock Back step a tab push and stops on a cold Discover open', () => {
    expect(discoverTabHistoryCanPop()).toBe(false);
    noteDiscoverTabPush();
    noteDiscoverTabPush();
    expect(discoverTabHistoryCanPop()).toBe(true);
    noteDiscoverTabPop();
    expect(discoverTabHistoryCanPop()).toBe(true);
    noteDiscoverTabPop();
    expect(discoverTabHistoryCanPop()).toBe(false);
    noteDiscoverTabPop();
    expect(discoverTabHistoryCanPop()).toBe(false);
  });
});
