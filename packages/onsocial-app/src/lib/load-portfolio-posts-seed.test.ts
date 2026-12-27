import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';

const recent = vi.fn();
const loadProfileShell = vi.fn();

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, cache: <T>(fn: T) => fn };
});

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    query: {
      feed: {
        recent: (...args: unknown[]) => recent(...args),
      },
    },
  }),
}));

vi.mock('@/lib/profile-shell', () => ({
  loadProfileShell: (...args: unknown[]) => loadProfileShell(...args),
}));

import { loadPortfolioPostsSeed } from '@/lib/load-portfolio-posts-seed';

function row(postId: string): PostRow {
  return {
    accountId: 'alice.near',
    postId,
    value: JSON.stringify({ text: postId }),
    blockHeight: 10,
    blockTimestamp: 1,
  };
}

describe('loadPortfolioPostsSeed pinnedPost', () => {
  beforeEach(() => {
    recent.mockReset();
    loadProfileShell.mockReset();
  });

  it('returns the profile shell pinnedPost with the first Posts page', async () => {
    recent.mockResolvedValue({
      items: [row('newer')],
      nextBeforeBlockHeight: undefined,
      nextBeforeEventKey: undefined,
    });
    loadProfileShell.mockResolvedValue({ pinnedPost: 'buried' });

    await expect(loadPortfolioPostsSeed('alice.near')).resolves.toMatchObject({
      known: true,
      pinnedPost: 'buried',
      posts: [row('newer')],
    });
    expect(loadProfileShell).toHaveBeenCalledWith('alice.near');
  });

  it('returns a null pin when the shell has none', async () => {
    recent.mockResolvedValue({ items: [row('newer')] });
    loadProfileShell.mockResolvedValue({ pinnedPost: null });

    await expect(loadPortfolioPostsSeed('alice.near')).resolves.toMatchObject({
      pinnedPost: null,
    });
  });
});
