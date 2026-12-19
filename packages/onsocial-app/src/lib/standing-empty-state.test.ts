import { describe, expect, it } from 'vitest';
import { buildStandingEmptyState } from './standing-empty-state';

describe('buildStandingEmptyState', () => {
  it('keeps search misses quiet — field X clears', () => {
    expect(
      buildStandingEmptyState({
        kind: 'outgoing',
        isSelf: true,
        displayName: 'You',
        query: 'alice',
        showDiscoverLink: true,
      })
    ).toEqual({
      primary: 'No matches.',
      showClearSearch: false,
      showDiscover: true,
    });
  });

  it('keeps discover on list empty without clear search', () => {
    expect(
      buildStandingEmptyState({
        kind: 'outgoing',
        isSelf: true,
        displayName: 'You',
        query: '',
        showDiscoverLink: true,
      })
    ).toEqual({
      primary: 'You do not stand with anyone yet.',
      showClearSearch: false,
      showDiscover: true,
    });
  });
});
