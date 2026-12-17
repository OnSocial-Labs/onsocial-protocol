import { describe, expect, it } from 'vitest';
import {
  pathnameMatchesNavTarget,
  SHEET_NAV_CLOSE_TIMEOUT_MS,
} from '@/hooks/use-defer-sheet-close-until-route';

describe('useDeferSheetCloseUntilRoute helpers', () => {
  it('matches exact and nested app routes', () => {
    expect(pathnameMatchesNavTarget('/groups', '/groups')).toBe(true);
    expect(pathnameMatchesNavTarget('/groups/foo', '/groups')).toBe(true);
    expect(pathnameMatchesNavTarget('/home', '/groups')).toBe(false);
  });

  it('uses a bounded nav-close wait', () => {
    expect(SHEET_NAV_CLOSE_TIMEOUT_MS).toBe(4_000);
  });
});