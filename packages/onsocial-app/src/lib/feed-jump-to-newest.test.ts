import { describe, expect, it, vi } from 'vitest';
import { registerAppLenis, unregisterAppLenis } from './app-lenis-registry';
import { jumpFeedToNewest } from './feed-jump-to-newest';

describe('jumpFeedToNewest', () => {
  it('jumps to the head immediately via Lenis', () => {
    const root = {
      scrollTop: 1600,
      clientHeight: 800,
    } as unknown as HTMLElement;
    const scrollTo = vi.fn();
    registerAppLenis(root, {
      limit: 4000,
      scroll: 1600,
      resize() {},
      scrollTo,
    });
    const onComplete = vi.fn();
    jumpFeedToNewest(root, { onComplete });
    unregisterAppLenis(root);
    expect(scrollTo).toHaveBeenCalledWith(
      0,
      expect.objectContaining({ immediate: true, force: true })
    );
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it('sets scrollTop when Lenis is absent', () => {
    const root = { scrollTop: 900 } as HTMLElement;
    const onComplete = vi.fn();
    jumpFeedToNewest(root, { onComplete });
    expect(root.scrollTop).toBe(0);
    expect(onComplete).toHaveBeenCalledTimes(1);
  });
});
