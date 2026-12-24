import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollectionView } from '@/features/scarces/collections-data';

const {
  getOne,
  fetchPersonalPost,
  fetchIndexedPostsByRefs,
  viewNearContract,
  collectionsCurrent,
  collectionsCurrentByIds,
  events,
  serverClient,
} = vi.hoisted(() => {
  const getOne = vi.fn();
  return {
    getOne,
    fetchPersonalPost: vi.fn(),
    fetchIndexedPostsByRefs: vi.fn(),
    viewNearContract: vi.fn(),
    collectionsCurrent: vi.fn(),
    collectionsCurrentByIds: vi.fn(),
    events: vi.fn(),
    serverClient: { social: { getOne } },
  };
});

vi.mock('@/lib/create-server-onsocial-client', () => ({
  createServerOnSocialClient: () => serverClient,
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => {
    throw new Error('SSR writing hydration must not use the browser proxy');
  },
}));

vi.mock('@/lib/fetch-personal-post', () => ({
  fetchPersonalPost: (...args: unknown[]) => fetchPersonalPost(...args),
  fetchIndexedPostsByRefs: (...args: unknown[]) =>
    fetchIndexedPostsByRefs(...args),
  indexedPostRefKey: (author: string, postId: string) => `${author}\0${postId}`,
}));

vi.mock('@/lib/app-near-rpc', async () => {
  const actual =
    await vi.importActual<typeof import('@/lib/app-near-rpc')>(
      '@/lib/app-near-rpc'
    );
  return {
    ...actual,
    viewNearContract: (...args: unknown[]) => viewNearContract(...args),
  };
});

import {
  fetchCollectionsByAppPage,
  hydrateWritingManifest,
} from '@/features/scarces/collections-data';

function writingView(overrides: Partial<CollectionView> = {}): CollectionView {
  return {
    collectionId: 'drop-1',
    creatorId: 'alice.near',
    title: 'Night',
    mediaUrl: null,
    priceNear: null,
    priceYocto: '0',
    totalSupply: 1,
    minted: 0,
    remaining: 1,
    startTimeMs: null,
    endTimeMs: null,
    createdAtMs: 1,
    maxPerWallet: null,
    mintMode: 'open',
    paused: false,
    cancelled: false,
    soldOut: false,
    hasAllowlist: false,
    appId: 'hub',
    appCommissionBps: null,
    kind: 'writing',
    audioFormat: null,
    facets: [],
    playables: [],
    readables: [],
    bookPdf: null,
    writingFormat: null,
    writingManifestCid: null,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    isVariations: false,
    randomAssignment: false,
    uncancellable: false,
    seriesId: null,
    seriesTitle: null,
    eventStartsAtMs: null,
    eventEndsAtMs: null,
    eventEndsAtPreviousMs: null,
    eventStartsAtPreviousMs: null,
    place: null,
    placeName: null,
    accessEndsAtMs: null,
    royalty: null,
    sourcePostPath: 'alice.near/post/ch1',
    ...overrides,
  };
}

function catalogRow(id: string, author: string, postId: string) {
  return {
    collectionId: id,
    creatorId: author,
    appId: 'hub',
    price: '0',
    allowlistPrice: null,
    totalSupply: 1,
    mintedCount: 0,
    remaining: 1,
    startTime: null,
    endTime: null,
    createdAt: 1,
    mintMode: 'open',
    maxPerWallet: null,
    paused: false,
    cancelled: false,
    banned: false,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    randomAssignment: false,
    uncancellable: false,
    appCommissionBps: null,
    title: id,
    media: null,
    description: null,
    kind: 'writing',
    metadataTemplate: JSON.stringify({
      title: id,
      extra: JSON.stringify({
        kind: 'writing',
        sourcePost: { path: `${author}/post/${postId}` },
      }),
    }),
    metadata: null,
    extraJson: null,
    royaltyJson: null,
  };
}

describe('writing drop SSR stays on the indexer', () => {
  beforeEach(() => {
    getOne.mockReset();
    fetchPersonalPost.mockReset();
    fetchIndexedPostsByRefs.mockReset();
    viewNearContract.mockReset();
    collectionsCurrent.mockReset();
    collectionsCurrentByIds.mockReset();
    events.mockReset();
  });

  it('paints the chapter from postsCurrent and does not call social.getOne', async () => {
    fetchPersonalPost.mockResolvedValue({
      accountId: 'alice.near',
      postId: 'ch1',
      value: JSON.stringify({ text: 'Chapter one.' }),
    });

    const view = await hydrateWritingManifest(writingView());

    expect(view.readables[0]?.text).toBe('Chapter one.');
    expect(fetchPersonalPost).toHaveBeenCalledOnce();
    expect(fetchPersonalPost).toHaveBeenCalledWith(
      { author: 'alice.near', postId: 'ch1' },
      serverClient
    );
    expect(getOne).not.toHaveBeenCalled();
    expect(viewNearContract).not.toHaveBeenCalled();
  });

  it('leaves the chapter empty when the indexer has no post', async () => {
    fetchPersonalPost.mockResolvedValue(null);

    const view = await hydrateWritingManifest(writingView());

    expect(view.readables).toEqual([]);
    expect(getOne).not.toHaveBeenCalled();
    expect(viewNearContract).not.toHaveBeenCalled();
  });

  it('loads a thin hub catalog in one postsCurrent read', async () => {
    collectionsCurrent.mockResolvedValue([]);
    events.mockResolvedValue([
      { collectionId: 'drop-a' },
      { collectionId: 'drop-b' },
    ]);
    collectionsCurrentByIds.mockResolvedValue([
      catalogRow('drop-a', 'alice.near', 'a'),
      catalogRow('drop-b', 'bob.near', 'b'),
    ]);
    fetchIndexedPostsByRefs.mockResolvedValue(
      new Map([
        [
          'alice.near\0a',
          {
            accountId: 'alice.near',
            postId: 'a',
            value: JSON.stringify({ text: 'Alice chapter.' }),
          },
        ],
      ])
    );
    const catalogGetOne = vi.fn();

    const page = await fetchCollectionsByAppPage('hub', {
      limit: 48,
      client: {
        social: { getOne: catalogGetOne },
        query: {
          scarces: {
            collectionsCurrent,
            events,
            collectionsCurrentByIds,
          },
        },
      } as never,
    });

    expect(fetchIndexedPostsByRefs).toHaveBeenCalledOnce();
    expect(fetchPersonalPost).not.toHaveBeenCalled();
    expect(catalogGetOne).not.toHaveBeenCalled();
    expect(getOne).not.toHaveBeenCalled();
    expect(viewNearContract).not.toHaveBeenCalled();
    const byId = new Map(page.views.map((view) => [view.collectionId, view]));
    expect(byId.get('drop-a')?.readables[0]?.text).toBe('Alice chapter.');
    expect(byId.get('drop-b')?.readables).toEqual([]);
  });
});
