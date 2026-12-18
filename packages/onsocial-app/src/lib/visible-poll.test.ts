import { describe, expect, it } from 'vitest';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';

describe('shouldRefreshWhileVisible', () => {
  it('pauses while the document is hidden', () => {
    expect(shouldRefreshWhileVisible(false)).toBe(true);
    expect(shouldRefreshWhileVisible(true)).toBe(false);
  });
});
