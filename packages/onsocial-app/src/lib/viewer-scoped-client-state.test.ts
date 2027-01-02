import { afterEach, describe, expect, it, vi } from 'vitest';

const pushDevice = vi.hoisted(() => ({ unbind: vi.fn(async () => {}) }));
vi.mock('@/lib/web-push-device', () => ({
  unbindWebPushDevice: pushDevice.unbind,
}));
import {
  peekActivityInboxSession,
  writeActivityInboxSession,
} from '@/lib/activity-inbox-session';
import { createAppCache } from '@/lib/app-cache';
import {
  peekDiscoverListSession,
  writeDiscoverListSession,
} from '@/lib/discover-list-session';
import {
  peekHomeFeedSession,
  writeHomeFeedSession,
  HOME_FEED_SSR_SESSION_KEY,
} from '@/lib/home-feed-session';
import { emptyComposerBeat } from '@/lib/composer-thread';
import {
  clearComposerThreadDraft,
  composerNewPostDraftKey,
  readComposerThreadDraft,
  writeComposerThreadDraft,
} from '@/lib/composer-thread-draft';
import {
  bindWriteDockDraftViewer,
  writeDockDraftKey,
} from '@/lib/os-write-dock';
import {
  getGlobalPostEngagement,
  isGlobalReactionPending,
  publishGlobalPostEngagement,
  setGlobalReactionPending,
} from '@/lib/post-engagement-global';
import { EMPTY_POST_ENGAGEMENT } from '@/lib/post-engagement-model';
import { getScarceCollectionSavesViewerId } from '@/lib/scarce-collection-saves-global';
import {
  getGlobalApiMutedIds,
  setGlobalApiMutedIds,
} from '@/lib/viewer-mute-global';
import { recordViewerStanding } from '@/lib/viewer-standing-ledger';
import { getGlobalViewerStandingLedger } from '@/lib/viewer-standing-global';
import {
  hideOwnedTokens,
  ownedTokenIsHidden,
} from '@/features/market/owned-token-hide';
import { resetViewerScopedClientState } from '@/lib/viewer-scoped-client-state';
import {
  clearPublicProfileFaceCacheForTests,
  peekPublicProfileFace,
  seedPublicProfileFace,
} from '@/lib/public-profile-face-seed';
import { resolveProfilePlaceSeed } from '@/lib/profile-place-open';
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
    clearPublicProfileFaceCacheForTests();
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
    writeDiscoverListSession({
      sessionKey: '__all__|all|__any__|__any__',
      tab: 'profiles',
      profiles: [],
      hasMore: false,
      tabScroll: { profiles: 120 },
    });
    hideOwnedTokens('a.near', ['night-drive:1']);

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });

    expect(peekHomeFeedSession()).toBeNull();
    expect(peekDiscoverListSession()).toBeNull();
    expect(peekActivityInboxSession()).toBeNull();
    expect(ownedTokenIsHidden('a.near', 'night-drive:1')).toBe(false);
    expect(getScarceCollectionSavesViewerId()).toBe('b.near');
  });

  it('clears viewer app caches and keeps shared ones', () => {
    const viewer = createAppCache<number>({
      name: 'test',
      max: 4,
      viewer: true,
    });
    const shared = createAppCache<number>({ name: 'test', max: 4 });
    viewer.set('a.near', 1);
    shared.set('a.near', 1);

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });

    expect(viewer.size).toBe(0);
    expect(shared.peek('a.near')).toBe(1);
  });

  it('clears post engagement overlays even when no feed is mounted', () => {
    publishGlobalPostEngagement('a.near/post/1', {
      ...EMPTY_POST_ENGAGEMENT,
      viewerReacted: true,
    });
    setGlobalReactionPending('a.near/post/1', true);

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });

    expect(getGlobalPostEngagement('a.near/post/1')).toBeUndefined();
    expect(isGlobalReactionPending('a.near/post/1')).toBe(false);
  });

  it('clears mute and standing leftovers and rebinds drafts to the next viewer', () => {
    setGlobalApiMutedIds(['muted.near']);
    recordViewerStanding(getGlobalViewerStandingLedger(), 'target.near', true);

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });

    expect(getGlobalApiMutedIds()).toEqual([]);
    expect(getGlobalViewerStandingLedger().size).toBe(0);
    expect(writeDockDraftKey('post', 'new:personal')).toBe(
      'post:new:personal:b.near'
    );
  });

  it('takes an unscoped compose leftover with the next viewer', () => {
    bindWriteDockDraftViewer(null);
    writeComposerThreadDraft('post:new:personal', [
      emptyComposerBeat({ text: 'Hi' }),
    ]);
    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });
    expect(readComposerThreadDraft('post:new:personal')).toEqual([]);
    expect(
      readComposerThreadDraft(composerNewPostDraftKey()).map((row) => row.text)
    ).toEqual(['Hi']);
    clearComposerThreadDraft(composerNewPostDraftKey());
    bindWriteDockDraftViewer(null);
  });

  it('drops visited public profile faces when a signed-in viewer signs out', async () => {
    seedPublicProfileFace({
      accountId: 'visited.near',
      displayName: 'Saved Face Name',
      moodId: 'broadsheet',
    });
    expect(peekPublicProfileFace('visited.near')?.displayName).toBe(
      'Saved Face Name'
    );

    await resetViewerScopedClientState({
      previousAccountId: 'viewer-a.near',
      nextAccountId: null,
    });

    expect(peekPublicProfileFace('visited.near')).toBeUndefined();
    expect(resolveProfilePlaceSeed('visited.near').displayName).not.toBe(
      'Saved Face Name'
    );
  });

  it('keeps visited public profile faces on login and a direct account switch', async () => {
    seedPublicProfileFace({
      accountId: 'visited.near',
      displayName: 'Saved Face Name',
      moodId: 'broadsheet',
    });

    await resetViewerScopedClientState({
      previousAccountId: null,
      nextAccountId: 'viewer-a.near',
    });
    expect(peekPublicProfileFace('visited.near')?.displayName).toBe(
      'Saved Face Name'
    );

    await resetViewerScopedClientState({
      previousAccountId: 'viewer-a.near',
      nextAccountId: 'viewer-b.near',
    });
    expect(peekPublicProfileFace('visited.near')?.displayName).toBe(
      'Saved Face Name'
    );
  });

  it('drops this browser push seat only when an account leaves', () => {
    pushDevice.unbind.mockClear();
    resetViewerScopedClientState({
      previousAccountId: null,
      nextAccountId: 'a.near',
    });
    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'A.near',
    });
    expect(pushDevice.unbind).not.toHaveBeenCalled();

    resetViewerScopedClientState({
      previousAccountId: 'a.near',
      nextAccountId: 'b.near',
    });
    resetViewerScopedClientState({
      previousAccountId: 'b.near',
      nextAccountId: null,
    });
    expect(pushDevice.unbind).toHaveBeenCalledTimes(2);
  });

  afterEach(() => {
    bindWriteDockDraftViewer(null);
  });
});
