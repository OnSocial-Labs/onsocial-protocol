// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { resetGlobalPostEngagementForTests } from '@/lib/post-engagement-global';
import { clearEngagementLastGoodForTests } from '@/lib/engagement-last-good';
import {
  EMPTY_POST_ENGAGEMENT,
  type EngagementMap,
} from '@/lib/post-engagement-model';
import { postKey } from '@/lib/post-display';
import { usePostEngagement } from '@/hooks/use-post-engagement';

const wallet = vi.hoisted(() => ({
  accountId: 'alice.near' as string | null,
}));

const chain = vi.hoisted(() => ({
  reaction: async () => undefined as void,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: wallet.accountId,
    isConnected: Boolean(wallet.accountId),
    connect: async () => undefined,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      client: {
        reactions: {
          toggle: () => chain.reaction(),
        },
        saves: {
          toggle: async () => undefined,
        },
        social: {},
      },
    }),
  }),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      reactions: {
        statesForPosts: async () => [],
        countsForPosts: async () => [],
      },
      saves: {
        forPaths: async () => [],
      },
      threads: {
        viewerReposts: async () => [],
      },
      socialSpend: {
        amplifyCountsForPostPaths: async () => ({}),
        viewerAmplifiedForPostPaths: async () => ({}),
      },
    },
  }),
}));

function samplePost(): PostRow {
  return {
    accountId: 'carol.near',
    postId: '9',
    value: JSON.stringify({ v: 1, text: 'Hi' }),
    blockHeight: 1,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'r1',
    replyCount: 0,
    quoteCount: 0,
    repostCount: 0,
    reactionCount: 2,
    amplifyCount: 0,
  } as PostRow;
}

function readyInitial(post: PostRow, liked: boolean): EngagementMap {
  return {
    [postKey(post)]: {
      ...EMPTY_POST_ENGAGEMENT,
      viewerReacted: liked,
      viewerFlagsReady: true,
      reactionCount: 2,
      reactionCountReady: true,
      threadCountsReady: true,
      amplifyCountReady: true,
    },
  };
}

describe('usePostEngagement account sync', () => {
  beforeEach(() => {
    wallet.accountId = 'alice.near';
    chain.reaction = async () => undefined;
    resetGlobalPostEngagementForTests();
    clearEngagementLastGoodForTests();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      }
    );
  });

  afterEach(() => {
    resetGlobalPostEngagementForTests();
    clearEngagementLastGoodForTests();
  });

  it('drops the previous viewer like on every mounted copy at once', () => {
    const post = samplePost();
    const feed = renderHook(() =>
      usePostEngagement([post], { initial: readyInitial(post, true) })
    );
    const thread = renderHook(() =>
      usePostEngagement([post], { initial: readyInitial(post, true) })
    );
    expect(feed.result.current.engagement[postKey(post)]?.viewerReacted).toBe(
      true
    );

    wallet.accountId = 'bob.near';
    feed.rerender();
    thread.rerender();

    expect(feed.result.current.engagement[postKey(post)]?.viewerReacted).toBe(
      false
    );
    expect(thread.result.current.engagement[postKey(post)]?.viewerReacted).toBe(
      false
    );
    expect(
      feed.result.current.engagement[postKey(post)]?.viewerFlagsReady
    ).toBe(false);
  });

  it('paints a like on the other mounted copy in the same turn', async () => {
    const post = samplePost();
    let release!: () => void;
    chain.reaction = () =>
      new Promise<void>((resolve) => {
        release = resolve;
      });
    const feed = renderHook(() =>
      usePostEngagement([post], { initial: readyInitial(post, false) })
    );
    const thread = renderHook(() =>
      usePostEngagement([post], { initial: readyInitial(post, false) })
    );

    await act(async () => {
      void thread.result.current.toggleReaction(post);
    });

    await waitFor(() => {
      expect(
        thread.result.current.engagement[postKey(post)]?.viewerReacted
      ).toBe(true);
      expect(feed.result.current.engagement[postKey(post)]?.viewerReacted).toBe(
        true
      );
      expect(feed.result.current.isReactionPending(post)).toBe(true);
    });

    await act(async () => {
      release();
    });
  });
});
