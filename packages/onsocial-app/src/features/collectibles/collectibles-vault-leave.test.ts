import { describe, expect, it } from 'vitest';
import { portfolioCollectionDrawerPath } from '@/features/collectibles/collectibles-vault-leave';

describe('portfolio vault leave', () => {
  it('returns to that face’s Collectibles drawer', () => {
    expect(portfolioCollectionDrawerPath('Ada.near')).toBe(
      '/@Ada.near?tab=collection'
    );
  });
});
