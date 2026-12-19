'use client';

import { useCallback, useSyncExternalStore } from 'react';
import {
  APP_PASSKEY_BACKUP_REQUIRED,
  appPasskeyLockEnabled,
  disableAppPasskeyLock,
  enableAppPasskeyLock,
  readAppPasskeyLockRecord,
  subscribeAppPasskeyLock,
  unlockAppPasskeyLock,
} from '@/lib/app-passkey-lock';
import { rewriteDmDevicesForPasskeyLock } from '@/features/messages/dm-device-store';
import { requestPasskeyPrf } from '@/features/messages/dm-passkey';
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
        return { ok: false, message: APP_PASSKEY_BACKUP_REQUIRED };
      }
      if (next) {
        let credentialId = '';
        try {
          const { client } = await getDmClient(false);
          const blob = await client.dm.getBackupBlob();
          credentialId = blob?.credentialId?.trim() ?? '';
        } catch {
          return { ok: false, message: APP_PASSKEY_BACKUP_REQUIRED };
        }
        if (!credentialId) {
          return { ok: false, message: APP_PASSKEY_BACKUP_REQUIRED };
        }
        try {
          const prf = await requestPasskeyPrf({
            accountId,
            mode: 'get',
            credentialId,
          });
          await enableAppPasskeyLock({
            accountId,
            credentialId,
            prf: prf.prf,
            rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
          });
          return { ok: true };
        } catch (caught) {
          return {
            ok: false,
            message:
              caught instanceof Error
                ? caught.message
                : 'Passkey lock stayed off.',
          };
        }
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
