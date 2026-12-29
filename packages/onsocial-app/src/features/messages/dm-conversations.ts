import {
  DM_V1_MAX_WRAPS,
  dmConversationId,
  type DmMailboxMessage,
  type DmPublicDevice,
} from '@onsocial/sdk';
import {
  dmPreviewLabel,
  type DmPlaintext,
} from '@/features/messages/dm-plaintext';

export function dmPeerAccountId(
  conversationId: string,
  viewerAccountId: string
): string | null {
  const [left, right] = conversationId.split('::');
  if (!left || !right) return null;
  const viewer = viewerAccountId.trim().toLowerCase();
  if (left === viewer) return right;
  if (right === viewer) return left;
  return null;
}

export function dmThreadIdFor(
  viewerAccountId: string,
  peerAccountId: string
): string {
  return dmConversationId(
    viewerAccountId.trim().toLowerCase(),
    peerAccountId.trim().toLowerCase()
  );
}

const ENCRYPTED_PREVIEW = 'Encrypted message';

/**
 * Last opened line for a conversation. A newer message that is still opening,
 * or that could not be opened, keeps the previous opened line.
 */
export function dmHeldInboxPreview(
  latest: Pick<DmMailboxMessage, 'id' | 'conversationId'>,
  messages: readonly Pick<
    DmMailboxMessage,
    'id' | 'conversationId' | 'createdAt'
  >[],
  opened: Readonly<Record<string, DmPlaintext | 'sealed' | undefined>>
): string {
  const latestBody = opened[latest.id];
  if (latestBody && latestBody !== 'sealed') {
    return dmPreviewLabel(latestBody);
  }
  const prior = messages
    .filter(
      (message) =>
        message.conversationId === latest.conversationId &&
        message.id !== latest.id
    )
    .sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
    );
  for (const message of prior) {
    const body = opened[message.id];
    if (body && body !== 'sealed') return dmPreviewLabel(body);
  }
  return ENCRYPTED_PREVIEW;
}

/** Newest message in each conversation, in inbox order. */
export function groupDmInbox(
  messages: readonly DmMailboxMessage[]
): DmMailboxMessage[] {
  const latest = new Map<string, DmMailboxMessage>();
  for (const message of messages) {
    const current = latest.get(message.conversationId);
    if (!current || message.createdAt > current.createdAt) {
      latest.set(message.conversationId, message);
    }
  }
  return [...latest.values()].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
  );
}

/**
 * A backup record can be wrapped so a later restore opens those messages.
 * It is not a device the person can read on. `selectDmWrapTargets` keeps
 * every device it is given — drop backups before the "can they read this"
 * check, then pass the full list into the wrap plan.
 */
export function isDmBackupDevice(record: {
  device_id: string;
  role?: string | null;
}): boolean {
  return record.device_id === 'backup' || record.role === 'backup';
}

export function activeDmMessagingDevices<
  T extends { device_id: string; role?: string | null },
>(records: readonly T[]): T[] {
  return records.filter((record) => !isDmBackupDevice(record));
}

export function selectDmWrapTargets(input: {
  self: DmPublicDevice;
  recipients: readonly DmPublicDevice[];
  ownCopies: readonly DmPublicDevice[];
  max?: number;
}):
  | { recipients: DmPublicDevice[]; copies: DmPublicDevice[] }
  | { error: string } {
  const max = input.max ?? DM_V1_MAX_WRAPS;
  const recipients = uniqueDevices(input.recipients);
  if (recipients.length + 1 > max) {
    return { error: 'They have too many devices to message at once.' };
  }
  const room = max - recipients.length - 1;
  const others = uniqueDevices(input.ownCopies).filter(
    (device) => device.deviceId !== input.self.deviceId
  );
  return {
    recipients,
    copies: [input.self, ...others.slice(0, Math.max(0, room))],
  };
}

function uniqueDevices(devices: readonly DmPublicDevice[]): DmPublicDevice[] {
  const seen = new Set<string>();
  const out: DmPublicDevice[] = [];
  for (const device of devices) {
    if (seen.has(device.deviceId)) continue;
    seen.add(device.deviceId);
    out.push(device);
  }
  return out;
}

export function messagesInThread(
  messages: readonly DmMailboxMessage[],
  conversationId: string
): DmMailboxMessage[] {
  return messages
    .filter((message) => message.conversationId === conversationId)
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
    );
}
