import { beforeEach, describe, expect, it, vi } from 'vitest';

const collection = vi.fn();

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: { scarces: { collection } },
  }),
}));

import {
  clearCollectionActivityCache,
  forgetCollectionActivity,
  loadCollectionActivity,
  peekCollectionActivity,
} from '@/features/scarces/collection-activity-cache';

describe('collection activity cache', () => {
  beforeEach(() => {
    clearCollectionActivityCache();
    collection.mockReset();
    collection.mockResolvedValue([]);
  });

  it('shares the press read with the open drop', async () => {
    await Promise.all([
      loadCollectionActivity('drop'),
      loadCollectionActivity('drop'),
    ]);
    await loadCollectionActivity('drop');
    expect(collection).toHaveBeenCalledOnce();
    expect(peekCollectionActivity('drop')).toEqual([]);
  });

  it('re-reads for a live tick or a refresh', async () => {
    await loadCollectionActivity('drop');
    await loadCollectionActivity('drop', true);
    forgetCollectionActivity('drop');
    expect(peekCollectionActivity('drop')).toBeUndefined();
    await loadCollectionActivity('drop');
    expect(collection).toHaveBeenCalledTimes(3);
  });
});
