import { describe, expect, it } from 'vitest';
import {
  appHrefPathAndQuery,
  isPlaceShellLeavePath,
  sameAppHref,
} from '@/lib/place-shell-leave';

describe('place-shell-leave', () => {
  it('compares path and query only', () => {
    expect(appHrefPathAndQuery('/market?creator=a.near#x')).toBe(
      '/market?creator=a.near'
    );
    expect(
      sameAppHref('/market?creator=a.near', '/market?creator=a.near')
    ).toBe(true);
    expect(sameAppHref('/market', '/market?creator=a.near')).toBe(false);
  });

  it('treats Market and Hub as shell leaves', () => {
    expect(isPlaceShellLeavePath('/market')).toBe(true);
    expect(isPlaceShellLeavePath('/market?creator=a.near')).toBe(true);
    expect(isPlaceShellLeavePath('/apps/my-hub')).toBe(true);
    expect(isPlaceShellLeavePath('/drops')).toBe(true);
    expect(isPlaceShellLeavePath('/discover')).toBe(true);
  });

  it('keeps /home as the feed underlay, not a shell leave', () => {
    expect(isPlaceShellLeavePath('/home')).toBe(false);
  });

  it('keeps drop and post places on the stack', () => {
    expect(isPlaceShellLeavePath('/collection/quiet-miracle')).toBe(false);
    expect(isPlaceShellLeavePath('/@alice.near/posts/1')).toBe(false);
  });
});
