'use client';

import { useEffect, useState } from 'react';
import type { AppEndorsementSupporter } from '@/lib/app-endorsement-supporters';
import {
  fetchEndorsementSupporters,
  peekEndorsementSupporters,
} from '@/lib/endorsement-supporters-client';

type FetchedSupporters = {
  key: string;
  supporters: AppEndorsementSupporter[];
  error: string | null;
};

/**
 * Who put SOCIAL on one vouch. A reopen paints the cached list, then the
 * refresh replaces it. A different vouch stays null until its own list lands.
 */
export function useEndorsementSupporters(
  endorsementId: string | null,
  { enabled, refreshKey = 0 }: { enabled: boolean; refreshKey?: number }
): { supporters: AppEndorsementSupporter[] | null; error: string | null } {
  const requestKey =
    enabled && endorsementId ? `${endorsementId}:${refreshKey}` : '';
  const [fetched, setFetched] = useState<FetchedSupporters | null>(null);
  const cached =
    requestKey && endorsementId
      ? peekEndorsementSupporters(endorsementId)
      : undefined;

  useEffect(() => {
    if (!requestKey || !endorsementId) return;
    const key = requestKey;
    let cancelled = false;
    void fetchEndorsementSupporters(endorsementId)
      .then((supporters) => {
        if (cancelled) return;
        setFetched({ key, supporters, error: null });
      })
      .catch((cause) => {
        if (cancelled) return;
        setFetched({
          key,
          supporters: [],
          error: 'Could not load supporters.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [endorsementId, requestKey]);

  const ready = fetched?.key === requestKey;
  return {
    supporters: ready ? fetched.supporters : (cached ?? null),
    error: ready ? fetched.error : null,
  };
}
