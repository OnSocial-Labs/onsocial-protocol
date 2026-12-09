import { describe, expect, it } from 'vitest';
import {
  VARIATION_SET_STRIP_LIMIT,
  variationSetStripIndexes,
} from '@/features/scarces/drop-variation-set-strip';

describe('variationSetStripIndexes', () => {
  it('keeps the first row when Cover is already in it', () => {
    expect(variationSetStripIndexes(8, 1)).toEqual([0, 1, 2]);
    expect(variationSetStripIndexes(8, 3)).toEqual([0, 1, 2]);
  });

  it('pins Cover into the strip when it sits past the first row', () => {
    expect(variationSetStripIndexes(8, 7)).toEqual([0, 1, 6]);
    expect(variationSetStripIndexes(10, 10)).toEqual([0, 1, 9]);
  });

  it('shows every seat when the set fits the strip', () => {
    expect(variationSetStripIndexes(2, 2)).toEqual([0, 1]);
    expect(variationSetStripIndexes(3, 2)).toEqual([0, 1, 2]);
  });

  it('falls back to the first row when Cover is outside previews', () => {
    expect(variationSetStripIndexes(5, 99)).toEqual([0, 1, 2]);
    expect(variationSetStripIndexes(5, 0)).toEqual([0, 1, 2]);
  });

  it('respects the strip limit constant', () => {
    expect(VARIATION_SET_STRIP_LIMIT).toBe(3);
    expect(variationSetStripIndexes(9, 5, 3)).toHaveLength(3);
  });
});
