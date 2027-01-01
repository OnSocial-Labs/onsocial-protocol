import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
  profileFaceCacheTag,
  publicEdgeCacheHeaders,
  revalidateProfileEdgeCache,
} from '@/lib/public-edge-cache';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('public-edge-cache', () => {
  it('normalizes account ids into deterministic cache tags', () => {
    expect(profileFaceCacheTag(' Alice.Testnet ')).toBe(
      'profile-face:alice.testnet'
    );
  });

  it('returns public edge headers by default and private no-store when bypassed', () => {
    expect(publicEdgeCacheHeaders()).toEqual({
      'Cache-Control': PUBLIC_EDGE_CACHE_HEADER,
    });
    expect(publicEdgeCacheHeaders({ bypass: true })).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
  });

  it('posts a keepalive purge request in the browser and stays silent on failure', () => {
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('offline'));
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', fetchMock);

    revalidateProfileEdgeCache('Alice.Testnet');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/revalidate/profile',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        body: JSON.stringify({ accountId: 'alice.testnet' }),
      })
    );
  });
});
