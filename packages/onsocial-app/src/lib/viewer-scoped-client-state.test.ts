import { afterEach, describe, expect, it } from 'vitest';
import {
  peekActivityInboxSession,
  writeActivityInboxSession,
} from '@/lib/activity-inbox-session';
import {
  peekHomeFeedSession,
  writeHomeFeedSession,
  HOME_FEED_SSR_SESSION_KEY,
} from '@/lib/home-feed-session';
import { getScarceCollectionSavesViewerId } from '@/lib/scarce-collection-saves-global';
import { resetViewerScopedClientState } from '@/lib/viewer-scoped-client-state';
import type { Notification, PostRow } from '@onsocial/sdk';

function feedRow(accountId: string, postId: string): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ v: 1, text: 'seed' }),
    blockHeight: 1,
    blockTimestamp: 1,
    receiptId: 'r',
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: '',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 0,
  };
}

describe('resetViewerScopedClientState', () => {
  afterEach(() => {
    resetViewerScopedClientState({ nextAccountId: null });
  });

  it('clears feed and activity inbox memory and rebinds scarce saves', () => {
    writeHomeFeedSession({
      sessionKey: HOME_FEED_SSR_SESSION_KEY,
      posts: [feedRow('a.near', '1')],
      nextOffset: undefined,
      standingNetworkIds: null,
      offsetShiftApplied: 0,
      scrollTop: 0,
      viewerAccountId: 'a.near',
      storage: false,
    });
    const notice: Notification = {
      id: 'n1',
      recipient: 'a.near',
      actor: 'b.near',
      type: 'stand',
      dedupeKey: null,
      read: false,
      source: { contract: null, receiptId: null, blockHeight: null },
      context: null,
      createdAt: '2026-09-21T00:00:00.000Z',
    };
    writeActivityInboxSession({
      accountId: 'a.near',
      items: [notice],
      nextCursor: null,
      scrollTop: 0,
    });

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });

    expect(peekHomeFeedSession()).toBeNull();
    expect(peekActivityInboxSession()).toBeNull();
    expect(getScarceCollectionSavesViewerId()).toBe('b.near');
  });
});