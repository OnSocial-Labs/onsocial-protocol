'use client';

import { useEffect, useState } from 'react';
import {
  OsSheetAction,
  OsSheetActions,
  OsSurfaceRow,
} from '@onsocial/ui';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { formatCompactBytes } from '@/lib/platform-storage-display';
import { fallbackLabel } from '@/lib/profile-display';
import { sendStorageOfferActionTransaction } from '@/lib/app-storage-transactions';
import type { SigningWallet } from '@/lib/app-storage-transactions';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  txToastConfirming,
  txToastError,
} from '@/lib/transaction-toast-copy';

type IncomingOffer = {
  poolId: string;
  maxBytes: bigint;
};

type SentOffer = {
  targetId: string;
  maxBytes: bigint;
};

function bytesLabel(maxBytes: bigint): string {
  const asNumber = Number(maxBytes);
  return formatCompactBytes(Number.isFinite(asNumber) ? asNumber : 0);
}

export function AppStorageIncomingOffers({
  accountId,
  refreshKey,
  getSigningWallet,
  onChanged,
}: {
  accountId: string;
  refreshKey: number;
  getSigningWallet: () => Promise<SigningWallet>;
  onChanged: () => void;
}) {
  const { trackTransaction } = useAppTransactionFeedback();
  const [offers, setOffers] = useState<IncomingOffer[]>([]);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [alerts, setAlerts] = useState<Record<string, string>>({});
  const [gone, setGone] = useState<Record<string, boolean>>({});

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const result = await client.query.storage.pendingOffers(accountId);
        if (!cancelled) {
          setOffers(
            result.offers.map((offer) => ({
              poolId: offer.poolId,
              maxBytes: offer.maxBytes,
            }))
          );
        }
      } catch {
        if (!cancelled) setOffers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, refreshKey]);

  if (offers.length === 0) return null;

  async function act(poolId: string, kind: 'accept' | 'decline') {
    if (pendingKey) return;
    setPendingKey(poolId);
    setAlerts((current) => {
      const next = { ...current };
      delete next[poolId];
      return next;
    });
    const name = fallbackLabel(poolId);
    try {
      const txHashes = await sendStorageOfferActionTransaction(
        getSigningWallet,
        kind === 'accept'
          ? 'storage/accept_shared_storage'
          : 'storage/decline_shared_storage',
        { pool_id: poolId }
      );
      const confirmed = await trackTransaction({
        txHashes,
        submittedMessage:
          kind === 'accept'
            ? txToastConfirming.sharingStorage
            : txToastConfirming.sharingStorage,
        successMessage:
          kind === 'accept' ? 'Storage offer accepted.' : 'Offer declined.',
        failureMessage:
          kind === 'accept'
            ? txToastError.storageShareFailed
            : txToastError.storageShareFailed,
      });
      if (!confirmed) {
        const client = createReadOnlyOnSocialClient();
        const live = await client.social.getOne(
          `${poolId}/shared_storage_offers/${accountId}`
        );
        if (!live || live.deleted || live.value == null) {
          setGone((current) => ({ ...current, [poolId]: true }));
          setAlerts((current) => ({
            ...current,
            [poolId]: 'This offer is no longer available.',
          }));
        } else if (kind === 'accept') {
          setAlerts((current) => ({
            ...current,
            [poolId]: `${name}'s pool is short on space right now. Nothing was added. Try again later or decline.`,
          }));
        } else {
          setAlerts((current) => ({
            ...current,
            [poolId]: "Couldn't decline this offer. Try again.",
          }));
        }
        return;
      }
      setOffers((current) => current.filter((offer) => offer.poolId !== poolId));
      onChanged();
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setAlerts((current) => ({
        ...current,
        [poolId]:
          kind === 'accept'
            ? "Couldn't accept this offer. Try again."
            : "Couldn't decline this offer. Try again.",
      }));
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="app-storage-choice-list">
      <span className="account-card-wallet-label">OFFERS FOR YOU</span>
      {offers.map((offer) => {
        const name = fallbackLabel(offer.poolId);
        const alert = alerts[offer.poolId];
        const unavailable = Boolean(gone[offer.poolId]);
        const busy = pendingKey === offer.poolId;
        return (
          <div key={offer.poolId}>
            <OsSurfaceRow
              className="app-storage-offer-row"
              label={`${name} offers you storage`}
              description={bytesLabel(offer.maxBytes)}
              trailing="none"
            />
            {unavailable ? null : (
              <OsSheetActions layout="row-compact" size="sm" borderless>
                <OsSheetAction
                  type="button"
                  ready={!pendingKey}
                  pending={busy}
                  disabled={Boolean(pendingKey)}
                  aria-label={`Accept storage offer from ${name}`}
                  onClick={() => void act(offer.poolId, 'accept')}
                >
                  Accept
                </OsSheetAction>
                <OsSheetAction
                  type="button"
                  variant="ghost"
                  pending={busy}
                  disabled={Boolean(pendingKey)}
                  aria-label={`Decline storage offer from ${name}`}
                  onClick={() => void act(offer.poolId, 'decline')}
                >
                  Decline
                </OsSheetAction>
              </OsSheetActions>
            )}
            {alert ? (
              <p className="app-storage-meta" role="alert">
                {alert}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function AppStorageSentOffers({
  accountId,
  refreshKey,
  extraTargetIds,
  getSigningWallet,
  onChanged,
}: {
  accountId: string;
  refreshKey: number;
  extraTargetIds: string[];
  getSigningWallet: () => Promise<SigningWallet>;
  onChanged: () => void;
}) {
  const { trackTransaction } = useAppTransactionFeedback();
  const [offers, setOffers] = useState<SentOffer[]>([]);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const extraKey = extraTargetIds.join(',');

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const client = createReadOnlyOnSocialClient();
        const result = await client.query.storage.sharesOffered(accountId, {
          extraTargetIds,
        });
        if (!cancelled) {
          setOffers(
            result.offers.map((offer) => ({
              targetId: offer.targetId,
              maxBytes: offer.maxBytes,
            }))
          );
        }
      } catch {
        if (!cancelled) setOffers([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, refreshKey, extraKey, extraTargetIds]);

  if (offers.length === 0) return null;

  async function withdraw(targetId: string) {
    if (pendingKey) return;
    setPendingKey(targetId);
    setAlert(null);
    try {
      const txHashes = await sendStorageOfferActionTransaction(
        getSigningWallet,
        'storage/withdraw_shared_storage_offer',
        { target_id: targetId }
      );
      const confirmed = await trackTransaction({
        txHashes,
        submittedMessage: txToastConfirming.sharingStorage,
        successMessage: 'Offer withdrawn.',
        failureMessage: txToastError.storageShareFailed,
      });
      if (!confirmed) {
        setAlert(
          "Couldn't withdraw this offer. It may already have been accepted or declined."
        );
        return;
      }
      setOffers((current) =>
        current.filter((offer) => offer.targetId !== targetId)
      );
      onChanged();
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      setAlert(
        "Couldn't withdraw this offer. It may already have been accepted or declined."
      );
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <div className="app-storage-choice-list">
      <span className="account-card-wallet-label">Sent offers</span>
      {offers.map((offer) => {
        const name = fallbackLabel(offer.targetId);
        return (
          <div key={offer.targetId}>
            <OsSurfaceRow
              className="app-storage-offer-row"
              label={name}
              description={bytesLabel(offer.maxBytes)}
              trailing="none"
            />
            <OsSheetActions layout="row-compact" size="sm" borderless>
              <OsSheetAction
                type="button"
                variant="ghost"
                ready={!pendingKey}
                pending={pendingKey === offer.targetId}
                disabled={Boolean(pendingKey)}
                aria-label={`Withdraw storage offer to ${name}`}
                onClick={() => void withdraw(offer.targetId)}
              >
                Withdraw offer
              </OsSheetAction>
            </OsSheetActions>
          </div>
        );
      })}
      {alert ? (
        <p className="app-storage-meta" role="alert">
          {alert}
        </p>
      ) : null}
    </div>
  );
}
