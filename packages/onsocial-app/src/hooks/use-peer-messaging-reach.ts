'use client';

import { useEffect, useState } from 'react';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import {
  DM_DEVICE_INDEX_LIMIT,
  DM_DEVICE_INDEX_TYPE,
  indexedDmDeviceReadIsComplete,
  indexedPeerHasMessagingDevice,
} from '@/lib/peer-messaging-reach';

export type PeerMessagingReach = 'unknown' | 'ready' | 'unreachable';

type SettledReach = {
  accountId: string;
  reach: PeerMessagingReach;
};

/**
 * After the face has painted, ask the indexer whether this person has a
 * live messaging device. First paint stays on `unknown` and keeps Message.
 * A failed or incomplete read also keeps Message.
 */
export function usePeerMessagingReach(
  pageAccountId: string,
  enabled: boolean
): PeerMessagingReach {
  const [settled, setSettled] = useState<SettledReach | null>(null);

  useEffect(() => {
    if (!enabled || !pageAccountId) return;

    let cancelled = false;
    const client = createAppOnSocialClient(pageAccountId);

    void client.query.raw
      .byType(DM_DEVICE_INDEX_TYPE, {
        accountId: pageAccountId,
        limit: DM_DEVICE_INDEX_LIMIT,
      })
      .then((rows) => {
        if (cancelled) return;
        if (!indexedDmDeviceReadIsComplete(rows)) {
          setSettled({ accountId: pageAccountId, reach: 'unknown' });
          return;
        }
        setSettled({
          accountId: pageAccountId,
          reach: indexedPeerHasMessagingDevice(rows) ? 'ready' : 'unreachable',
        });
      })
      .catch(() => {
        if (!cancelled) {
          setSettled({ accountId: pageAccountId, reach: 'unknown' });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, pageAccountId]);

  if (!enabled || !pageAccountId) return 'unknown';
  if (settled?.accountId !== pageAccountId) return 'unknown';
  return settled.reach;
}
