import { afterEach, describe, expect, it } from 'vitest';
import {
  bindScarceCollectionSavesViewer,
  clearScarceCollectionSavesGlobal,
  copyScarceCollectionSavedIds,
  isScarceCollectionSaved,
  mergeScarceCollectionSavesFromIndexer,
  setScarceCollectionSavedLocal,
  subscribeScarceCollectionSaves,
} from '@/lib/scarce-collection-saves-global';

afterEach(() => {
  clearScarceCollectionSavesGlobal();
});

describe('scarce collection saves global', () => {
  it('keeps an optimistic save visible across a fresh indexer miss', () => {
    bindScarceCollectionSavesViewer('ada.near');
    setScarceCollectionSavedLocal('night', true);
    expect(isScarceCollectionSaved('night')).toBe(true);

    mergeScarceCollectionSavesFromIndexer([], { seedIds: ['night'] });
    expect(isScarceCollectionSaved('night')).toBe(true);
    expect(copyScarceCollectionSavedIds().has('night')).toBe(true);

    mergeScarceCollectionSavesFromIndexer(['night'], { seedIds: ['night'] });
    expect(isScarceCollectionSaved('night')).toBe(true);
  });

  it('keeps an optimistic unsave off until the indexer drops it', () => {
    bindScarceCollectionSavesViewer('ada.near');
    mergeScarceCollectionSavesFromIndexer(['night']);
    expect(isScarceCollectionSaved('night')).toBe(true);

    setScarceCollectionSavedLocal('night', false);
    expect(isScarceCollectionSaved('night')).toBe(false);

    mergeScarceCollectionSavesFromIndexer(['night']);
    expect(isScarceCollectionSaved('night')).toBe(false);

    mergeScarceCollectionSavesFromIndexer([]);
    expect(isScarceCollectionSaved('night')).toBe(false);
  });

  it('seeded probes do not wipe other bookmarks', () => {
    bindScarceCollectionSavesViewer('ada.near');
    mergeScarceCollectionSavesFromIndexer(['night', 'day']);
    mergeScarceCollectionSavesFromIndexer(['night'], { seedIds: ['night'] });
    expect(copyScarceCollectionSavedIds()).toEqual(
      new Set(['night', 'day'])
    );
  });

  it('notifies subscribers when the seat flips', async () => {
    bindScarceCollectionSavesViewer('ada.near');
    let hits = 0;
    const stop = subscribeScarceCollectionSaves(() => {
      hits += 1;
    });
    setScarceCollectionSavedLocal('night', true);
    await Promise.resolve();
    expect(hits).toBeGreaterThan(0);
    stop();
  });

  it('clears the bus when the viewer changes', () => {
    bindScarceCollectionSavesViewer('ada.near');
    setScarceCollectionSavedLocal('night', true);
    bindScarceCollectionSavesViewer('bo.near');
    expect(isScarceCollectionSaved('night')).toBe(false);
  });
});
