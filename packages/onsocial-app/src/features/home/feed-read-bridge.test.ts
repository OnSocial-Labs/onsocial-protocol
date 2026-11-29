import { afterEach, describe, expect, it } from 'vitest';
import { EMPTY_POST_ENGAGEMENT } from '@/lib/post-engagement-model';
import {
  clearFeedReadBridge,
  publishFeedReadBridge,
  readFeedReadBridge,
  readOpenFeedReadKey,
  setOpenFeedReadKey,
  type FeedReadBridge,
} from './feed-read-bridge';

function bridge(over: Partial<FeedReadBridge> = {}): FeedReadBridge {
  return {
    key: 'alice.testnet:1',
    engagement: EMPTY_POST_ENGAGEMENT,
    countsReady: true,
    shareHref: '/u/alice.testnet/1',
    shareTitle: 'Alice',
    onAmplify: () => undefined,
    commerce: null,
    ...over,
  };
}

describe('feed read bridge', () => {
  afterEach(() => {
    setOpenFeedReadKey(null);
    clearFeedReadBridge('alice.testnet:1');
    expect(readOpenFeedReadKey()).toBeNull();
    expect(readFeedReadBridge()).toBeNull();
  });

  it('keeps the same bridge reference when the payload is unchanged', () => {
    const onAmplify = () => undefined;
    const payload = bridge({ onAmplify });
    publishFeedReadBridge(payload);
    expect(readFeedReadBridge()).toBe(payload);

    publishFeedReadBridge(bridge({ onAmplify }));
    expect(readFeedReadBridge()).toBe(payload);
  });

  it('keeps the bridge while the matching Read is still open', () => {
    const payload = bridge();
    setOpenFeedReadKey('alice.testnet:1');
    publishFeedReadBridge(payload);
    clearFeedReadBridge('alice.testnet:1');
    expect(readFeedReadBridge()).toBe(payload);
  });

  it('drops the bridge when the Read closes', () => {
    setOpenFeedReadKey('alice.testnet:1');
    publishFeedReadBridge(bridge());
    setOpenFeedReadKey(null);
    expect(readFeedReadBridge()).toBeNull();
  });
});
