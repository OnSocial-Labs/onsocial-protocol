'use client';

import { useCallback } from 'react';
import { generateDmDevice } from '@onsocial/sdk';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import {
  readDmDevice,
  writeDmDevice,
} from '@/features/messages/dm-device-store';
import { dmAcctSigner, dmWalletSigner } from '@/features/messages/dm-wallet';

/** Register or revoke a DM device. Wallet fallback is always attached. */
export function useDmDevice() {
  const { getClient } = useAppOnSocialClient();

  const registerThisDevice = useCallback(async () => {
    const { client, accountId, wallet } = await getClient();
    let device = await readDmDevice(accountId);
    if (!device) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      device = generateDmDevice();
      await writeDmDevice(accountId, device);
    }
    const result = await client.dm.registerDevice({
      accountId,
      device,
      signAcct: dmAcctSigner(wallet, accountId),
      walletSigner: dmWalletSigner(wallet, accountId),
    });
    return { accountId, device, record: result.record };
  }, [getClient]);

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      const { client, accountId, wallet } = await getClient();
      await client.dm.revokeDevice({
        accountId,
        deviceId,
        walletSigner: dmWalletSigner(wallet, accountId),
      });
      return accountId;
    },
    [getClient]
  );

  return { registerThisDevice, revokeDevice };
}
