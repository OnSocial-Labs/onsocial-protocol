import { beforeEach, describe, expect, it, vi } from 'vitest';

const getProfile = vi.fn();

vi.mock('react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react')>();
  return { ...actual, cache: <T>(fn: T) => fn };
});

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    profiles: {
      get: (...args: unknown[]) => getProfile(...args),
      avatarUrl: () => null,
      bannerUrl: () => null,
      avatarMedia: () => null,
      bannerMedia: () => null,
    },
  }),
}));

import { loadProfileShell } from '@/lib/profile-shell';

describe('loadProfileShell pinnedPost', () => {
  beforeEach(() => {
    getProfile.mockReset();
  });

  it('exposes a trimmed extra.pinnedPost', async () => {
    getProfile.mockResolvedValue({
      name: 'Alice',
      extra: { pinnedPost: '  post-42  ' },
    });

    await expect(loadProfileShell('alice.near')).resolves.toMatchObject({
      accountId: 'alice.near',
      pinnedPost: 'post-42',
    });
  });

  it('exposes null when extra.pinnedPost is blank', async () => {
    getProfile.mockResolvedValue({
      name: 'Alice',
      extra: { pinnedPost: '   ' },
    });

    await expect(loadProfileShell('alice.near')).resolves.toMatchObject({
      pinnedPost: null,
    });
  });
});
