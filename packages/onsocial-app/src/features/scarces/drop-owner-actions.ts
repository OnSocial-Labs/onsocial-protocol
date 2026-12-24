import type { NearWalletBase } from '@hot-labs/near-connect';
import type { RelayResponse } from '@onsocial/sdk';
import type { CollectionStatus } from '@/features/scarces/collections-data';
import { createAppScarcesWalletClient } from '@/features/scarces/scarces-wallet-client';
import {
  hasUnclaimedRefundPool,
  isRefundClaimWindowClosed,
  refundClaimDaysToNs,
  refundPoolDepositYocto,
} from '@/features/scarces/drop-refund';

const NS_PER_MS = 1_000_000;

/** Pause minting on a live / upcoming drop. */
export function canPauseDrop(
  status: CollectionStatus | null | undefined
): boolean {
  return status === 'live' || status === 'upcoming';
}

/** Resume a paused drop. */
export function canResumeDrop(
  status: CollectionStatus | null | undefined
): boolean {
  return status === 'paused';
}

/**
 * Delete only when nothing has been minted — contract rejects otherwise.
 * Fair for scrubbing blank / mistaken drops.
 */
export function canDeleteDrop(
  mintedCount: number | null | undefined,
  status: CollectionStatus | null | undefined
): boolean {
  if (status === 'cancelled') return false;
  return (mintedCount ?? 0) === 0;
}

/** Cancel + optional refunds — hidden when the drop was created uncancellable. */
export function canCancelDrop(
  status: CollectionStatus | null | undefined,
  uncancellable?: boolean | null
): boolean {
  if (uncancellable) return false;
  return status != null && status !== 'cancelled';
}

/** After the claim window, reclaim leftover pool NEAR. */
export function canWithdrawUnclaimedRefunds(input: {
  cancelled: boolean;
  refundDeadlineMs?: number | null;
  refundPoolYocto?: string | null;
  nowMs?: number;
}): boolean {
  if (!input.cancelled) return false;
  if (!hasUnclaimedRefundPool(input.refundPoolYocto)) return false;
  return isRefundClaimWindowClosed(input.refundDeadlineMs, input.nowMs);
}

/**
 * Organiser can postpone a renewable ticket while the listed end is still
 * ahead. A missing end stays allowed — the contract can still set one.
 * `now >= end` matches the door: closed at that instant.
 */
export function canExtendTicketEntry(input: {
  kind?: string | null;
  renewable?: boolean | null;
  status?: CollectionStatus | null;
  eventEndsAtMs?: number | null;
  nowMs?: number;
}): boolean {
  if (input.kind !== 'ticket') return false;
  if (!input.renewable) return false;
  if (input.status === 'cancelled') return false;
  const end = input.eventEndsAtMs;
  const now = input.nowMs ?? Date.now();
  if (end != null && Number.isFinite(end) && end > 0 && now >= end)
    return false;
  return true;
}

/**
 * Coupons, memberships, and custom drops move their access end later when
 * renewable. They need an end still ahead — setting one where there was
 * none would shorten access, not extend it.
 */
export function canExtendAccessEnd(input: {
  kind?: string | null;
  renewable?: boolean | null;
  status?: CollectionStatus | null;
  accessEndsAtMs?: number | null;
  nowMs?: number;
}): boolean {
  if (
    input.kind !== 'coupon' &&
    input.kind !== 'membership' &&
    input.kind !== 'custom'
  ) {
    return false;
  }
  if (!input.renewable) return false;
  if (input.status === 'cancelled') return false;
  const end = input.accessEndsAtMs;
  if (end == null || !Number.isFinite(end) || end <= 0) return false;
  return (input.nowMs ?? Date.now()) < end;
}

export async function pauseDropCollection(
  accountId: string,
  wallet: NearWalletBase,
  collectionId: string
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  return client.scarces.collections.pause(collectionId);
}

export async function resumeDropCollection(
  accountId: string,
  wallet: NearWalletBase,
  collectionId: string
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  return client.scarces.collections.resume(collectionId);
}

export async function deleteDropCollection(
  accountId: string,
  wallet: NearWalletBase,
  collectionId: string
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  return client.scarces.collections.delete(collectionId);
}

export async function cancelDropCollection(
  accountId: string,
  wallet: NearWalletBase,
  input: {
    collectionId: string;
    refundPerTokenNear: string;
    refundableCount: number;
    claimDays: number;
  }
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  const depositYocto = refundPoolDepositYocto(
    input.refundPerTokenNear,
    input.refundableCount
  );
  return client.scarces.collections.cancel(
    input.collectionId,
    input.refundPerTokenNear,
    {
      refundDeadlineNs: refundClaimDaysToNs(input.claimDays),
      ...(depositYocto === '0' ? {} : { depositYocto }),
    }
  );
}

export async function withdrawUnclaimedDropRefunds(
  accountId: string,
  wallet: NearWalletBase,
  collectionId: string
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  return client.scarces.collections.withdrawUnclaimedRefunds(collectionId);
}

export async function claimDropTokenRefund(
  accountId: string,
  wallet: NearWalletBase,
  tokenId: string,
  collectionId: string
): Promise<RelayResponse> {
  const client = createAppScarcesWalletClient(accountId, wallet);
  return client.scarces.tokens.claimRefund(tokenId, collectionId);
}

/**
 * Postpone ticket entry, or extend an access end, with one wallet
 * confirmation. The contract stores the new end on the collection (door +
 * Facts) and on the mint template (passes bought after this).
 * `newExpiresAtMs` is wall-clock ms.
 */
export async function extendTicketEntryAccess(
  accountId: string,
  wallet: NearWalletBase,
  input: {
    collectionId: string;
    newExpiresAtMs: number;
    newStartsAtMs?: number | null;
    /** When set, a changed open must be strictly later (postpone, not pull in). */
    currentStartsAtMs?: number | null;
    /** Move an earlier sale close to the new end in the same confirmation. */
    moveSaleClose?: boolean;
    /** Current sale open in ms — the sale-close move keeps it. */
    saleOpensAtMs?: number | null;
  }
): Promise<{ responses: RelayResponse[]; eventEndsAtMs: number }> {
  const eventEndsAtMs = Math.floor(input.newExpiresAtMs);
  if (!Number.isFinite(eventEndsAtMs) || eventEndsAtMs <= Date.now()) {
    throw new Error('New end must be in the future.');
  }
  const eventStartsAtMs =
    input.newStartsAtMs != null ? Math.floor(input.newStartsAtMs) : undefined;
  if (
    eventStartsAtMs != null &&
    (!Number.isFinite(eventStartsAtMs) ||
      eventStartsAtMs <= Date.now() ||
      eventStartsAtMs >= eventEndsAtMs)
  ) {
    throw new Error('New start must be in the future and before the new end.');
  }
  if (
    eventStartsAtMs != null &&
    input.currentStartsAtMs != null &&
    Number.isFinite(input.currentStartsAtMs) &&
    eventStartsAtMs <= input.currentStartsAtMs
  ) {
    throw new Error('New start must be later than the current doors open.');
  }

  const client = createAppScarcesWalletClient(accountId, wallet);
  if (input.moveSaleClose) {
    const saleOpensAtMs =
      input.saleOpensAtMs != null && Number.isFinite(input.saleOpensAtMs)
        ? Math.floor(input.saleOpensAtMs)
        : null;
    if (saleOpensAtMs != null && saleOpensAtMs >= eventEndsAtMs) {
      throw new Error('New end must be after the sale opens.');
    }
    const response = await client.scarces.collections.postponeWithSale(
      input.collectionId,
      {
        expiresAtMs: eventEndsAtMs,
        startsAtMs: eventStartsAtMs,
        saleStartTime:
          saleOpensAtMs != null ? saleOpensAtMs * NS_PER_MS : undefined,
        saleEndTime: eventEndsAtMs * NS_PER_MS,
      }
    );
    return { responses: [response], eventEndsAtMs };
  }
  const response = await client.scarces.collections.updateTemplateExpiry(
    input.collectionId,
    eventEndsAtMs,
    eventStartsAtMs
  );

  return { responses: [response], eventEndsAtMs };
}
