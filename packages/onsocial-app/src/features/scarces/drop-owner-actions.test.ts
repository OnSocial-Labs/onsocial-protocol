import type { NearWalletBase } from '@hot-labs/near-connect';
import { describe, expect, it, vi } from 'vitest';
import {
  canCancelDrop,
  canDeleteDrop,
  canWithdrawUnclaimedRefunds,
  extendTicketEntryAccess,
} from './drop-owner-actions';

const collections = vi.hoisted(() => ({
  updateTemplateExpiry: vi.fn(async () => ({ txHash: 'expiry' })),
  postponeWithSale: vi.fn(async () => ({ txHash: 'expiry-sale' })),
}));

vi.mock('@/features/scarces/scarces-wallet-client', () => ({
  createAppScarcesWalletClient: () => ({ scarces: { collections } }),
}));

describe('drop refund owner gates', () => {
  it('allows cancel on any non-cancelled status', () => {
    expect(canCancelDrop('live')).toBe(true);
    expect(canCancelDrop('sold_out')).toBe(true);
    expect(canCancelDrop('cancelled')).toBe(false);
  });

  it('hides cancel when the drop was created uncancellable', () => {
    expect(canCancelDrop('live', true)).toBe(false);
    expect(canCancelDrop('paused', true)).toBe(false);
    expect(canCancelDrop('live', false)).toBe(true);
    expect(canDeleteDrop(0, 'live')).toBe(true);
  });

  it('blocks delete once cancelled even with zero minted', () => {
    expect(canDeleteDrop(0, 'live')).toBe(true);
    expect(canDeleteDrop(0, 'cancelled')).toBe(false);
    expect(canDeleteDrop(2, 'live')).toBe(false);
  });

  it('allows withdraw only after the claim window with leftover pool', () => {
    expect(
      canWithdrawUnclaimedRefunds({
        cancelled: true,
        refundDeadlineMs: 1_000,
        refundPoolYocto: '100',
        nowMs: 2_000,
      })
    ).toBe(true);
    expect(
      canWithdrawUnclaimedRefunds({
        cancelled: true,
        refundDeadlineMs: 3_000,
        refundPoolYocto: '100',
        nowMs: 2_000,
      })
    ).toBe(false);
    expect(
      canWithdrawUnclaimedRefunds({
        cancelled: true,
        refundDeadlineMs: 1_000,
        refundPoolYocto: '0',
        nowMs: 2_000,
      })
    ).toBe(false);
  });
});

describe('postpone with the sale close', () => {
  const wallet = {} as NearWalletBase;
  const minute = 60_000;
  const newEnd = Math.ceil((Date.now() + 7 * 86_400_000) / minute) * minute;
  const saleOpen = Math.floor((Date.now() - 86_400_000) / minute) * minute;

  it('moves the sale close to the new end and keeps the open', async () => {
    collections.postponeWithSale.mockClear();
    collections.updateTemplateExpiry.mockClear();
    await extendTicketEntryAccess('owner.testnet', wallet, {
      collectionId: 'night',
      newExpiresAtMs: newEnd,
      moveSaleClose: true,
      saleOpensAtMs: saleOpen,
    });
    expect(collections.updateTemplateExpiry).not.toHaveBeenCalled();
    expect(collections.postponeWithSale).toHaveBeenCalledWith('night', {
      expiresAtMs: newEnd,
      startsAtMs: undefined,
      saleStartTime: saleOpen * 1_000_000,
      saleEndTime: newEnd * 1_000_000,
    });
  });

  it('leaves the sale clock alone unless asked', async () => {
    collections.postponeWithSale.mockClear();
    collections.updateTemplateExpiry.mockClear();
    await extendTicketEntryAccess('owner.testnet', wallet, {
      collectionId: 'night',
      newExpiresAtMs: newEnd,
      saleOpensAtMs: saleOpen,
    });
    expect(collections.postponeWithSale).not.toHaveBeenCalled();
    expect(collections.updateTemplateExpiry).toHaveBeenCalledWith(
      'night',
      newEnd,
      undefined
    );
  });

  it('refuses a new end before the sale opens', async () => {
    await expect(
      extendTicketEntryAccess('owner.testnet', wallet, {
        collectionId: 'night',
        newExpiresAtMs: newEnd,
        moveSaleClose: true,
        saleOpensAtMs: newEnd + minute,
      })
    ).rejects.toThrow('New end must be after the sale opens.');
  });
});
