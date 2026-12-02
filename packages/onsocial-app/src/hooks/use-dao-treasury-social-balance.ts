'use client';

import { useEffect, useState } from 'react';
import { fetchWalletSocialBalanceYocto } from '@/features/boost/boost-position';

/**
 * DAO wallet SOCIAL balance (treasury). Used to gate Boost / premium mood
 * unlock proposes — same read as Boost sheet.
 */
export function useDaoTreasurySocialBalance(
  daoAccountId: string | null | undefined,
  enabled: boolean
): {
  treasuryYocto: bigint | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
} {
  const [snap, setSnap] = useState<{
    id: string;
    epoch: number;
    yocto: bigint | null;
    error: string | null;
  } | null>(null);
  const [epoch, setEpoch] = useState(0);
  const id = daoAccountId?.trim() ?? '';
  const active = enabled && Boolean(id);
  const live =
    active && snap?.id === id && snap.epoch === epoch ? snap : null;

  useEffect(() => {
    if (!active) return;

    let cancelled = false;
    const fetchEpoch = epoch;
    void fetchWalletSocialBalanceYocto(id)
      .then((yocto) => {
        if (cancelled) return;
        setSnap({ id, epoch: fetchEpoch, yocto, error: null });
      })
      .catch((cause) => {
        if (cancelled) return;
        setSnap({
          id,
          epoch: fetchEpoch,
          yocto: null,
          error:
            cause instanceof Error
              ? cause.message
              : 'Could not load treasury SOCIAL.',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [active, id, epoch]);

  return {
    treasuryYocto: live?.yocto ?? null,
    loading: active && !live,
    error: live?.error ?? null,
    refresh: () => setEpoch((value) => value + 1),
  };
}
