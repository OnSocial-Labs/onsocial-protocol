'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  DM_BACKUP_DEVICE_ID,
  DmBackupError,
  backupDeviceFromPhrase,
  base64ToBytes,
  createQrLinkPayload,
  dmDeviceFingerprint,
  encodeQrLink,
  generateRecoveryPhrase,
  historyGrantForMessage,
  parseQrLink,
  qrLinkLive,
  restoreBackupDevice,
  restoreBackupFromRoot,
  unwrapBackupRoot,
  verifyQrTransferTarget,
  wrapBackupRoot,
  type DmDeviceRecord,
} from '@onsocial/sdk';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import {
  clearPendingPhrase,
  readPendingPhrase,
  writePendingPhrase,
} from '@/features/messages/dm-backup-pending';
import {
  DmPhraseEntry,
  DmPhraseReveal,
  DmQrPanel,
  DmRestoreChoices,
  DmShownWords,
  pickConfirmSlots,
} from '@/features/messages/dm-backup-views';
import { readDmDevice } from '@/features/messages/dm-device-store';
import {
  importBackupMailbox,
  writeRestoredHistory,
} from '@/features/messages/dm-history-store';
import {
  passkeyPrfAvailable,
  requestPasskeyPrf,
} from '@/features/messages/dm-passkey';
import { useDmDevice } from '@/features/messages/use-dm-device';
import { dmAcctSigner, dmWalletSigner } from '@/features/messages/dm-wallet';

type SetupStep = 'choose' | 'words' | 'qr';

export function DmDeviceBackupSteps({
  mode,
  onBack,
  onChanged,
}: {
  mode: 'setup' | 'words' | 'transfer' | 'receive';
  onBack: () => void;
  onChanged: () => void;
}) {
  const getDmClient = useDmGatewayClient();
  const [phrase, setPhrase] = useState<string[] | null>(null);
  const [slots] = useState(() => pickConfirmSlots());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string[] | null>(null);
  const [qr, setQr] = useState<{
    code: string;
    imageUrl: string;
    exp: number;
  } | null>(null);
  const [paste, setPaste] = useState('');

  const beginPhrase = async () => {
    setError(null);
    setPending(true);
    try {
      const { accountId } = await getDmClient(false);
      const existing = await readPendingPhrase(accountId);
      const words = (existing ?? generateRecoveryPhrase()).split(' ');
      if (!existing) await writePendingPhrase(accountId, words.join(' '));
      setPhrase(words);
    } catch {
      setError("Those words didn't save on this device.");
    } finally {
      setPending(false);
    }
  };

  const confirmPhrase = async (answers: string[]) => {
    if (!phrase) return;
    const matches = slots.every(
      (slot, index) => answers[index]?.trim().toLowerCase() === phrase[slot]
    );
    if (!matches) {
      setError('Those words do not match. Check the list and try again.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      const { client, accountId, wallet } = await getDmClient(true);
      const { device } = await backupDeviceFromPhrase({
        accountId,
        phrase: phrase.join(' '),
      });
      await client.dm.registerBackupDevice({
        accountId,
        device,
        signAcct: dmAcctSigner(wallet, accountId),
        walletSigner: dmWalletSigner(wallet, accountId),
      });
      const local = await readDmDevice(accountId);
      if (local) {
        try {
          await client.dm.deleteBackupBlob({ accountId, device: local });
        } catch {
          // A phrase backup does not keep a passkey blob.
        }
      }
      await clearPendingPhrase(accountId);
      onChanged();
      onBack();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That backup didn't save."
      );
    } finally {
      setPending(false);
    }
  };

  const beginPasskey = async () => {
    setPending(true);
    setError(null);
    try {
      const { client, accountId, wallet } = await getDmClient(true);
      const words = generateRecoveryPhrase();
      const { root, device } = await backupDeviceFromPhrase({
        accountId,
        phrase: words,
      });
      const prf = await requestPasskeyPrf({ accountId, mode: 'create' });
      const blob = wrapBackupRoot({ root, prfOut: prf.prf, phrase: words });
      const local = await readDmDevice(accountId);
      if (!local) throw new Error('Register this device first.');
      const current = await client.dm.getBackupBlob();
      await client.dm.putBackupBlob({
        accountId,
        device: local,
        blob: {
          credentialId: prf.credentialId,
          seq: (current?.seq ?? 0) + 1,
          nonce: blob.nonce,
          ciphertext: blob.ciphertext,
        },
      });
      await client.dm.registerBackupDevice({
        accountId,
        device,
        signAcct: dmAcctSigner(wallet, accountId),
        walletSigner: dmWalletSigner(wallet, accountId),
      });
      onChanged();
      onBack();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That backup didn't save."
      );
    } finally {
      setPending(false);
    }
  };

  const showWords = async () => {
    setPending(true);
    setError(null);
    try {
      const { client, accountId } = await getDmClient(true);
      const blob = await client.dm.getBackupBlob();
      if (!blob?.credentialId) {
        setError('Recovery words are shown once, during phrase setup.');
        return;
      }
      const prf = await requestPasskeyPrf({
        accountId,
        mode: 'get',
        credentialId: blob.credentialId,
      });
      const opened = unwrapBackupRoot({
        blob: { nonce: blob.nonce, ciphertext: blob.ciphertext },
        prfOut: prf.prf,
      });
      if (!opened.phrase) {
        setError('Recovery words are not stored with this passkey.');
        return;
      }
      setShown(opened.phrase.split(' '));
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'Unlock the passkey again to show the recovery words.'
      );
    } finally {
      setPending(false);
    }
  };

  const showReceive = async () => {
    setPending(true);
    setError(null);
    try {
      const { accountId } = await getDmClient(false);
      const local = await readDmDevice(accountId);
      if (!local) throw new Error('Register this device first.');
      const { client } = await getDmClient(false);
      const record = await client.dm.getDevice(accountId, local.id);
      if (!record) throw new Error('This device is not on chain yet.');
      const payload = createQrLinkPayload({
        account: accountId,
        deviceId: record.device_id,
        fingerprint: dmDeviceFingerprint({
          accountId,
          deviceId: record.device_id,
          ed25519: record.ed25519,
          mlKem1024: record.ml_kem1024,
        }),
      });
      const code = encodeQrLink(payload);
      const imageUrl = await QRCode.toDataURL(code, {
        margin: 1,
        width: 280,
        errorCorrectionLevel: 'M',
      });
      setQr({ code, imageUrl, exp: payload.exp });
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That code didn't start."
      );
    } finally {
      setPending(false);
    }
  };

  useEffect(() => {
    if (mode !== 'receive') return;
    const timer = window.setTimeout(() => {
      void showReceive();
    }, 0);
    return () => window.clearTimeout(timer);
    // The QR is created once when Receive opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const sendHistory = async () => {
    setPending(true);
    setError(null);
    try {
      const payload = parseQrLink(paste.trim());
      if (!payload || !qrLinkLive(payload)) {
        setError('This code expired.');
        return;
      }
      const { client, accountId } = await getDmClient(true);
      if (payload.account !== accountId) {
        setError('That code is for a different account.');
        return;
      }
      const record = await client.dm.getDevice(accountId, payload.device_id);
      if (!record) {
        setError('That device is not registered.');
        return;
      }
      const check = verifyQrTransferTarget(record, payload);
      if (!check.ok) {
        setError(
          check.reason === 'fp'
            ? "That code doesn't match the device on chain."
            : 'That code does not match this account.'
        );
        return;
      }
      const local = await readDmDevice(accountId);
      if (!local) throw new Error('Register this device first.');
      const ed = base64ToBytes(record.ed25519);
      const kem = base64ToBytes(record.ml_kem1024);
      if (!ed || !kem) throw new Error('That device record is invalid.');
      const page = await client.dm.list({ accountId, device: local });
      const grants = page.messages.map((message) =>
        historyGrantForMessage({
          sender: local,
          accountId,
          target: {
            accountId,
            deviceId: record.device_id,
            ed25519PublicKey: ed,
            mlKemPublicKey: kem,
          },
          messageId: message.id,
          wrap: message.wrap,
          token: payload.t,
          exp: payload.exp,
        })
      );
      if (grants.length > 0) {
        await client.dm.postHistoryGrants({ accountId, device: local, grants });
      }
      onBack();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "That history didn't send."
      );
    } finally {
      setPending(false);
    }
  };

  if (mode === 'words') {
    if (shown) return <DmShownWords words={shown} onBack={onBack} />;
    return (
      <div className="messages-backup">
        <p className="messages-backup-title">Show recovery words</p>
        <p className="messages-register-note">
          A fresh passkey unlock unwraps the words. They stay hidden until then.
        </p>
        {error ? (
          <p className="messages-backup-error" role="alert">
            {error}
          </p>
        ) : null}
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            pending={pending}
            pendingLabel="Unlocking passkey"
            onClick={() => void showWords()}
          >
            Unlock passkey
          </OsSheetAction>
          <OsSheetAction type="button" variant="ghost" onClick={onBack}>
            Back
          </OsSheetAction>
        </OsSheetActions>
      </div>
    );
  }

  if (mode === 'receive') {
    return (
      <DmQrPanel
        title="Receive on this device"
        code={qr?.code ?? null}
        imageUrl={qr?.imageUrl ?? null}
        exp={qr?.exp ?? null}
        error={error}
        onBack={onBack}
      />
    );
  }

  if (mode === 'transfer') {
    return (
      <DmQrPanel
        title="Transfer history via QR"
        code={null}
        imageUrl={null}
        exp={null}
        error={error}
        paste={{
          value: paste,
          onChange: setPaste,
          onSubmit: () => void sendHistory(),
          pending,
        }}
        onBack={onBack}
      />
    );
  }

  if (phrase) {
    return (
      <DmPhraseReveal
        words={phrase}
        slots={slots}
        pending={pending}
        error={error}
        onConfirm={(answers) => void confirmPhrase(answers)}
        onBack={() => {
          setPhrase(null);
          setError(null);
        }}
      />
    );
  }

  return (
    <MethodChoice
      pending={pending}
      error={error}
      passkey={passkeyPrfAvailable()}
      onPhrase={() => void beginPhrase()}
      onPasskey={() => void beginPasskey()}
      onBack={onBack}
    />
  );
}

function MethodChoice({
  pending,
  error,
  passkey,
  onPhrase,
  onPasskey,
  onBack,
}: {
  pending: boolean;
  error: string | null;
  passkey: boolean;
  onPhrase: () => void;
  onPasskey: () => void;
  onBack: () => void;
}) {
  return (
    <div className="messages-backup">
      <p className="messages-backup-title">Set up backup</p>
      <p className="messages-register-note">
        {passkey
          ? 'Passkey is the default when this browser supports it. Recovery words stay behind a fresh unlock.'
          : 'This browser has no passkey PRF. Use 12 recovery words. They stay pending until you confirm three of them.'}
      </p>
      {error ? (
        <p className="messages-backup-error" role="alert">
          {error}
        </p>
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        {passkey ? (
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            pending={pending}
            pendingLabel="Saving backup"
            onClick={onPasskey}
          >
            Use passkey
          </OsSheetAction>
        ) : null}
        <OsSheetAction
          type="button"
          variant={passkey ? 'ghost' : 'primary'}
          ready={!passkey}
          pending={pending && !passkey}
          pendingLabel="Preparing words"
          onClick={onPhrase}
        >
          Use recovery words
        </OsSheetAction>
        <OsSheetAction type="button" variant="ghost" onClick={onBack}>
          Back
        </OsSheetAction>
      </OsSheetActions>
    </div>
  );
}

export function DmRestorePanel({
  backup,
  freshPending,
  onStartFresh,
  onRestored,
}: {
  backup: DmDeviceRecord | null;
  freshPending: boolean;
  onStartFresh: () => void;
  onRestored: () => void;
}) {
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice } = useDmDevice();
  const [step, setStep] = useState<SetupStep>('choose');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{
    code: string;
    imageUrl: string;
    exp: number;
  } | null>(null);

  const restorePhrase = async (phrase: string) => {
    if (!backup) return;
    setPending(true);
    setError(null);
    try {
      const { client, accountId } = await getDmClient(true);
      const backupKeys = await restoreBackupDevice({
        accountId,
        phrase,
        record: backup,
      });
      const { device } = await registerThisDevice();
      const items = await importBackupMailbox({
        list: async (cursor) =>
          client.dm.list({
            accountId,
            device: backupKeys,
            ...(cursor ? { cursor } : {}),
          }),
        openText: (message) => client.dm.openText(message, backupKeys),
      });
      await writeRestoredHistory(accountId, device, items);
      onRestored();
    } catch (caught) {
      setError(
        caught instanceof DmBackupError && caught.code === 'WRONG_WORDS'
          ? 'Wrong words.'
          : "Those words didn't restore this device."
      );
    } finally {
      setPending(false);
    }
  };

  const restorePasskey = async () => {
    if (!backup) return;
    setPending(true);
    setError(null);
    try {
      const { client, accountId } = await getDmClient(true);
      const blob = await client.dm.getBackupBlob();
      if (!blob) throw new Error('No passkey backup is stored.');
      const prf = await requestPasskeyPrf({
        accountId,
        mode: 'get',
        credentialId: blob.credentialId,
      });
      const opened = unwrapBackupRoot({
        blob: { nonce: blob.nonce, ciphertext: blob.ciphertext },
        prfOut: prf.prf,
      });
      const backupKeys = restoreBackupFromRoot(opened.root, backup);
      const { device } = await registerThisDevice();
      const items = await importBackupMailbox({
        list: async (cursor) =>
          client.dm.list({
            accountId,
            device: backupKeys,
            ...(cursor ? { cursor } : {}),
          }),
        openText: (message) => client.dm.openText(message, backupKeys),
      });
      await writeRestoredHistory(accountId, device, items);
      onRestored();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "That passkey didn't restore."
      );
    } finally {
      setPending(false);
    }
  };

  const receive = async () => {
    setPending(true);
    setError(null);
    try {
      const { device, record } = await registerThisDevice();
      const payload = createQrLinkPayload({
        account: record.acct_sig.account_id,
        deviceId: device.id,
        fingerprint: dmDeviceFingerprint({
          accountId: record.acct_sig.account_id,
          deviceId: record.device_id,
          ed25519: record.ed25519,
          mlKem1024: record.ml_kem1024,
        }),
      });
      const code = encodeQrLink(payload);
      const imageUrl = await QRCode.toDataURL(code, {
        margin: 1,
        width: 280,
        errorCorrectionLevel: 'M',
      });
      setQr({ code, imageUrl, exp: payload.exp });
      setStep('qr');
    } catch {
      setError("This device didn't register.");
    } finally {
      setPending(false);
    }
  };

  if (step === 'words') {
    return (
      <DmPhraseEntry
        pending={pending}
        error={error}
        onSubmit={(value) => void restorePhrase(value)}
        onBack={() => {
          setStep('choose');
          setError(null);
        }}
      />
    );
  }
  if (step === 'qr') {
    return (
      <DmQrPanel
        title="Receive on this device"
        code={qr?.code ?? null}
        imageUrl={qr?.imageUrl ?? null}
        exp={qr?.exp ?? null}
        error={error}
        onBack={() => onRestored()}
      />
    );
  }
  return (
    <DmRestoreChoices
      hasBackup={backup?.device_id === DM_BACKUP_DEVICE_ID}
      passkey={passkeyPrfAvailable() && Boolean(backup)}
      onPasskey={() => void restorePasskey()}
      onWords={() => setStep('words')}
      onQr={() => void receive()}
      onFresh={onStartFresh}
      pending={pending}
      freshPending={freshPending}
    />
  );
}
