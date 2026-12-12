'use client';

import { useEffect, useState } from 'react';
import {
  classifyAccessKeyPosture,
  mergeAccountKeyPosture,
  readSignedAccountCurve,
  subscribeAccountKeyCurve,
  type AccountKeyPosture,
} from '@/lib/account-key-posture';
import { listAccessKeyPublicKeys } from '@/lib/near-access-key';

export async function readAccountKeyPosture(
  accountId: string
): Promise<AccountKeyPosture | null> {
  const keys = await listAccessKeyPublicKeys(accountId);
  if (!keys) return null;
  return classifyAccessKeyPosture(keys);
}

export function useAccountKeyPosture(
  accountId: string | null
): AccountKeyPosture | null {
  const [state, setState] = useState<{
    accountId: string;
    posture: AccountKeyPosture | null;
  } | null>(null);

  useEffect(() => {
    if (!accountId) return;
    let cancelled = false;
    const load = () => {
      void readAccountKeyPosture(accountId).then((chain) => {
        if (cancelled) return;
        setState({
          accountId,
          posture: mergeAccountKeyPosture(
            chain,
            readSignedAccountCurve(accountId)
          ),
        });
      });
    };
    load();
    const unsubscribe = subscribeAccountKeyCurve(() => {
      if (!cancelled) load();
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [accountId]);

  if (!accountId || state?.accountId !== accountId) return null;
  return state.posture;
}
