import { describe, expect, it, beforeEach } from 'vitest';
import {
  CATALOG_PLACE_MEMORY_TTL_MS,
  clearCatalogPlaceMemory,
  mergeCatalogHead,
  notePlaceRow,
  peekPlaceMemory,
  peekPlaceScroll,
  writePlaceMemory,
  writePlaceScroll,
} from './catalog-place-memory';

describe('catalog place memory', () => {
  beforeEach(() => {
    clearCatalogPlaceMemory();
  });

  it('remembers a scroll line until the tab memory expires', () => {
    writePlaceScroll('market|all', 640, 1_000);
    expect(peekPlaceScroll('market|all', 1_000)).toBe(640);
    expect(
      peekPlaceScroll('market|all', 1_000 + CATALOG_PLACE_MEMORY_TTL_MS + 1)
    ).toBe(0);
  });

  it('remembers a catalog row id for remount leave', () => {
    notePlaceRow('drops:live', 'night-drive', 1_000);
    expect(peekPlaceMemory('drops:live', 1_000)).toMatchObject({
      anchorKey: 'night-drive',
      anchorTop: 0,
      top: 0,
    });
    writePlaceMemory(
      'drops:live',
      { top: 420, anchorKey: 'night-drive', anchorTop: 12 },
      1_100
    );
    expect(peekPlaceMemory('drops:live', 1_100)).toEqual({
      top: 420,
      anchorKey: 'night-drive',
      anchorTop: 12,
      at: 1_100,
    });
  });

  it('keeps the row id when only the pixel line is updated', () => {
    notePlaceRow('market:all', 'listing:1', 1_000);
    writePlaceMemory('market:all', { top: 880 }, 1_050);
    expect(peekPlaceMemory('market:all', 1_050)).toMatchObject({
      top: 880,
      anchorKey: 'listing:1',
    });
  });

  it('keeps paged rows behind a refreshed first page', () => {
    const merged = mergeCatalogHead(
      [
        { id: 'a', name: 'old' },
        { id: 'b', name: 'old' },
        { id: 'c', name: 'tail' },
      ],
      [
        { id: 'a', name: 'new' },
        { id: 'b', name: 'new' },
      ],
      (item) => item.id
    );
    expect(merged).toEqual([
      { id: 'a', name: 'new' },
      { id: 'b', name: 'new' },
      { id: 'c', name: 'tail' },
    ]);
  });

  it('clears paged rows when a refresh comes back empty', () => {
    expect(
      mergeCatalogHead([{ id: 'a' }, { id: 'b' }], [], (item) => item.id)
    ).toEqual([]);
  });

  it('uses the new page when nothing was paged further', () => {
    expect(
      mergeCatalogHead(
        [{ id: 'a' }],
        [{ id: 'b' }, { id: 'c' }],
        (item) => item.id
      )
    ).toEqual([{ id: 'b' }, { id: 'c' }]);
  });
});
