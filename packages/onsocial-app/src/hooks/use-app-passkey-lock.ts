'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  APP_PASSKEY_LOCK_UNAVAILABLE,
  appPasskeyLockEnabled,
  disableAppPasskeyLock,
  enableAppPasskeyLockFromDevice,
  readAppPasskeyLockRecord,
  subscribeAppPasskeyLock,
  unlockAppPasskeyLock,
} from '@/lib/app-passkey-lock';
import { rewriteDmDevicesForPasskeyLock } from '@/features/messages/dm-device-store';
import {
  passkeyPrfAvailable,
  requestPasskeyPrf,
} from '@/features/messages/dm-passkey';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import { useAppWallet } from '@/contexts/app-wallet-context';

export function useAppPasskeyLockEnabled() {
  return useSyncExternalStore(
    subscribeAppPasskeyLock,
    appPasskeyLockEnabled,
    () => false
  );
}

export function useAppPasskeyLockToggle() {
  const enabled = useAppPasskeyLockEnabled();
  const { accountId } = useAppWallet();
  const getDmClient = useDmGatewayClient();

  const setEnabled = useCallback(
    async (next: boolean): Promise<{ ok: boolean; message?: string }> => {
      if (!accountId) {
        return { ok: false, message: APP_PASSKEY_LOCK_UNAVAILABLE };
      }
      if (next) {
        return enableAppPasskeyLockFromDevice({
          accountId,
          passkeyAvailable: passkeyPrfAvailable(),
          readBackupCredentialId: async () => {
            const { client } = await getDmClient(false);
            const blob = await client.dm.getBackupBlob();
            return blob?.credentialId?.trim() || null;
          },
          requestPrf: requestPasskeyPrf,
          rewriteDevices: (encrypt) => rewriteDmDevicesForPasskeyLock(encrypt),
        });
      }
      try {
        const record = readAppPasskeyLockRecord();
        const prf = await requestPasskeyPrf({
          accountId: record?.accountId ?? accountId,
          mode: 'get',
          credentialId: record?.credentialId,
        });
        await disableAppPasskeyLock({
          prf: prf.prf,
          rewriteDevices: () => rewriteDmDevicesForPasskeyLock(false),
          resealDevices: () => rewriteDmDevicesForPasskeyLock(true),
        });
        return { ok: true };
      } catch (caught) {
        return {
          ok: false,
          message:
            caught instanceof Error
              ? caught.message
              : 'Passkey lock stayed on.',
        };
      }
    },
    [accountId, getDmClient]
  );

  return { enabled, setEnabled };
}

export async function unlockAppWithPasskey(): Promise<void> {
  const record = readAppPasskeyLockRecord();
  if (!record) return;
  const prf = await requestPasskeyPrf({
    accountId: record.accountId,
    mode: 'get',
    credentialId: record.credentialId,
  });
  await unlockAppPasskeyLock(prf.prf);
}
