import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
} from '@/lib/public-edge-cache';

const list = vi.fn();

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => ({
    offers: { list: (...args: unknown[]) => list(...args) },
  }),
}));

describe('offers route cache headers', () => {
  beforeEach(() => {
    list.mockReset();
    list.mockResolvedValue([]);
  });

  it('returns the public header for a successful single-account read, including empty offers', async () => {
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest('http://localhost/api/offers?accountId=alice.near')
    );
    const body = (await response.json()) as { offers: unknown[] };

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      PUBLIC_EDGE_CACHE_HEADER
    );
    expect(body.offers).toEqual([]);
    expect(list).toHaveBeenCalledWith('alice.near');
  });

  it('returns the public header for a successful batch read, including empty counts', async () => {
    list.mockImplementation(async (accountId: string) =>
      accountId === 'alice.near' ? [{ id: 'offer-1' }] : []
    );
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/offers?accountIds=alice.near,bob.near'
      )
    );
    const body = (await response.json()) as { counts: Record<string, number> };

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      PUBLIC_EDGE_CACHE_HEADER
    );
    expect(body.counts).toEqual({ 'alice.near': 1 });
  });

  it('returns private no-store when fresh is requested', async () => {
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/offers?accountId=alice.near&fresh=1'
      )
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
  });

  it('leaves 400, 502, and 503 responses without Cache-Control', async () => {
    const { GET } = await import('./route');
    const missing = await GET(new NextRequest('http://localhost/api/offers'));
    expect(missing.status).toBe(400);
    expect(missing.headers.get('Cache-Control')).toBeNull();

    const invalid = await GET(
      new NextRequest('http://localhost/api/offers?accountId=bad id')
    );
    expect(invalid.status).toBe(400);
    expect(invalid.headers.get('Cache-Control')).toBeNull();

    list.mockRejectedValue(new Error('Offers failed'));
    const failed = await GET(
      new NextRequest('http://localhost/api/offers?accountId=alice.near')
    );
    expect(failed.status).toBe(502);
    expect(failed.headers.get('Cache-Control')).toBeNull();

    list.mockRejectedValue(new Error('ONSOCIAL_API_KEY missing'));
    const missingKey = await GET(
      new NextRequest('http://localhost/api/offers?accountId=alice.near')
    );
    expect(missingKey.status).toBe(503);
    expect(missingKey.headers.get('Cache-Control')).toBeNull();
  });
});
