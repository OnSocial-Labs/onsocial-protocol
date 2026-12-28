import type { OnSocial, PostRow } from '@onsocial/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearViewerAppCaches } from '@/lib/app-cache';
import {
  loadIndexedPollTallies,
  loadViewerPollVotes,
  rememberViewerPollVote,
  seedPollTallies,
} from '@/lib/poll-vote-cache';
import { withViewerPollVote } from '@/lib/poll-votes';
import { postKey } from '@/lib/post-display';
import { loadFeedPollTallies } from '@/lib/prepare-feed-paint';

function pollPost(postId: string): PostRow {
  return {
    accountId: 'alice.near',
    postId,
    value: JSON.stringify({
      v: 1,
      text: 'Pick',
      embeds: [{ kind: 'poll', question: 'Which?', options: ['A', 'B'] }],
    }),
  } as PostRow;
}

const target = (postId: string) => ({
  owner: 'alice.near',
  postId,
  optionCount: 2,
});

function client() {
  const graphql = vi.fn(
    async (req: { variables: Record<string, unknown> }) => ({
      data: {
        dataUpdates: Object.entries(req.variables)
          .filter(([name]) => /^p\d+$/.test(name))
          .map(([, like]) => ({
            accountId: 'bob.near',
            path: `bob.near/${String(like).slice(1)}`,
            value: '{"optionIndex":1,"timestamp":1}',
            blockHeight: 5,
            operation: 'set',
          })),
      },
    })
  );
  const get = vi.fn(async (paths: string[]) =>
    paths.map((path) => ({
      requested_key: path,
      deleted: false,
      value: '{"optionIndex":0,"timestamp":2}',
    }))
  );
  return {
    graphql,
    get,
    os: { query: { graphql }, social: { get } } as unknown as OnSocial,
  };
}

describe('poll vote cache', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {});
    clearViewerAppCaches();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('shares one read between the page seed and the visible polls', async () => {
    const { os, graphql } = client();
    const posts = [pollPost('a'), pollPost('b')];
    const [seed, visible] = await Promise.all([
      loadFeedPollTallies(posts, os),
      loadIndexedPollTallies(os, [target('b')], 'bob.near'),
    ]);
    expect(graphql).toHaveBeenCalledTimes(1);
    expect(seed[postKey(posts[1]!)]?.counts).toEqual([0, 1]);
    expect(visible['alice.near:b']?.viewerOptionIndex).toBe(1);
    await loadIndexedPollTallies(os, [target('a')]);
    expect(graphql).toHaveBeenCalledTimes(1);
  });

  it('reuses server totals for guests and reads votes for a viewer', async () => {
    const { os, graphql } = client();
    const post = pollPost('c');
    seedPollTallies([post], {
      [postKey(post)]: { counts: [3, 0], total: 3, viewerOptionIndex: null },
    });
    const guest = await loadIndexedPollTallies(os, [target('c')]);
    expect(guest['alice.near:c']?.total).toBe(3);
    expect(graphql).not.toHaveBeenCalled();
    const viewer = await loadIndexedPollTallies(os, [target('c')], 'bob.near');
    expect(viewer['alice.near:c']?.viewerOptionIndex).toBe(1);
    expect(graphql).toHaveBeenCalledTimes(1);
  });

  it('does not keep a failed read', async () => {
    const { os, graphql } = client();
    graphql.mockRejectedValueOnce(new Error('down'));
    expect(await loadFeedPollTallies([pollPost('d')], os)).toEqual({});
    const retry = await loadIndexedPollTallies(os, [target('d')]);
    expect(retry['alice.near:d']?.total).toBe(1);
  });

  it('reads the viewer choice once and keeps a confirmed vote', async () => {
    const { os, get } = client();
    expect(await loadViewerPollVotes(os, 'bob.near', [target('e')])).toEqual({
      'alice.near:e': 0,
    });
    rememberViewerPollVote('bob.near', 'alice.near', 'e', 1);
    expect(await loadViewerPollVotes(os, 'bob.near', [target('e')])).toEqual({
      'alice.near:e': 1,
    });
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('moves a changed vote and counts a new one', () => {
    const base = { counts: [1, 1], total: 2, viewerOptionIndex: 0 };
    expect(withViewerPollVote(base, 1)).toEqual({
      counts: [0, 2],
      total: 2,
      viewerOptionIndex: 1,
    });
    expect(
      withViewerPollVote({ ...base, viewerOptionIndex: null }, 1).total
    ).toBe(3);
  });
});
