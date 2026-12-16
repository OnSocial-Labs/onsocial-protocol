// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { resetGlobalPostEngagementForTests } from '@/lib/post-engagement-global';
import { usePostEngagement } from '@/hooks/use-post-engagement';

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: null,
    isConnected: false,
    connect: async () => undefined,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({
      client: {
        reactions: {},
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
    accountId: 'alice.near',
    postId: '42',
    value: JSON.stringify({ v: 1, text: 'Hi' }),
    blockHeight: 1,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'r1',
    replyCount: 0,
    quoteCount: 0,
    repostCount: 0,
    reactionCount: 0,
    amplifyCount: 0,
  } as PostRow;
}

describe('usePostEngagement share pending bus', () => {
  beforeEach(() => {
    resetGlobalPostEngagementForTests();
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

  it('blocks share on both hook instances while a repost is in flight', async () => {
    const post = samplePost();
    const feed = renderHook(() => usePostEngagement([post]));
    const thread = renderHook(() => usePostEngagement([post]));

    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    let share: Promise<boolean | undefined> | undefined;
    act(() => {
      share = feed.result.current.withSharePending(post, async () => {
        await gate;
        return true;
      });
    });

    await waitFor(() => {
      expect(feed.result.current.isSharePending(post)).toBe(true);
      expect(thread.result.current.isSharePending(post)).toBe(true);
    });

    await act(async () => {
      release();
      await share;
    });

    await waitFor(() => {
      expect(feed.result.current.isSharePending(post)).toBe(false);
      expect(thread.result.current.isSharePending(post)).toBe(false);
    });
  });
});