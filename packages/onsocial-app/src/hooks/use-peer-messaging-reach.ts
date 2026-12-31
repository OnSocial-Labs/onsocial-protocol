'use client';

import { useEffect, useState } from 'react';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import {
  peekPeerMessagingReach,
  writePeerMessagingReach,
} from '@/lib/peer-messaging-reach-cache';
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
 * Ask the indexer whether this person has a live messaging device.
 * A cached ready/unreachable answer paints on the first frame. Unknown
 * leaves Message in its normal seat until the read settles.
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
        const next = indexedPeerHasMessagingDevice(rows)
          ? 'ready'
          : 'unreachable';
        writePeerMessagingReach(pageAccountId, next);
        setSettled({ accountId: pageAccountId, reach: next });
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
  if (settled?.accountId === pageAccountId) return settled.reach;
  return peekPeerMessagingReach(pageAccountId) ?? 'unknown';
}
