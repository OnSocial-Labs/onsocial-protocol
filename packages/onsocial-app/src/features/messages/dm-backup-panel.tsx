'use client';

import { useEffect, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  DM_BACKUP_DEVICE_ID,
  DmBackupError,
  backupDeviceFromPhrase,
  base64ToBytes,
  createQrLinkPayload,
  decodeHex,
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
import { publishPasskeyBackup } from '@/features/messages/dm-backup-actions';
import {
  DM_BACKUP_COVERS_COPY,
  DM_BACKUP_REPLACE_COPY,
  DM_BACKUP_WALLET_COPY,
} from '@/features/messages/dm-device-gate';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import {
  clearPendingPhrase,
  readPendingPhrase,
  writePendingPhrase,
} from '@/features/messages/dm-backup-pending';
import {
  DmBackupSheet,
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
  setRestoreNotice,
  writeRestoredHistory,
  type RestoredHistoryItem,
} from '@/features/messages/dm-history-store';
import {
  eachMailboxPage,
  ingestQrGrants,
  recordQrIntake,
} from '@/features/messages/dm-qr-transfer';
import {
  passkeyPrfAvailable,
  requestPasskeyPrf,
} from '@/features/messages/dm-passkey';
import { useDmDevice } from '@/features/messages/use-dm-device';
import {
  dmAcctSigner,
  dmWalletDelegateSigner,
  dmWalletSigner,
} from '@/features/messages/dm-wallet';

type SetupStep = 'choose' | 'words' | 'qr';

type QrSession = { code: string; imageUrl: string; exp: number; token: string };

function useQrIntake(setStatus: (status: string) => void) {
  const getDmClient = useDmGatewayClient();
  const timer = useRef<number | null>(null);
  const inFlight = useRef(false);
  const seen = useRef(new Set<string>());
  const total = useRef<number | null>(null);
  const generation = useRef(0);

  const stopIntake = () => {
    generation.current += 1;
    if (timer.current != null) {
      window.clearInterval(timer.current);
      timer.current = null;
    }
  };

  const startIntake = (session: QrSession) => {
    stopIntake();
    const gen = ++generation.current;
    seen.current = new Set();
    total.current = null;
    const run = async () => {
      if (generation.current !== gen || inFlight.current) return;
      if (Date.now() >= session.exp) {
        const progress = recordQrIntake(seen.current, [], total.current, true);
        setStatus(
          progress.count > 0
            ? `Saved ${progress.count} messages.`
            : 'This code expired.'
        );
        stopIntake();
        return;
      }
      inFlight.current = true;
      try {
        const { client, accountId } = await getDmClient(false);
        if (generation.current !== gen) return;
        const local = await readDmDevice(accountId);
        if (!local || generation.current !== gen) return;
        const page = await client.dm.listHistoryGrants({
          accountId,
          device: local,
          token: session.token,
        });
        if (generation.current !== gen) return;
        for (const grant of page.grants) {
          if (grant.totalGrants && grant.totalGrants > 0) {
            total.current = Math.max(total.current ?? 0, grant.totalGrants);
          }
        }
        const taken = await ingestQrGrants({
          grants: page.grants,
          reader: local,
          token: session.token,
          nowMs: Date.now(),
          senderKey: async (senderAccountId, deviceId) => {
            const record = await client.dm.getDevice(senderAccountId, deviceId);
            if (record) {
              const key = base64ToBytes(record.ed25519);
              if (!key) return null;
              if (record.mldsa_sha256) {
                return {
                  key,
                  mldsa: record.mldsaKey ?? null,
                  pq: true,
                  unverified: !record.mldsaKey,
                };
              }
              return { key, unverified: false };
            }
            if (!/^[0-9a-f]{64}$/.test(deviceId)) return null;
            const key = decodeHex(deviceId);
            // The id is the Ed25519 key. A deleted PQ sender's 3,309-byte
            // signature is opened unverified, not checked as Ed25519.
            return key ? { key, unverified: true } : null;
          },
        });
        if (generation.current !== gen) return;
        const freshIds: string[] = [];
        const freshItems: RestoredHistoryItem[] = [];
        for (let index = 0; index < taken.ackIds.length; index += 1) {
          const id = taken.ackIds[index];
          if (!id || seen.current.has(id)) continue;
          freshIds.push(id);
          const item = taken.items[index];
          if (item) freshItems.push(item);
        }
        if (freshIds.length > 0) {
          await writeRestoredHistory(accountId, local, freshItems);
          if (generation.current !== gen) return;
          await client.dm.ackHistoryGrants({
            accountId,
            device: local,
            ids: freshIds,
          });
        }
        if (generation.current !== gen) return;
        const progress = recordQrIntake(
          seen.current,
          freshIds,
          total.current,
          false
        );
        const saved =
          progress.count > 0
            ? progress.done || total.current == null
              ? `Saved ${progress.count} messages.`
              : `Saved ${progress.count} of ${total.current} messages.`
            : null;
        if (progress.done) {
          setStatus(
            saved
              ? taken.skipped > 0
                ? `${saved} ${
                    taken.skipped === 1
                      ? '1 message could not be opened.'
                      : `${taken.skipped} messages could not be opened.`
                  }`
                : saved
              : 'Waiting for the other device.'
          );
          stopIntake();
          return;
        }
        setStatus(
          saved
            ? taken.skipped > 0
              ? `${saved} Some grants could not be opened.`
              : saved
            : taken.skipped > 0
              ? 'Waiting for the other device. Some grants could not be opened.'
              : 'Waiting for the other device.'
        );
      } catch {
        if (generation.current === gen) {
          setStatus('Waiting for the other device.');
        }
      } finally {
        inFlight.current = false;
      }
    };
    timer.current = window.setInterval(() => void run(), 2000);
    void run();
  };

  useEffect(() => stopIntake, []);
  return { startIntake, stopIntake };
}

export function DmDeviceBackupSteps({
  mode,
  backupConfigured = false,
  onBack,
  onChanged,
}: {
  mode: 'setup' | 'words' | 'transfer' | 'receive';
  backupConfigured?: boolean;
  onBack: () => void;
  onChanged: () => void;
}) {
  const getDmClient = useDmGatewayClient();
  const [phrase, setPhrase] = useState<string[] | null>(null);
  const [slots] = useState(() => pickConfirmSlots());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useState<string[] | null>(null);
  const [qr, setQr] = useState<QrSession | null>(null);
  const [paste, setPaste] = useState('');
  const [replaceArmed, setReplaceArmed] = useState(false);
  const [pendingAccount, setPendingAccount] = useState<string | null>(null);
  const [receiveStatus, setReceiveStatus] = useState<string | null>(null);
  const { startIntake, stopIntake } = useQrIntake(setReceiveStatus);

  const beginPhrase = async () => {
    setError(null);
    setPending(true);
    try {
      const { accountId } = await getDmClient(false);
      const existing = await readPendingPhrase(accountId);
      const words = (existing ?? generateRecoveryPhrase()).split(' ');
      if (!existing) await writePendingPhrase(accountId, words.join(' '));
      setPendingAccount(accountId);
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
        walletDelegateSigner: dmWalletDelegateSigner(wallet, accountId),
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
      setPendingAccount(null);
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
      await publishPasskeyBackup({
        registerBackupDevice: () =>
          client.dm.registerBackupDevice({
            accountId,
            device,
            signAcct: dmAcctSigner(wallet, accountId),
            walletSigner: dmWalletSigner(wallet, accountId),
            walletDelegateSigner: dmWalletDelegateSigner(wallet, accountId),
          }),
        putBackupBlob: () =>
          client.dm.putBackupBlob({
            accountId,
            device: local,
            blob: {
              credentialId: prf.credentialId,
              seq: (current?.seq ?? 0) + 1,
              nonce: blob.nonce,
              ciphertext: blob.ciphertext,
            },
          }),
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
      const session = {
        code,
        imageUrl,
        exp: payload.exp,
        token: payload.t,
      };
      setQr(session);
      setReceiveStatus('Waiting for the other device.');
      startIntake(session);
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

  const sendHistory = async (raw = paste) => {
    setPending(true);
    setError(null);
    try {
      const payload = parseQrLink(raw.trim());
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
      const messages = await eachMailboxPage((cursor) =>
        client.dm.list({
          accountId,
          device: local,
          ...(cursor ? { cursor } : {}),
        })
      );
      const grants = messages.map((message) =>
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
          ciphertext: message.ciphertext,
          messageNonce: message.nonce,
          recipientAccountId: message.recipientAccountId,
          conversationId: message.conversationId,
          messageCreatedAt: message.createdAt,
          messageSenderAccountId: message.senderAccountId,
          messageSenderDeviceId: message.senderDeviceId,
          messageSignature: message.signature,
          messageWrapHashes: message.wrapHashes,
          totalGrants: messages.length,
        })
      );
      for (let index = 0; index < grants.length; index += 100) {
        await client.dm.postHistoryGrants({
          accountId,
          device: local,
          grants: grants.slice(index, index + 100),
        });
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
        status={receiveStatus}
        onCopy={
          qr
            ? () => {
                void navigator.clipboard.writeText(qr.code);
              }
            : undefined
        }
        onBack={() => {
          stopIntake();
          onBack();
        }}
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
          onSubmit: (raw) => void sendHistory(raw ?? paste),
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
          if (pendingAccount) void clearPendingPhrase(pendingAccount);
          setPendingAccount(null);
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
      backupConfigured={backupConfigured}
      replaceArmed={replaceArmed}
      onArm={() => setReplaceArmed(true)}
      onPhrase={() => void beginPhrase()}
      onPasskey={() => void beginPasskey()}
      onBack={onBack}
    />
  );
}

function skippedCopy(skipped: number): string {
  return skipped === 1
    ? '1 message could not be opened.'
    : `${skipped} messages could not be opened.`;
}

const RESTORE_REGISTER_COPY = "This device didn't register.";
const RESTORE_PASSKEY_CANCELLED_COPY =
  "Passkey unlock didn't finish. Try again or enter recovery words.";
const RESTORE_PASSKEY_UNAVAILABLE_COPY =
  "This passkey isn't available. Enter recovery words or choose Receive on this device.";
const RESTORE_PASSKEY_MISMATCH_COPY = "This passkey doesn't match your backup.";
const RESTORE_PASSKEY_GENERIC_COPY = "That passkey didn't restore.";

type RestoreAttempt = 'fresh' | 'receive' | 'passkey';
type PasskeyRestoreStage =
  | 'setup'
  | 'passkey'
  | 'unwrap'
  | 'register'
  | 'import';

function caughtName(caught: unknown): string {
  if (caught && typeof caught === 'object' && 'name' in caught) {
    const name = (caught as { name?: unknown }).name;
    return typeof name === 'string' ? name : '';
  }
  return '';
}

function caughtMessage(caught: unknown): string {
  if (typeof caught === 'string') return caught;
  if (caught && typeof caught === 'object' && 'message' in caught) {
    const message = (caught as { message?: unknown }).message;
    return typeof message === 'string' ? message : '';
  }
  return '';
}

function caughtCode(caught: unknown): string {
  if (caught instanceof DmBackupError) return caught.code;
  if (caught && typeof caught === 'object' && 'code' in caught) {
    const code = (caught as { code?: unknown }).code;
    return typeof code === 'string' ? code : '';
  }
  return '';
}

function passkeyRestoreCopy(
  caught: unknown,
  stage: PasskeyRestoreStage
): string {
  if (stage === 'register') return RESTORE_REGISTER_COPY;
  const name = caughtName(caught);
  const message = caughtMessage(caught);
  if (stage === 'passkey') {
    if (
      name === 'NotAllowedError' ||
      name === 'AbortError' ||
      message === 'Passkey was cancelled.'
    ) {
      return RESTORE_PASSKEY_CANCELLED_COPY;
    }
    if (
      name === 'NotSupportedError' ||
      name === 'SecurityError' ||
      name === 'ConstraintError' ||
      message === 'This browser cannot use a passkey.' ||
      message === 'Unlock the passkey again to show the recovery words.'
    ) {
      return RESTORE_PASSKEY_UNAVAILABLE_COPY;
    }
    return RESTORE_PASSKEY_GENERIC_COPY;
  }
  if (message === 'No passkey backup is stored.') {
    return RESTORE_PASSKEY_UNAVAILABLE_COPY;
  }
  if (caughtCode(caught) === 'MISMATCH') return RESTORE_PASSKEY_MISMATCH_COPY;
  return RESTORE_PASSKEY_GENERIC_COPY;
}

function MethodChoice({
  pending,
  error,
  passkey,
  backupConfigured,
  replaceArmed,
  onArm,
  onPhrase,
  onPasskey,
  onBack,
}: {
  pending: boolean;
  error: string | null;
  passkey: boolean;
  backupConfigured: boolean;
  replaceArmed: boolean;
  onArm: () => void;
  onPhrase: () => void;
  onPasskey: () => void;
  onBack: () => void;
}) {
  const locked = backupConfigured && !replaceArmed;
  return (
    <div className="messages-backup">
      <p className="messages-register-note">{DM_BACKUP_COVERS_COPY}</p>
      <p className="messages-register-note">{DM_BACKUP_WALLET_COPY}</p>
      {backupConfigured ? (
        <p className="messages-backup-error" role="alert">
          {DM_BACKUP_REPLACE_COPY}
        </p>
      ) : null}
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
        {locked ? (
          <OsSheetAction type="button" variant="danger" ready onClick={onArm}>
            Replace backup
          </OsSheetAction>
        ) : null}
        {passkey && !locked ? (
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
        {!locked ? (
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
        ) : null}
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
  freshError = null,
  onStartFresh,
  onRestored,
}: {
  backup: DmDeviceRecord | null;
  freshPending: boolean;
  freshError?: string | null;
  onStartFresh: () => void;
  onRestored: () => void;
}) {
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice } = useDmDevice();
  const [step, setStep] = useState<SetupStep>('choose');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<RestoreAttempt | null>(null);
  const [qr, setQr] = useState<QrSession | null>(null);
  const [receiveStatus, setReceiveStatus] = useState<string | null>(null);
  const { startIntake, stopIntake } = useQrIntake(setReceiveStatus);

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
      const imported = await importBackupMailbox({
        list: async (cursor) =>
          client.dm.list({
            accountId,
            device: backupKeys,
            ...(cursor ? { cursor } : {}),
          }),
        openText: (message) =>
          client.dm.openTextWithStatus(message, backupKeys, {
            allowRevokedSender: true,
          }),
      });
      await writeRestoredHistory(accountId, device, imported.items);
      if (imported.skipped > 0) setRestoreNotice(skippedCopy(imported.skipped));
      if (imported.items.length === 0 && imported.skipped > 0) {
        setError(skippedCopy(imported.skipped));
        return;
      }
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
    let stage: PasskeyRestoreStage = 'setup';
    try {
      const { client, accountId } = await getDmClient(true);
      const blob = await client.dm.getBackupBlob();
      if (!blob) throw new Error('No passkey backup is stored.');
      stage = 'passkey';
      const prf = await requestPasskeyPrf({
        accountId,
        mode: 'get',
        credentialId: blob.credentialId,
      });
      stage = 'unwrap';
      const opened = unwrapBackupRoot({
        blob: { nonce: blob.nonce, ciphertext: blob.ciphertext },
        prfOut: prf.prf,
      });
      const backupKeys = restoreBackupFromRoot(opened.root, backup);
      stage = 'register';
      const { device } = await registerThisDevice();
      stage = 'import';
      const imported = await importBackupMailbox({
        list: async (cursor) =>
          client.dm.list({
            accountId,
            device: backupKeys,
            ...(cursor ? { cursor } : {}),
          }),
        openText: (message) =>
          client.dm.openTextWithStatus(message, backupKeys, {
            allowRevokedSender: true,
          }),
      });
      await writeRestoredHistory(accountId, device, imported.items);
      if (imported.skipped > 0) setRestoreNotice(skippedCopy(imported.skipped));
      if (imported.items.length === 0 && imported.skipped > 0) {
        setError(skippedCopy(imported.skipped));
        return;
      }
      onRestored();
    } catch (caught) {
      setError(passkeyRestoreCopy(caught, stage));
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
      const session = {
        code,
        imageUrl,
        exp: payload.exp,
        token: payload.t,
      };
      setQr(session);
      setReceiveStatus('Waiting for the other device.');
      startIntake(session);
      setStep('qr');
    } catch {
      setError("This device didn't register.");
    } finally {
      setPending(false);
    }
  };

  if (step === 'words') {
    return (
      <DmBackupSheet
        open
        title="Recovery words"
        onClose={() => {
          setStep('choose');
          setError(null);
        }}
      >
        <DmPhraseEntry
          pending={pending}
          error={error}
          onSubmit={(value) => void restorePhrase(value)}
          onBack={() => {
            setStep('choose');
            setError(null);
          }}
        />
      </DmBackupSheet>
    );
  }
  if (step === 'qr') {
    return (
      <DmBackupSheet
        open
        title="Receive on this device"
        onClose={() => {
          stopIntake();
          onRestored();
        }}
      >
        <DmQrPanel
          title="Receive on this device"
          code={qr?.code ?? null}
          imageUrl={qr?.imageUrl ?? null}
          exp={qr?.exp ?? null}
          error={error}
          status={receiveStatus}
          onCopy={
            qr
              ? () => {
                  void navigator.clipboard.writeText(qr.code);
                }
              : undefined
          }
          onBack={() => {
            stopIntake();
            onRestored();
          }}
        />
      </DmBackupSheet>
    );
  }
  const busy = pending || freshPending;
  const recordedError = busy
    ? null
    : attempt === 'fresh'
      ? (freshError ?? null)
      : attempt === 'receive' || attempt === 'passkey'
        ? error
        : null;
  const choicesError =
    recordedError === RESTORE_REGISTER_COPY ||
    recordedError === RESTORE_PASSKEY_CANCELLED_COPY ||
    recordedError === RESTORE_PASSKEY_UNAVAILABLE_COPY ||
    recordedError === RESTORE_PASSKEY_MISMATCH_COPY ||
    recordedError === RESTORE_PASSKEY_GENERIC_COPY
      ? recordedError
      : null;
  const choicesRetry =
    !choicesError || choicesError === RESTORE_PASSKEY_UNAVAILABLE_COPY
      ? undefined
      : attempt === 'fresh'
        ? onStartFresh
        : attempt === 'receive'
          ? () => void receive()
          : attempt === 'passkey'
            ? () => void restorePasskey()
            : undefined;
  return (
    <DmRestoreChoices
      hasBackup={backup?.device_id === DM_BACKUP_DEVICE_ID}
      passkey={passkeyPrfAvailable() && Boolean(backup)}
      onPasskey={() => {
        setAttempt('passkey');
        void restorePasskey();
      }}
      onWords={() => {
        setAttempt(null);
        setStep('words');
      }}
      onQr={() => {
        setAttempt('receive');
        void receive();
      }}
      onFresh={() => {
        setAttempt('fresh');
        onStartFresh();
      }}
      pending={pending}
      freshPending={freshPending}
      error={choicesError}
      onRetry={choicesRetry}
    />
  );
}
