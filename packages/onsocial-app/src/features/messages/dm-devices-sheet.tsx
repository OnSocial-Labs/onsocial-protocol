'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DmDeviceRecord } from '@onsocial/sdk';
import {
  OsActionDrawerConfirm,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  OsSurfaceRow,
  OsSurfaceRowList,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { AppSocialSessionRequiredError } from '@/hooks/use-app-onsocial-client';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import {
  deleteDmDevice,
  readDmDevice,
} from '@/features/messages/dm-device-store';
import { useDmDevice } from '@/features/messages/use-dm-device';
import {
  DM_REGISTER_DEVICE_COPY,
  dmRevokeConfirmBody,
  isDmGatewayAuthError,
} from '@/features/messages/dm-device-gate';
import {
  DmBackupSection,
  DmBackupSheet,
} from '@/features/messages/dm-backup-views';
import { DmDeviceBackupSteps } from '@/features/messages/dm-backup-panel';
import { SHEET_Z } from '@/lib/sheet-z';
import './messages.css';

function shortDeviceId(deviceId: string): string {
  if (deviceId.length < 12) return deviceId;
  return `${deviceId.slice(0, 6)}…${deviceId.slice(-4)}`;
}

export function DmDevicesBody({
  devices,
  currentDeviceId,
  loading,
  error,
  registering,
  revokePending,
  revoking,
  onRetry,
  onRegister,
  onAskRevoke,
  onCancelRevoke,
  onConfirmRevoke,
  backupConfigured,
  onSetupBackup,
  onShowWords,
  onTransfer,
  onReceive,
}: {
  devices: DmDeviceRecord[];
  currentDeviceId: string | null;
  loading: boolean;
  error: string | null;
  registering: boolean;
  revokePending: boolean;
  revoking: DmDeviceRecord | null;
  onRetry: () => void;
  onRegister: () => void;
  onAskRevoke: (device: DmDeviceRecord) => void;
  onCancelRevoke: () => void;
  onConfirmRevoke: () => void;
  backupConfigured?: boolean;
  onSetupBackup?: () => void;
  onShowWords?: () => void;
  onTransfer?: () => void;
  onReceive?: () => void;
}) {
  const registeredHere = devices.some(
    (device) => device.device_id === currentDeviceId
  );

  if (revoking) {
    return (
      <OsActionDrawerConfirm
        variant="danger"
        confirmLabel="Revoke device"
        pending={revokePending}
        pendingLabel="Revoking"
        body={dmRevokeConfirmBody(
          shortDeviceId(revoking.device_id),
          revoking.device_id === currentDeviceId
        )}
        onConfirm={onConfirmRevoke}
        onCancel={onCancelRevoke}
      />
    );
  }

  return (
    <div className="messages-devices">
      {error ? (
        <ListLoadError message={error} onRetry={onRetry} />
      ) : loading ? (
        <p className="standing-panel-empty-primary" role="status">
          Loading devices…
        </p>
      ) : devices.length === 0 ? (
        <div className="standing-panel-empty-block">
          <div className="standing-panel-empty-state">
            <p className="standing-panel-empty-primary">No devices yet.</p>
          </div>
        </div>
      ) : (
        <OsSurfaceRowList aria-label="Devices">
          {devices.map((device) => {
            const current = device.device_id === currentDeviceId;
            return (
              <OsSurfaceRow
                key={device.device_id}
                label={shortDeviceId(device.device_id)}
                description={
                  current ? 'This browser · This device' : 'Registered device'
                }
                trailing={
                  <span className="os-surface-row-badge messages-revoke-badge">
                    Revoke
                  </span>
                }
                onClick={() => onAskRevoke(device)}
              />
            );
          })}
        </OsSurfaceRowList>
      )}
      {registeredHere &&
      onSetupBackup &&
      onShowWords &&
      onTransfer &&
      onReceive ? (
        <DmBackupSection
          configured={backupConfigured === true}
          onSetup={onSetupBackup}
          onShowWords={onShowWords}
          onTransfer={onTransfer}
          onReceive={onReceive}
        />
      ) : null}
      {registeredHere ? null : (
        <>
          <p className="messages-register-note">{DM_REGISTER_DEVICE_COPY}</p>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready
              pending={registering}
              pendingLabel="Registering"
              onClick={onRegister}
            >
              Register this device
            </OsSheetAction>
          </OsSheetActions>
        </>
      )}
    </div>
  );
}

export function DmDevicesSheet({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice, revokeDevice } = useDmDevice();
  const [devices, setDevices] = useState<DmDeviceRecord[]>([]);
  const [backupConfigured, setBackupConfigured] = useState(false);
  const [currentDeviceId, setCurrentDeviceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [revoking, setRevoking] = useState<DmDeviceRecord | null>(null);
  const [revokePending, setRevokePending] = useState(false);
  const [backupStep, setBackupStep] = useState<
    'setup' | 'words' | 'transfer' | 'receive' | null
  >(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { client, accountId } = await getDmClient(false);
      const [listed, local] = await Promise.all([
        client.dm.listDevices(accountId),
        readDmDevice(accountId),
      ]);
      setCurrentDeviceId(local?.id ?? null);
      setBackupConfigured(
        listed.some(
          (device) => device.device_id === 'backup' || device.role === 'backup'
        )
      );
      setDevices(
        listed.filter(
          (device) => device.device_id !== 'backup' && device.role !== 'backup'
        )
      );
    } catch (error) {
      setError(
        isDmGatewayAuthError(error) ||
          error instanceof AppSocialSessionRequiredError ||
          (error instanceof Error &&
            /Wallet is still loading/i.test(error.message))
          ? APP_ACCESS_COPY.sessionRequired
          : "Devices didn't load."
      );
    } finally {
      setLoading(false);
    }
  }, [getDmClient]);

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [open, load]);

  const register = async () => {
    setRegistering(true);
    setError(null);
    try {
      const { device, record } = await registerThisDevice();
      setCurrentDeviceId(device.id);
      setDevices((current) => {
        const next = current.filter(
          (item) => item.device_id !== record.device_id
        );
        return [...next, record];
      });
    } catch {
      setError("This device didn't register.");
    } finally {
      setRegistering(false);
    }
  };

  const confirmRevoke = async () => {
    if (!revoking) return;
    setRevokePending(true);
    try {
      const accountId = await revokeDevice(revoking.device_id);
      const id = revoking.device_id;
      if (id === currentDeviceId) {
        await deleteDmDevice(accountId);
        setCurrentDeviceId(null);
      }
      setDevices((current) =>
        current.filter((device) => device.device_id !== id)
      );
      setRevoking(null);
    } catch {
      setRevoking(null);
      setError("That device didn't revoke.");
    } finally {
      setRevokePending(false);
    }
  };

  return (
    <OsHugSheet
      open={open}
      onClose={onClose}
      label="Devices"
      zIndex={SHEET_Z.nested}
      panelClassName="messages-devices-sheet"
      chrome="plain"
    >
      {backupStep ? (
        <DmBackupSheet
          open
          title={
            backupStep === 'transfer'
              ? 'Transfer history via QR'
              : backupStep === 'receive'
                ? 'Receive on this device'
                : backupStep === 'words'
                  ? 'Show recovery words'
                  : backupConfigured
                    ? 'Change backup method'
                    : 'Set up backup'
          }
          onClose={() => setBackupStep(null)}
        >
          <DmDeviceBackupSteps
            mode={backupStep}
            backupConfigured={backupConfigured}
            onBack={() => setBackupStep(null)}
            onChanged={() => void load()}
          />
        </DmBackupSheet>
      ) : null}
      {backupStep ? null : (
        <DmDevicesBody
          devices={devices}
          currentDeviceId={currentDeviceId}
          loading={loading && devices.length === 0}
          error={error}
          registering={registering}
          revokePending={revokePending}
          revoking={revoking}
          backupConfigured={backupConfigured}
          onRetry={() => void load()}
          onRegister={() => void register()}
          onAskRevoke={setRevoking}
          onCancelRevoke={() => setRevoking(null)}
          onConfirmRevoke={() => void confirmRevoke()}
          onSetupBackup={
            currentDeviceId ? () => setBackupStep('setup') : undefined
          }
          onShowWords={
            currentDeviceId ? () => setBackupStep('words') : undefined
          }
          onTransfer={
            currentDeviceId ? () => setBackupStep('transfer') : undefined
          }
          onReceive={
            currentDeviceId ? () => setBackupStep('receive') : undefined
          }
        />
      )}
    </OsHugSheet>
  );
}
