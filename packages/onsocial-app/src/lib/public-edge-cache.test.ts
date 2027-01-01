import { describe, expect, it } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
  profileFaceCacheTag,
  publicEdgeCacheHeaders,
} from '@/lib/public-edge-cache';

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
});
