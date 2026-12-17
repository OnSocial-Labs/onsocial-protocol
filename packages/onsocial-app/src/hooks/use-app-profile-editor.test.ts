// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useAppProfileEditor } from '@/hooks/use-app-profile-editor';

const fetchMock = vi.fn();

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({ getClient: vi.fn() }),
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
});