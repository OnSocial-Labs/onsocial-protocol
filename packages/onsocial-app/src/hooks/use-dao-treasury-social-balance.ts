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
  const [treasuryYocto, setTreasuryYocto] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const id = daoAccountId?.trim() ?? '';

  useEffect(() => {
    if (!enabled || !id) {
      setTreasuryYocto(null);
      setLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchWalletSocialBalanceYocto(id)
      .then((yocto) => {
        if (cancelled) return;
        setTreasuryYocto(yocto);
        setLoading(false);
      })
      .catch((cause) => {
        if (cancelled) return;
        setTreasuryYocto(null);
        setLoading(false);
        setError(
          cause instanceof Error
            ? cause.message
            : 'Could not load treasury SOCIAL.'
        );
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, id, epoch]);

  return {
    treasuryYocto,
    loading,
    error,
    refresh: () => setEpoch((value) => value + 1),
  };
}
