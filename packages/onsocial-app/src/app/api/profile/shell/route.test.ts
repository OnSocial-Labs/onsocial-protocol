import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PRIVATE_NO_STORE_HEADER,
  PUBLIC_EDGE_CACHE_HEADER,
} from '@/lib/public-edge-cache';

const loadPortfolioFaceBatch = vi.fn();
const loadPortfolioFaceOffers = vi.fn();
const loadProfileShell = vi.fn();
const fetchProfileSignals = vi.fn();

vi.mock('@/lib/load-portfolio-face-batch', () => ({
  loadPortfolioFaceBatch: (...args: unknown[]) =>
    loadPortfolioFaceBatch(...args),
}));
vi.mock('@/lib/portfolio-face-facts', () => ({
  loadPortfolioFaceOffers: (...args: unknown[]) =>
    loadPortfolioFaceOffers(...args),
}));
vi.mock('@/lib/profile-shell', () => ({
  loadProfileShell: (...args: unknown[]) => loadProfileShell(...args),
}));
vi.mock('@/lib/profile-signals', () => ({
  fetchProfileSignals: (...args: unknown[]) => fetchProfileSignals(...args),
}));

describe('profile shell face route', () => {
  beforeEach(() => {
    loadPortfolioFaceBatch.mockReset();
    loadPortfolioFaceOffers.mockReset();
    loadProfileShell.mockReset();
    fetchProfileSignals.mockReset();
    loadPortfolioFaceOffers.mockResolvedValue({ offers: [], known: true });
    fetchProfileSignals.mockResolvedValue(null);
    loadProfileShell.mockResolvedValue({
      name: 'Alice',
      avatarUrl: null,
      kind: null,
      bio: null,
      bannerUrl: null,
      bannerMedia: null,
      avatarMedia: null,
      links: null,
      location: null,
      industry: null,
      about: null,
      lead: null,
      aboutAlign: null,
      tags: null,
      photos: [],
    });
  });

  it('omits page config and skips the public cache when the face batch fails', async () => {
    loadPortfolioFaceBatch.mockResolvedValue(null);
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/profile/shell?accountId=alice.near&face=1'
      )
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(body).not.toHaveProperty('pageConfig');
    expect(body).not.toHaveProperty('articlePresence');
    expect(loadProfileShell).toHaveBeenCalledWith('alice.near');
  });

  it('returns a finished page config and asks for fresh signals when requested', async () => {
    loadPortfolioFaceBatch.mockResolvedValue({
      shell: null,
      pageConfig: { mood: { id: 'broadsheet' } },
      articlePresence: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/profile/shell?accountId=alice.near&face=1&fresh=1'
      )
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(body.pageConfig).toEqual({ mood: { id: 'broadsheet' } });
    expect(fetchProfileSignals).toHaveBeenCalledWith('alice.near', true);
    expect(loadPortfolioFaceBatch).toHaveBeenCalledWith('alice.near', {
      fresh: true,
    });
  });

  it('keeps the public edge cache on a successful face read', async () => {
    loadPortfolioFaceBatch.mockResolvedValue({
      shell: null,
      pageConfig: null,
      articlePresence: false,
    });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/profile/shell?accountId=alice.near&face=1'
      )
    );

    expect(response.headers.get('Cache-Control')).toBe(
      PUBLIC_EDGE_CACHE_HEADER
    );
    expect(fetchProfileSignals).toHaveBeenCalledWith('alice.near', false);
  });

  it('skips the public cache when the offers read fails', async () => {
    loadPortfolioFaceBatch.mockResolvedValue({
      shell: null,
      pageConfig: null,
      articlePresence: false,
    });
    loadPortfolioFaceOffers.mockResolvedValue({ offers: [], known: false });
    const { GET } = await import('./route');
    const response = await GET(
      new NextRequest(
        'http://localhost/api/profile/shell?accountId=alice.near&face=1'
      )
    );
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(PRIVATE_NO_STORE_HEADER);
    expect(body.offersKnown).toBe(false);
  });
});
