import { describe, expect, it } from 'vitest';
import {
  CACHE_TTL,
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
  cachePolicyHeaders,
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

  it('returns the default public header when ttl is omitted', () => {
    expect(cachePolicyHeaders({ known: true })).toEqual({
      'Cache-Control': PUBLIC_EDGE_CACHE_HEADER,
    });
    expect(cachePolicyHeaders({ known: true, ttl: 'default' })).toEqual({
      'Cache-Control':
        'public, max-age=0, s-maxage=15, stale-while-revalidate=60',
    });
  });

  it('formats each named TTL on a public success', () => {
    expect(CACHE_TTL.medium).toEqual({ sMaxAge: 30, swr: 60 });
    expect(CACHE_TTL.long).toEqual({ sMaxAge: 60, swr: 120 });
    expect(CACHE_TTL.rallyShort).toEqual({ sMaxAge: 15, swr: 45 });
    expect(cachePolicyHeaders({ known: true, ttl: 'medium' })).toEqual({
      'Cache-Control':
        'public, max-age=0, s-maxage=30, stale-while-revalidate=60',
    });
    expect(cachePolicyHeaders({ known: true, ttl: 'long' })).toEqual({
      'Cache-Control':
        'public, max-age=0, s-maxage=60, stale-while-revalidate=120',
    });
    expect(cachePolicyHeaders({ known: true, ttl: 'rallyShort' })).toEqual({
      'Cache-Control':
        'public, max-age=0, s-maxage=15, stale-while-revalidate=45',
    });
  });

  it('fails closed for unknown, failed, fresh, viewer, and unknown TTL names', () => {
    expect(cachePolicyHeaders({ known: false })).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
    expect(cachePolicyHeaders({ known: true, failed: true })).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
    expect(cachePolicyHeaders({ known: true, fresh: true })).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
    expect(cachePolicyHeaders({ known: true, viewer: true })).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
    expect(
      cachePolicyHeaders({
        known: true,
        ttl: 'unknown' as keyof typeof CACHE_TTL,
      })
    ).toEqual({
      'Cache-Control': PRIVATE_NO_STORE_HEADER,
    });
  });
});
