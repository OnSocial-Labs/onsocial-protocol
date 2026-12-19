import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollectionView } from '@/features/scarces/collections-data';

const fetchCollectionPreferIndexerOrThrow = vi.fn();
const accountHoldsCollection = vi.fn();

vi.mock('@/features/scarces/collections-data', () => ({
  fetchCollectionPreferIndexerOrThrow: (...args: unknown[]) =>
    fetchCollectionPreferIndexerOrThrow(...args),
}));

vi.mock('@/lib/pinned-song-catalog', () => ({
  accountHoldsCollection: (...args: unknown[]) =>
    accountHoldsCollection(...args),
}));

vi.mock('@/lib/pinned-page-catalog', () => ({
  catalogViewFromCollection: (view: CollectionView) => ({
    collectionId: view.collectionId,
    title: view.title,
    kind: view.kind,
    playables: view.playables,
    creatorId: view.creatorId,
    mediaUrl: view.mediaUrl,
    writingFormat: view.writingFormat,
    readables: view.readables,
    writingManifestCid: view.writingManifestCid,
    bookPdf: view.bookPdf,
  }),
}));

function audioView(overrides: Partial<CollectionView> = {}): CollectionView {
  return {
    collectionId: 'night-drive',
    creatorId: 'guest.testnet',
    title: 'Night Drive',
    mediaUrl: null,
    priceNear: null,
    priceYocto: '0',
    totalSupply: 1,
    minted: 1,
    remaining: 0,
    startTimeMs: null,
    endTimeMs: null,
    eventStartsAtMs: null,
    eventEndsAtMs: null,
    place: null,
    kind: 'audio',
    playables: [{ title: 'Open' }],
    ...overrides,
  } as CollectionView;
}

describe('resolvePinnedSong', () => {
  beforeEach(() => {
    fetchCollectionPreferIndexerOrThrow.mockReset();
    accountHoldsCollection.mockReset();
  });

  it('names a held collected song', async () => {
    fetchCollectionPreferIndexerOrThrow.mockResolvedValue(audioView());
    accountHoldsCollection.mockResolvedValue(true);
    const { resolvePinnedSong } = await import('./resolve-customize-pin');
    await expect(
      resolvePinnedSong('owner.testnet', 'night-drive')
    ).resolves.toEqual({
      eligible: true,
      choice: expect.objectContaining({
        id: 'night-drive',
        title: 'Night Drive',
        source: 'collected',
      }),
    });
  });

  it('treats a missing drop as ineligible', async () => {
    fetchCollectionPreferIndexerOrThrow.mockResolvedValue(null);
    const { resolvePinnedSong } = await import('./resolve-customize-pin');
    await expect(resolvePinnedSong('owner.testnet', 'gone')).resolves.toEqual({
      eligible: false,
      choice: null,
    });
  });

  it('throws when the drop lookup fails', async () => {
    fetchCollectionPreferIndexerOrThrow.mockRejectedValue(
      new Error('indexer down')
    );
    const { resolvePinnedSong } = await import('./resolve-customize-pin');
    await expect(
      resolvePinnedSong('owner.testnet', 'night-drive')
    ).rejects.toThrow('indexer down');
  });

  it('throws when the hold check fails', async () => {
    fetchCollectionPreferIndexerOrThrow.mockResolvedValue(audioView());
    accountHoldsCollection.mockRejectedValue(new Error('vault down'));
    const { resolvePinnedSong } = await import('./resolve-customize-pin');
    await expect(
      resolvePinnedSong('owner.testnet', 'night-drive')
    ).rejects.toThrow('vault down');
  });
});
