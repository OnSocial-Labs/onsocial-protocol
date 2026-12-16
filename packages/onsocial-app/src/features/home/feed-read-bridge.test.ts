import { afterEach, describe, expect, it } from 'vitest';
import { EMPTY_POST_ENGAGEMENT } from '@/lib/post-engagement-model';
import {
  clearFeedReadBridge,
  publishFeedReadBridge,
  readFeedReadBridge,
  readFeedReadBridgeSource,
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
    expect(readFeedReadBridgeSource()).toBeNull();
  });

  it('lets detail seed when feed has not claimed the key', () => {
    const detail = bridge({ shareTitle: 'Detail' });
    publishFeedReadBridge(detail, 'detail');
    expect(readFeedReadBridge()).toBe(detail);
    expect(readFeedReadBridgeSource()).toBe('detail');

    const next = bridge({ shareTitle: 'Detail 2' });
    publishFeedReadBridge(next, 'detail');
    expect(readFeedReadBridge()).toBe(next);
    expect(readFeedReadBridgeSource()).toBe('detail');
  });

  it('keeps feed ownership when detail tries to publish the same key', () => {
    const feed = bridge({ shareTitle: 'Feed' });
    publishFeedReadBridge(feed, 'feed');
    expect(readFeedReadBridgeSource()).toBe('feed');

    publishFeedReadBridge(bridge({ shareTitle: 'Detail' }), 'detail');
    expect(readFeedReadBridge()).toBe(feed);
    expect(readFeedReadBridgeSource()).toBe('feed');
  });

  it('lets feed take over after detail seeded', () => {
    publishFeedReadBridge(bridge({ shareTitle: 'Detail' }), 'detail');
    const feed = bridge({ shareTitle: 'Feed' });
    publishFeedReadBridge(feed, 'feed');
    expect(readFeedReadBridge()).toBe(feed);
    expect(readFeedReadBridgeSource()).toBe('feed');
  });
});
