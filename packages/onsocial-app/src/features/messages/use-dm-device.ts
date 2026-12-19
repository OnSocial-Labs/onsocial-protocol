'use client';

import { useCallback } from 'react';
import { generateDmPqDevice } from '@onsocial/sdk';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import {
  readDmDevice,
  writeDmDevice,
} from '@/features/messages/dm-device-store';
import {
  dmAcctSigner,
  dmWalletDelegateSigner,
  dmWalletSigner,
} from '@/features/messages/dm-wallet';

/** Register or revoke a DM device. Wallet fallback is always attached. */
export function useDmDevice() {
  const getDmClient = useDmGatewayClient();

  const registerThisDevice = useCallback(async () => {
    const { client, accountId, wallet } = await getDmClient(true);
    let device = await readDmDevice(accountId);
    if (!device) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      device = generateDmPqDevice();
    }
    const result = await client.dm.registerDevice({
      accountId,
      device,
      signAcct: dmAcctSigner(wallet, accountId),
      walletSigner: dmWalletSigner(wallet, accountId),
      walletDelegateSigner: dmWalletDelegateSigner(wallet, accountId),
    });
    await writeDmDevice(accountId, device);
    return { accountId, device, record: result.record };
  }, [getDmClient]);

  const revokeDevice = useCallback(
    async (deviceId: string) => {
      const { client, accountId, wallet } = await getDmClient(true);
      await client.dm.revokeDevice({
        accountId,
        deviceId,
        signerAccountId: accountId,
        walletSigner: dmWalletSigner(wallet, accountId),
      });
      return accountId;
    },
    [getDmClient]
  );

  return { registerThisDevice, revokeDevice };
}
