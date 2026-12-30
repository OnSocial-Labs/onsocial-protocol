import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

  it('notes a sheet leave before a route push', () => {
    const src = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        'use-defer-sheet-close-until-route.ts'
      ),
      'utf8'
    );
    expect(src).toContain('noteGlassSheetHistoryLeave()');
  });
});
