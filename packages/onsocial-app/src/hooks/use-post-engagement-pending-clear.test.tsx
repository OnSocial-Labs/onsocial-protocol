// @vitest-environment jsdom
import { memo, useCallback } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import { resetGlobalPostEngagementForTests } from '@/lib/post-engagement-global';
import {
  EMPTY_POST_ENGAGEMENT,
  type EngagementMap,
} from '@/lib/post-engagement-model';
import { postKey } from '@/lib/post-display';
import { usePostEngagement } from '@/hooks/use-post-engagement';

const chain = vi.hoisted(() => ({
  reaction: async () => undefined as void,
  save: async () => undefined as void,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: 'alice.near',
    isConnected: true,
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
          toggle: () => chain.save(),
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

function readyInitial(post: PostRow): EngagementMap {
  return {
    [postKey(post)]: {
      ...EMPTY_POST_ENGAGEMENT,
      viewerFlagsReady: true,
      reactionCountReady: true,
      threadCountsReady: true,
      amplifyCountReady: true,
    },
  };
}

const MemoEngagementCard = memo(
  function MemoEngagementCard({
    post,
    isReactionPending,
    isSavePending,
    onLike,
    onSave,
  }: {
    post: PostRow;
    isReactionPending: (post: PostRow) => boolean;
    isSavePending: (post: PostRow) => boolean;
    onLike: () => void;
    onSave: () => void;
  }) {
    return (
      <>
        <button type="button" onClick={onLike}>
          {isReactionPending(post) ? 'like pending' : 'like idle'}
        </button>
        <button type="button" onClick={onSave}>
          {isSavePending(post) ? 'save pending' : 'save idle'}
        </button>
      </>
    );
  },
  (prev, next) =>
    prev.post === next.post &&
    prev.onLike === next.onLike &&
    prev.onSave === next.onSave &&
    prev.isReactionPending === next.isReactionPending &&
    prev.isSavePending === next.isSavePending &&
    Boolean(prev.isReactionPending(prev.post)) ===
      Boolean(next.isReactionPending(next.post)) &&
    Boolean(prev.isSavePending(prev.post)) ===
      Boolean(next.isSavePending(next.post))
);

function EngagementScreen({ post }: { post: PostRow }) {
  const engagement = usePostEngagement([post], { initial: readyInitial(post) });
  const toggleReaction = engagement.toggleReaction;
  const toggleSave = engagement.toggleSave;
  const onLike = useCallback(() => {
    void toggleReaction(post);
  }, [post, toggleReaction]);
  const onSave = useCallback(() => {
    void toggleSave(post);
  }, [post, toggleSave]);

  return (
    <MemoEngagementCard
      post={post}
      isReactionPending={engagement.isReactionPending}
      isSavePending={engagement.isSavePending}
      onLike={onLike}
      onSave={onSave}
    />
  );
}

function hold(): { gate: Promise<void>; release: () => void } {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { gate, release };
}

describe('usePostEngagement pending clear', () => {
  beforeEach(() => {
    resetGlobalPostEngagementForTests();
    chain.reaction = async () => undefined;
    chain.save = async () => undefined;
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
    cleanup();
  });

  it('stops the like pulse on a memoized card after the write settles', async () => {
    const held = hold();
    chain.reaction = () => held.gate;
    render(<EngagementScreen post={samplePost()} />);

    await act(async () => {
      screen.getByRole('button', { name: 'like idle' }).click();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'like pending' })).toBeTruthy();
    });

    await act(async () => {
      held.release();
      await held.gate;
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'like idle' })).toBeTruthy();
    });
  });

  it('stops the save pulse on a memoized card after the write settles', async () => {
    const held = hold();
    chain.save = () => held.gate;
    render(<EngagementScreen post={samplePost()} />);

    await act(async () => {
      screen.getByRole('button', { name: 'save idle' }).click();
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'save pending' })).toBeTruthy();
    });

    await act(async () => {
      held.release();
      await held.gate;
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'save idle' })).toBeTruthy();
    });
  });

  it('stops the like pulse after the write fails', async () => {
    chain.reaction = async () => {
      throw new Error('like failed');
    };
    render(<EngagementScreen post={samplePost()} />);

    await act(async () => {
      screen.getByRole('button', { name: 'like idle' }).click();
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'like idle' })).toBeTruthy();
    });
  });
});
