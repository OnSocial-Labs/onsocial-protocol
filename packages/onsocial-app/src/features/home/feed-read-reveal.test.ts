import { afterEach, describe, expect, it, vi } from 'vitest';
import { setOpenFeedReadKey } from '@/features/home/feed-read-bridge';
import {
  requestRevealFeedRead,
  subscribeFeedReadReveal,
} from '@/features/home/feed-read-reveal';

describe('feed read reveal', () => {
  afterEach(() => {
    setOpenFeedReadKey(null);
  });

  it('reveals a seated listener when that place Read is open', () => {
    const onReveal = vi.fn();
    const key = 'alice.testnet:night';
    expect(requestRevealFeedRead(key)).toBe(false);

    const stop = subscribeFeedReadReveal(key, onReveal);
    setOpenFeedReadKey(key);
    expect(requestRevealFeedRead(key)).toBe(true);
    expect(onReveal).toHaveBeenCalledTimes(1);

    expect(requestRevealFeedRead('bob.testnet:other')).toBe(false);
    expect(onReveal).toHaveBeenCalledTimes(1);

    stop();
    expect(requestRevealFeedRead(key)).toBe(false);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('reveals drop listeners when no essay place Read key is open', () => {
    const onReveal = vi.fn();
    const key = 'alice.testnet:night';
    const stop = subscribeFeedReadReveal(key, onReveal);

    setOpenFeedReadKey(null);
    expect(requestRevealFeedRead(key)).toBe(true);
    expect(onReveal).toHaveBeenCalledTimes(1);

    setOpenFeedReadKey('bob.testnet:other');
    expect(requestRevealFeedRead(key)).toBe(false);
    expect(onReveal).toHaveBeenCalledTimes(1);

    stop();
  });
});
