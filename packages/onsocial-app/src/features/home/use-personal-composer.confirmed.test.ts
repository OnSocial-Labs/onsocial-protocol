// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import type { ComposerSubmit } from '@/features/guilds/guild-composer-sheet';

const submitPersonalPost = vi.fn();
const submitGuildRootPost = vi.fn();
const confirmedEvents: PostRow[] = [];

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined }),
  usePathname: () => '/home',
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    isConnected: true,
    connect: async () => undefined,
    accountId: 'alice.near',
    getSigningWallet: async () => ({
      accountId: 'alice.near',
      wallet: {},
    }),
  }),
}));

vi.mock('@/hooks/use-onsocial-writer', () => ({
  useOnSocialWriter: () => ({
    withClient: async () => ({ client: {}, accountId: 'alice.near' }),
  }),
}));

vi.mock('@/contexts/app-transaction-feedback-context', () => ({
  useAppTransactionFeedback: () => ({
    setTxResult: () => undefined,
    trackTransaction: async () => true,
  }),
}));

vi.mock('@/contexts/portfolio-mood-preview-context', () => ({
  usePortfolioMoodPreviewOptional: () => null,
}));

vi.mock('@/contexts/compose-launcher-context', () => ({
  useRegisterComposeAction: () => undefined,
}));

vi.mock('@/hooks/use-feed-reply-write-dock', () => ({
  useFeedReplyWriteDock: () => ({
    startReply: () => undefined,
    clearReply: () => undefined,
    setReplyAccessPending: () => undefined,
    replyTarget: null,
  }),
}));

vi.mock('@/hooks/use-post-author-profiles', () => ({
  usePostAuthorProfiles: () => ({}),
}));

vi.mock('@/features/guilds/use-composer-feed-targets', () => ({
  COMPOSER_PERSONAL_TARGET: 'personal',
  useComposerFeedTargets: () => ({
    feedTargetOptions: [],
    destination: 'Public',
    selectedSpace: null,
    guildLoading: false,
    resetGuildState: () => undefined,
  }),
}));

vi.mock('@/features/guilds/use-composer-dao-authors', () => ({
  COMPOSER_AUTHOR_DAO: 'dao',
  COMPOSER_AUTHOR_ME: 'me',
  useComposerDaoAuthors: () => ({
    loading: false,
    eligible: [],
    eligibilityByDao: {},
    hasEligible: false,
  }),
}));

vi.mock('@/features/guilds/guild-composer-sheet', () => ({
  ComposerSheet: () => null,
}));

vi.mock('@/features/protocol/dao-propose-confirm-sheet', () => ({
  DaoProposeConfirmSheet: () => null,
}));

vi.mock('@/features/home/submit-personal-post', async () => {
  const actual = await vi.importActual<
    typeof import('@/features/home/submit-personal-post')
  >('@/features/home/submit-personal-post');
  return {
    ...actual,
    submitPersonalPost: (...args: unknown[]) => submitPersonalPost(...args),
  };
});

vi.mock('@/features/scarces/submit-guild-drop-post', () => ({
  dispatchGuildPostConfirmed: () => undefined,
  submitGuildRootPost: (...args: unknown[]) => submitGuildRootPost(...args),
}));

vi.mock('@/features/home/assert-can-reply-to-guild-post', () => ({
  probeGuildPostWriteAccess: async () => ({ ok: true }),
}));

import { usePersonalComposer } from '@/features/home/use-personal-composer';
import {
  clearPersonalPostConfirmedBuffer,
  subscribePersonalPostConfirmed,
} from '@/features/scarces/drop-compose-host';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
    ...extra,
  };
}

function wrapper({ children }: { children?: ReactNode }) {
  return createElement('div', null, children);
}

async function submitOpenComposer(
  result: { current: ReturnType<typeof usePersonalComposer> },
  payload: ComposerSubmit = { text: 'hello' }
) {
  const sheet = result.current.sheet as {
    props: {
      children: Array<{
        props: { onSubmit: (payload: ComposerSubmit) => void };
      }>;
    };
  } | null;
  const composerSheet = sheet?.props.children[0];
  await act(async () => {
    await composerSheet?.props.onSubmit(payload);
  });
}

beforeEach(() => {
  confirmedEvents.length = 0;
  submitPersonalPost.mockReset();
  submitGuildRootPost.mockReset();
  clearPersonalPostConfirmedBuffer();
});

afterEach(() => {
  cleanup();
  clearPersonalPostConfirmedBuffer();
});

describe('usePersonalComposer personal-post-confirmed emit', () => {
  it('emits a confirmed personal root from the home/dock composer', async () => {
    const stop = subscribePersonalPostConfirmed((post) => {
      confirmedEvents.push(post);
    });
    submitPersonalPost.mockResolvedValue({
      confirmed: true,
      optimisticPost: row('alice.near', 'root-home'),
    });

    const { result } = renderHook(
      () => usePersonalComposer({ registerPen: true }),
      { wrapper }
    );
    act(() => {
      result.current.openPost();
    });
    await submitOpenComposer(result);

    expect(confirmedEvents.map((post) => post.postId)).toEqual(['root-home']);
    stop();
  });

  it('emits a confirmed personal quote and not the quoted parent alone', async () => {
    const stop = subscribePersonalPostConfirmed((post) => {
      confirmedEvents.push(post);
    });
    const target = row('bob.near', 'src');
    submitPersonalPost.mockResolvedValue({
      confirmed: true,
      optimisticPost: row('alice.near', 'cite', {
        refType: 'post',
        refPath: 'bob.near/post/src',
      }),
    });

    const { result } = renderHook(
      () => usePersonalComposer({ registerPen: false }),
      { wrapper }
    );
    await act(async () => {
      result.current.openQuote(target);
    });
    await submitOpenComposer(result);

    expect(confirmedEvents.map((post) => post.postId)).toEqual(['cite']);
    stop();
  });

  it('does not emit for a confirmed reply', async () => {
    const stop = subscribePersonalPostConfirmed((post) => {
      confirmedEvents.push(post);
    });
    const target = row('bob.near', 'src');
    submitPersonalPost.mockResolvedValue({
      confirmed: true,
      optimisticPost: row('alice.near', 'reply', {
        parentPath: 'bob.near/post/src',
      }),
    });

    const { result } = renderHook(
      () => usePersonalComposer({ registerPen: false }),
      { wrapper }
    );
    act(() => {
      result.current.openFullReply(target);
    });
    await submitOpenComposer(result);

    expect(confirmedEvents).toEqual([]);
    stop();
  });

  it('does not emit when the personal post is not confirmed', async () => {
    const stop = subscribePersonalPostConfirmed((post) => {
      confirmedEvents.push(post);
    });
    submitPersonalPost.mockResolvedValue({
      confirmed: false,
      optimisticPost: row('alice.near', 'pending'),
    });

    const { result } = renderHook(
      () => usePersonalComposer({ registerPen: true }),
      { wrapper }
    );
    act(() => {
      result.current.openPost();
    });
    await submitOpenComposer(result);

    expect(confirmedEvents).toEqual([]);
    stop();
  });
});
