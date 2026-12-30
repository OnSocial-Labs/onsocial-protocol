// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearDiscoverListSession } from '@/lib/discover-list-session';
import { clearDiscoverListCacheForTests } from '@/lib/discover-list-cache';

const fetchDiscoverProfiles = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  usePathname: () => '/discover',
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: null,
    isConnected: false,
    isLoading: false,
    connect: () => undefined,
  }),
}));

vi.mock('@/hooks/use-app-onsocial-client', () => ({
  useAppOnSocialClient: () => ({
    getClient: async () => ({ client: {} }),
  }),
}));

vi.mock('@/lib/discover-profiles', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('@/lib/discover-profiles')>();
  return {
    ...actual,
    fetchDiscoverProfiles,
  };
});

import { useDiscoverProfiles } from '@/hooks/use-discover-profiles';

function scroller(initialTop: number): HTMLDivElement {
  const node = document.createElement('div');
  let scrollTop = initialTop;
  Object.defineProperty(node, 'scrollTop', {
    configurable: true,
    get: () => scrollTop,
    set: (value: number) => {
      scrollTop = Number(value);
    },
  });
  Object.defineProperty(node, 'scrollHeight', {
    configurable: true,
    value: 4000,
  });
  Object.defineProperty(node, 'clientHeight', {
    configurable: true,
    value: 800,
  });
  return node;
}

describe('useDiscoverProfiles tab scroll', () => {
  beforeEach(() => {
    fetchDiscoverProfiles.mockReset();
    fetchDiscoverProfiles.mockResolvedValue({
      query: '',
      face: 'all',
      industry: '',
      craft: '',
      limit: 20,
      offset: 0,
      hasMore: false,
      profiles: [],
    });
    clearDiscoverListSession();
    clearDiscoverListCacheForTests();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        json: async () => null,
      }))
    );
    window.history.replaceState({}, '', '/discover');
  });

  afterEach(() => {
    clearDiscoverListSession();
    clearDiscoverListCacheForTests();
    vi.unstubAllGlobals();
  });

  it('restores the Moving line after Topics opened at the top', async () => {
    const node = scroller(0);
    const scrollRootRef = { current: node as Element | null };
    const { result } = renderHook(() => useDiscoverProfiles(scrollRootRef));

    await waitFor(() => {
      expect(result.current.tab).toBe('trending');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(0);
    });

    node.scrollTop = 400;
    node.dispatchEvent(new Event('pointerdown'));

    act(() => {
      result.current.setTab('topics');
    });
    await waitFor(() => {
      expect(result.current.tab).toBe('topics');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(0);
    });

    act(() => {
      result.current.setTab('trending');
    });
    await waitFor(() => {
      expect(result.current.tab).toBe('trending');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(400);
    });
  });

  it('restores the saved line when popstate changes the Discover tab', async () => {
    const node = scroller(0);
    const scrollRootRef = { current: node as Element | null };
    const { result } = renderHook(() => useDiscoverProfiles(scrollRootRef));

    await waitFor(() => {
      expect(result.current.tab).toBe('trending');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(0);
    });

    node.scrollTop = 400;
    node.dispatchEvent(new Event('pointerdown'));

    window.history.replaceState({}, '', '/discover?tab=topics');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(result.current.tab).toBe('topics');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(0);
    });

    window.history.replaceState({}, '', '/discover');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(result.current.tab).toBe('trending');
    });
    await waitFor(() => {
      expect(node.scrollTop).toBe(400);
    });
  });
});
