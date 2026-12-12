import {
  base64ToBytes,
  bytesToBase64,
  isDmMediaContentType,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmPublicDevice,
  type OnSocial,
} from '@onsocial/sdk';
import {
  activeDmMessagingDevices,
  selectDmWrapTargets,
} from '@/features/messages/dm-conversations';
import { DM_PEER_NEEDS_DEVICE } from '@/features/messages/dm-device-gate';
import type { DmPlaintextMedia } from '@/features/messages/dm-plaintext';

export function toDmPublicDevice(
  accountId: string,
  record: DmDeviceRecord
): DmPublicDevice | null {
  const ed25519PublicKey = base64ToBytes(record.ed25519);
  const mlKemPublicKey = base64ToBytes(record.ml_kem1024);
  if (!ed25519PublicKey || !mlKemPublicKey) return null;
  return {
    accountId,
    deviceId: record.device_id,
    ed25519PublicKey,
    mlKemPublicKey,
  };
}

export function localDmPublic(
  accountId: string,
  device: DmDeviceKeys
): DmPublicDevice {
  return {
    accountId,
    deviceId: device.id,
    ed25519PublicKey: device.ed25519PublicKey,
    mlKemPublicKey: device.mlKemPublicKey,
  };
}

/**
 * Wrap targets for one send. A peer with only a backup (or no device)
 * cannot read the message, so that fails before a wrap. When they have a
 * live device, their backup stays in the recipient set.
 */
export async function dmWrapPlan(input: {
  client: OnSocial;
  accountId: string;
  device: DmDeviceKeys;
  peer: string;
}): Promise<
  { recipients: DmPublicDevice[]; copies: DmPublicDevice[] } | { error: string }
> {
  const [listed, ownListed] = await Promise.all([
    input.client.dm.listDevices(input.peer),
    input.client.dm.listDevices(input.accountId),
  ]);
  if (activeDmMessagingDevices(listed).length === 0) {
    return { error: DM_PEER_NEEDS_DEVICE };
  }
  const recipients = listed.flatMap((record) => {
    const pub = toDmPublicDevice(input.peer, record);
    return pub ? [pub] : [];
  });
  if (
    recipients.filter((device) => device.deviceId !== 'backup').length === 0
  ) {
    return { error: DM_PEER_NEEDS_DEVICE };
  }
  const ownCopies = ownListed.flatMap((record) => {
    const pub = toDmPublicDevice(input.accountId, record);
    return pub ? [pub] : [];
  });
  return selectDmWrapTargets({
    self: localDmPublic(input.accountId, input.device),
    recipients,
    ownCopies,
  });
}

export async function uploadDmAttachment(
  client: OnSocial,
  accountId: string,
  device: DmDeviceKeys,
  file: File
): Promise<DmPlaintextMedia> {
  if (!isDmMediaContentType(file.type)) {
    throw new Error('Attach a photo or video.');
  }
  const uploaded = await client.dm.uploadMedia({
    accountId,
    device,
    contentType: file.type,
    plaintext: new Uint8Array(await file.arrayBuffer()),
  });
  return {
    id: uploaded.media.id,
    contentType: file.type,
    key: bytesToBase64(uploaded.key),
    nonce: bytesToBase64(uploaded.nonce),
  };
}
