import { describe, expect, it, beforeEach } from 'vitest';
import {
  CATALOG_PLACE_MEMORY_LIMIT,
  CATALOG_PLACE_MEMORY_TTL_MS,
  applyCatalogPlacePersist,
  clearCatalogPlaceMemory,
  mergeCatalogHead,
  notePlaceRow,
  peekPlaceMemory,
  writePlaceMemory,
} from './catalog-place-memory';

describe('catalog place memory', () => {
  beforeEach(() => {
    clearCatalogPlaceMemory();
  });

  it('remembers a scroll line until the tab memory expires', () => {
    writePlaceMemory('market|all', { top: 640 }, 1_000);
    expect(peekPlaceMemory('market|all', 1_000)?.top).toBe(640);
    expect(
      peekPlaceMemory('market|all', 1_000 + CATALOG_PLACE_MEMORY_TTL_MS + 1)
    ).toBeNull();
  });

  it('keeps only the most recent places', () => {
    for (let i = 0; i <= CATALOG_PLACE_MEMORY_LIMIT; i += 1) {
      writePlaceMemory(`place-${i}`, { top: i }, 1_000);
    }
    expect(peekPlaceMemory('place-0', 1_000)).toBeNull();
    expect(
      peekPlaceMemory(`place-${CATALOG_PLACE_MEMORY_LIMIT}`, 1_000)?.top
    ).toBe(CATALOG_PLACE_MEMORY_LIMIT);
  });

  it('stores a passed tap offset when noting a row', () => {
    notePlaceRow('drops:live', 'night-drive', {
      anchorTop: 96,
      now: 1_000,
    });
    expect(peekPlaceMemory('drops:live', 1_000)).toMatchObject({
      anchorKey: 'night-drive',
      anchorTop: 96,
      top: 0,
    });
  });

  it('defaults tap offset to 0 only when the offset could not be read', () => {
    notePlaceRow('drops:live', 'night-drive', { now: 1_000 });
    expect(peekPlaceMemory('drops:live', 1_000)).toMatchObject({
      anchorKey: 'night-drive',
      anchorTop: 0,
    });
    notePlaceRow('drops:live', 'gate-pass', {
      anchorTop: null,
      now: 1_050,
    });
    expect(peekPlaceMemory('drops:live', 1_050)).toMatchObject({
      anchorKey: 'gate-pass',
      anchorTop: 0,
    });
  });

  it('keeps the row id when only the pixel line is updated', () => {
    notePlaceRow('market:all', 'listing:1', {
      anchorTop: 40,
      now: 1_000,
    });
    writePlaceMemory('market:all', { top: 880 }, 1_050);
    expect(peekPlaceMemory('market:all', 1_050)).toMatchObject({
      top: 880,
      anchorKey: 'listing:1',
      anchorTop: 40,
    });
  });

  it('persist keeps the noted row when a different row is visible', () => {
    notePlaceRow('drops:live', 'night-drive', {
      anchorTop: 72,
      top: 400,
      now: 1_000,
    });
    applyCatalogPlacePersist(
      'drops:live',
      {
        top: 520,
        noted: { key: 'night-drive', top: 72 },
        notedMountedTop: null,
        visible: { key: 'gate-pass', top: 8 },
      },
      1_100
    );
    expect(peekPlaceMemory('drops:live', 1_100)).toMatchObject({
      top: 520,
      anchorKey: 'night-drive',
      anchorTop: 72,
    });
  });

  it('persist refreshes the noted row offset when that row is still mounted', () => {
    notePlaceRow('drops:live', 'night-drive', {
      anchorTop: 72,
      now: 1_000,
    });
    applyCatalogPlacePersist(
      'drops:live',
      {
        top: 410,
        noted: { key: 'night-drive', top: 72 },
        notedMountedTop: 64,
        visible: { key: 'gate-pass', top: 8 },
      },
      1_100
    );
    expect(peekPlaceMemory('drops:live', 1_100)).toMatchObject({
      top: 410,
      anchorKey: 'night-drive',
      anchorTop: 64,
    });
  });

  it('persist keeps a negative offset when the noted row was scrolled past', () => {
    notePlaceRow('drops:live', 'night-drive', {
      anchorTop: 96,
      top: 200,
      now: 1_000,
    });
    applyCatalogPlacePersist(
      'drops:live',
      {
        top: 600,
        noted: { key: 'night-drive', top: 96 },
        notedMountedTop: -304,
        visible: { key: 'gate-pass', top: 12 },
      },
      1_100
    );
    expect(peekPlaceMemory('drops:live', 1_100)).toMatchObject({
      top: 600,
      anchorKey: 'night-drive',
      anchorTop: -304,
    });
  });

  it('persist with no scroller node keeps the noted row and offset', () => {
    notePlaceRow('drops:live', 'night-drive', {
      anchorTop: 88,
      top: 300,
      now: 1_000,
    });
    applyCatalogPlacePersist(
      'drops:live',
      {
        top: 300,
        noted: { key: 'night-drive', top: 88 },
        notedMountedTop: null,
        visible: null,
      },
      1_100
    );
    expect(peekPlaceMemory('drops:live', 1_100)).toMatchObject({
      top: 300,
      anchorKey: 'night-drive',
      anchorTop: 88,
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

  it('does not restore a known-gone id from the paged tail or a lagging head', () => {
    const merged = mergeCatalogHead(
      [
        { id: 'a', name: 'old' },
        { id: 'gone', name: 'sent' },
        { id: 'c', name: 'tail' },
      ],
      [
        { id: 'gone', name: 'lag' },
        { id: 'a', name: 'new' },
      ],
      (item) => item.id,
      new Set(['gone'])
    );
    expect(merged).toEqual([
      { id: 'a', name: 'new' },
      { id: 'c', name: 'tail' },
    ]);
  });
});
