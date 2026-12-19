// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppProfileEditor } from '@/hooks/use-app-profile-editor';

const fetchMock = vi.fn();
const getClient = vi.hoisted(() => vi.fn());
const creditAppPlatformSocialReward = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({ getClient }),
}));

vi.mock('@/lib/app-platform-rewards', () => ({
  creditAppPlatformSocialReward,
}));

const SNAPSHOT = {
  accountId: 'alice.testnet',
  hasProfile: true,
  name: 'Alice',
  location: '',
  industry: '',
  kind: 'person' as const,
  bio: '',
  about: '',
  lead: '',
  aboutAlign: 'left' as const,
  avatarUrl: null,
  bannerUrl: null,
  bannerMedia: null,
  links: {},
  pageConfig: {},
  tags: [],
  photos: [],
};

describe('useAppProfileEditor', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
    creditAppPlatformSocialReward.mockReset();
  });

  it('keeps snapshot when disabled until resetEditor()', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => SNAPSHOT,
    });
    vi.stubGlobal('fetch', fetchMock);

    const { result, rerender } = renderHook(
      ({ enabled }) => useAppProfileEditor('alice.testnet', enabled),
      { initialProps: { enabled: true } }
    );

    await waitFor(() => {
      expect(result.current.snapshot?.name).toBe('Alice');
    });

    rerender({ enabled: false });
    expect(result.current.snapshot?.name).toBe('Alice');
    expect(result.current.loading).toBe(false);

    act(() => {
      result.current.resetEditor();
    });
    expect(result.current.snapshot).toBeNull();
  });

  it('paints the saved name when the indexer read after the write fails', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ ...SNAPSHOT, hasProfile: false, name: '' }),
    });
    vi.stubGlobal('fetch', fetchMock);
    getClient.mockResolvedValue({
      accountId: 'alice.testnet',
      session: null,
      client: {
        profiles: {
          update: vi.fn().mockResolvedValue({ txHash: 'e2e-mock-tx' }),
          get: vi.fn().mockRejectedValue(new Error('Authentication required')),
          avatarUrl: () => null,
          bannerUrl: () => null,
          bannerMedia: () => null,
        },
      },
    });

    const { result } = renderHook(() =>
      useAppProfileEditor('alice.testnet', true)
    );
    await waitFor(() => {
      expect(result.current.snapshot?.hasProfile).toBe(false);
    });

    await act(async () => {
      const saved = await result.current.saveProfile({
        name: 'Ada Prime',
        location: '',
        industry: '',
        kind: 'person',
        bio: 'Builder on testnet',
        about: '',
        lead: '',
        aboutAlign: 'left',
        avatar: null,
        banner: null,
        removeAvatar: false,
        removeBanner: false,
        links: {
          website: '',
          onsocial: '',
          x: '',
          telegram: '',
          github: '',
          instagram: '',
          tiktok: '',
          linkedin: '',
          youtube: '',
          discord: '',
        },
        currentLinks: {},
        hasCurrentLinks: false,
        hasLinkInput: false,
        linkNotes: {},
        tags: [],
        photos: [],
        photoFiles: [],
      });
      expect(saved.name).toBe('Ada Prime');
      expect(saved.bio).toBe('Builder on testnet');
    });
    expect(creditAppPlatformSocialReward).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'alice.testnet',
        action: 'profile_created',
        session: null,
      })
    );
  });
});
