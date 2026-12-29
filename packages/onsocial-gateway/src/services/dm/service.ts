import {
  DM_BACKUP_DEVICE_ID,
  DM_DEVICE_AUTH_SKEW_MS,
  DM_V1_ACK_DOMAIN,
  DM_V1_MAX_CIPHERTEXT_BYTES,
  DM_V1_MAX_WRAPS,
  DM_V1_MESSAGE_DOMAIN,
  DM_V1_PAGE_DEFAULT,
  DM_V1_PAGE_MAX,
  DM_ML_DSA_65_SIGNATURE_TEXT_MAX,
  ED25519_PUBLIC_KEY_BYTES,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  ML_KEM_1024_CIPHERTEXT_BYTES,
  SECRETBOX_NONCE_BYTES,
  base64ToBytes,
  canonicalAckBytes,
  canonicalDeviceAuthBytes,
  commitWraps,
  decodeHex,
  dmBodySha256,
  dmConversationId,
  verifyDmEnvelopeSignature,
  verifyEd25519,
} from '@onsocial/sdk';
import { scheduleDmNotification } from '../notifications/dm-alert.js';
import { DmMailboxError } from './errors.js';
import {
  dmStore,
  type MailboxEntry,
  type StoredAck,
  type StoredMessage,
  type StoredWrap,
} from './store.js';

const MESSAGE_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const ACCOUNT_ID_RE = /^[a-z0-9._-]{2,64}$/;
const WRAPPED_KEY_BYTES = 48;

export interface DmDeviceContext {
  accountId: string;
  deviceId: string;
  /** Ed25519 key. HTTP authentication and acks always use this. */
  publicKey: Uint8Array;
  /**
   * Companion ML-DSA-65 key from the verified device record.
   * Null selects the legacy Ed25519 message signature.
   */
  mldsaPublicKey: Uint8Array | null;
}

export interface DmWireMessage {
  id: string;
  conversationId: string;
  senderAccountId: string;
  recipientAccountId: string;
  senderDeviceId: string;
  createdAt: string;
  ciphertext: string;
  nonce: string;
  signature: string;
  signatureDomain: string;
  wrapHashes: string[];
  wrap: {
    recipientAccountId: string;
    recipientDeviceId: string;
    kemCiphertext: string;
    wrappedKey: string;
    wrapNonce: string;
  };
  acks: Array<{
    accountId: string;
    deviceId: string;
    ackedAt: string;
    signature: string;
    signatureDomain: string;
  }>;
}

function normalizeAccountId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const id = value.trim().toLowerCase();
  if (!ACCOUNT_ID_RE.test(id)) return null;
  return id;
}

function requireBase64(value: unknown, label: string): string {
  if (typeof value !== 'string' || !base64ToBytes(value)) {
    throw new DmMailboxError(400, 'MALFORMED', `${label} must be base64`);
  }
  return value;
}

function decodedLength(value: string): number {
  return base64ToBytes(value)?.length ?? 0;
}

export function authenticateDmDevice(input: {
  accountId: string;
  deviceId: string | undefined;
  signature: string | undefined;
  timestamp: string | undefined;
  method: string;
  path: string;
  body: unknown | undefined;
  nowMs?: number;
  /** On-chain ed25519 key for `device_id: "backup"`. Fetch-only. */
  backupPublicKey?: Uint8Array;
}): DmDeviceContext {
  const accountId = normalizeAccountId(input.accountId);
  if (!accountId) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_REQUIRED',
      'Authentication required'
    );
  }
  if (!input.deviceId || !input.signature || !input.timestamp) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_REQUIRED',
      'Device authentication is required'
    );
  }
  const deviceId = input.deviceId.trim().toLowerCase();
  const method = input.method.toUpperCase();
  const backup = deviceId === DM_BACKUP_DEVICE_ID;
  let publicKey: Uint8Array | null;
  if (backup) {
    if (method !== 'GET' && method !== 'HEAD') {
      throw new DmMailboxError(
        403,
        'BACKUP_FETCH_ONLY',
        'Backup device is fetch-only'
      );
    }
    publicKey = input.backupPublicKey ?? null;
    if (!publicKey || publicKey.length !== ED25519_PUBLIC_KEY_BYTES) {
      throw new DmMailboxError(
        401,
        'DEVICE_AUTH_INVALID',
        'Backup key is not registered'
      );
    }
  } else {
    publicKey = decodeHex(deviceId);
    if (!publicKey || publicKey.length !== ED25519_PUBLIC_KEY_BYTES) {
      throw new DmMailboxError(
        401,
        'DEVICE_AUTH_INVALID',
        'Device id is not a key'
      );
    }
  }
  const signature = base64ToBytes(input.signature.trim());
  if (!signature || signature.length !== ED25519_SIGNATURE_BYTES) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_INVALID',
      'Device signature is invalid'
    );
  }
  if (!/^\d+$/.test(input.timestamp)) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_INVALID',
      'Device timestamp is invalid'
    );
  }
  const timestampMs = Number(input.timestamp);
  const now = input.nowMs ?? Date.now();
  if (
    !Number.isSafeInteger(timestampMs) ||
    Math.abs(now - timestampMs) > DM_DEVICE_AUTH_SKEW_MS
  ) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_INVALID',
      'Device authentication expired'
    );
  }
  const bodySha256 =
    method === 'GET' || method === 'HEAD' || method === 'DELETE'
      ? dmBodySha256(undefined)
      : dmBodySha256(input.body);
  const message = canonicalDeviceAuthBytes({
    accountId,
    deviceId,
    method,
    path: input.path,
    timestampMs,
    bodySha256,
  });
  if (!verifyEd25519(signature, message, publicKey)) {
    throw new DmMailboxError(
      401,
      'DEVICE_AUTH_INVALID',
      'Device signature does not verify'
    );
  }
  return { accountId, deviceId, publicKey, mldsaPublicKey: null };
}

function rejectPlaintext(body: Record<string, unknown>): void {
  if ('plaintext' in body || 'text' in body || 'plain' in body) {
    throw new DmMailboxError(
      400,
      'PLAINTEXT_REJECTED',
      'The mailbox stores ciphertext only'
    );
  }
}

function parseWraps(
  value: unknown,
  senderAccountId: string,
  recipientAccountId: string
): StoredWrap[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new DmMailboxError(
      400,
      'INVALID_WRAP',
      'At least one wrap is required'
    );
  }
  if (value.length > DM_V1_MAX_WRAPS) {
    throw new DmMailboxError(400, 'INVALID_WRAP', 'Too many wraps');
  }
  const seen = new Set<string>();
  let recipientWraps = 0;
  const wraps: StoredWrap[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new DmMailboxError(400, 'INVALID_WRAP', 'Wrap is malformed');
    }
    const wrap = item as Record<string, unknown>;
    const recipient = normalizeAccountId(wrap.recipientAccountId);
    const deviceId =
      typeof wrap.recipientDeviceId === 'string'
        ? wrap.recipientDeviceId.trim().toLowerCase()
        : '';
    const backupDevice = deviceId === DM_BACKUP_DEVICE_ID;
    if (
      !recipient ||
      (!backupDevice &&
        (!decodeHex(deviceId) || decodeHex(deviceId)?.length !== 32))
    ) {
      throw new DmMailboxError(400, 'INVALID_WRAP', 'Wrap device is invalid');
    }
    if (recipient !== senderAccountId && recipient !== recipientAccountId) {
      throw new DmMailboxError(
        400,
        'INVALID_WRAP',
        'Wraps must belong to the sender or recipient'
      );
    }
    const kemCiphertext = requireBase64(wrap.kemCiphertext, 'kemCiphertext');
    const wrappedKey = requireBase64(wrap.wrappedKey, 'wrappedKey');
    const wrapNonce = requireBase64(wrap.wrapNonce, 'wrapNonce');
    if (decodedLength(kemCiphertext) !== ML_KEM_1024_CIPHERTEXT_BYTES) {
      throw new DmMailboxError(
        400,
        'INVALID_WRAP',
        'ML-KEM-1024 ciphertext must be 1568 bytes'
      );
    }
    if (decodedLength(wrapNonce) !== SECRETBOX_NONCE_BYTES) {
      throw new DmMailboxError(
        400,
        'INVALID_WRAP',
        'Wrap nonce must be 24 bytes'
      );
    }
    if (decodedLength(wrappedKey) !== WRAPPED_KEY_BYTES) {
      throw new DmMailboxError(
        400,
        'INVALID_WRAP',
        'Wrapped key is the wrong length'
      );
    }
    const key = `${recipient}:${deviceId}`;
    if (seen.has(key)) {
      throw new DmMailboxError(400, 'INVALID_WRAP', 'Duplicate wrap');
    }
    seen.add(key);
    if (recipient === recipientAccountId) recipientWraps += 1;
    wraps.push({
      messageId: '',
      recipientAccountId: recipient,
      recipientDeviceId: deviceId,
      kemCiphertext,
      wrappedKey,
      wrapNonce,
    });
  }
  if (recipientWraps === 0) {
    throw new DmMailboxError(
      400,
      'INVALID_WRAP',
      'A wrap for the recipient is required'
    );
  }
  return wraps;
}

function toWire(entry: MailboxEntry, acks: StoredAck[]): DmWireMessage {
  return {
    id: entry.id,
    conversationId: entry.conversationId,
    senderAccountId: entry.senderAccountId,
    recipientAccountId: entry.recipientAccountId,
    senderDeviceId: entry.senderDeviceId,
    createdAt: entry.createdAt,
    ciphertext: entry.ciphertext,
    nonce: entry.nonce,
    signature: entry.signature,
    signatureDomain: entry.signatureDomain,
    wrapHashes: entry.wrapHashes,
    wrap: {
      recipientAccountId: entry.wrap.recipientAccountId,
      recipientDeviceId: entry.wrap.recipientDeviceId,
      kemCiphertext: entry.wrap.kemCiphertext,
      wrappedKey: entry.wrap.wrappedKey,
      wrapNonce: entry.wrap.wrapNonce,
    },
    acks: acks
      .filter((ack) => ack.messageId === entry.id)
      .map((ack) => ({
        accountId: ack.accountId,
        deviceId: ack.deviceId,
        ackedAt: ack.ackedAt,
        signature: ack.signature,
        signatureDomain: ack.signatureDomain,
      })),
  };
}

export async function sendDmMessage(
  device: DmDeviceContext,
  body: unknown
): Promise<{
  created: boolean;
  message: { id: string; createdAt: string; conversationId: string };
}> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DmMailboxError(400, 'MALFORMED', 'JSON body is required');
  }
  const record = body as Record<string, unknown>;
  rejectPlaintext(record);
  if (typeof record.id !== 'string' || !MESSAGE_ID_RE.test(record.id)) {
    throw new DmMailboxError(400, 'MALFORMED', 'Message id is invalid');
  }
  const recipientAccountId = normalizeAccountId(record.recipientAccountId);
  if (!recipientAccountId) {
    throw new DmMailboxError(400, 'MALFORMED', 'recipientAccountId is invalid');
  }
  if (recipientAccountId === device.accountId) {
    throw new DmMailboxError(
      400,
      'SELF_MESSAGE',
      'Choose a different recipient'
    );
  }
  if (record.signatureDomain !== DM_V1_MESSAGE_DOMAIN) {
    throw new DmMailboxError(
      400,
      'DOMAIN_MISMATCH',
      'signatureDomain must be onsocial-dm-v1:message'
    );
  }
  const ciphertext = requireBase64(record.ciphertext, 'ciphertext');
  const nonce = requireBase64(record.nonce, 'nonce');
  if (
    typeof record.signature !== 'string' ||
    record.signature.length > DM_ML_DSA_65_SIGNATURE_TEXT_MAX
  ) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'Message signature is invalid'
    );
  }
  const signature = requireBase64(record.signature, 'signature');
  if (decodedLength(ciphertext) > DM_V1_MAX_CIPHERTEXT_BYTES) {
    throw new DmMailboxError(
      413,
      'CIPHERTEXT_TOO_LARGE',
      'Ciphertext is too large'
    );
  }
  if (decodedLength(nonce) !== SECRETBOX_NONCE_BYTES) {
    throw new DmMailboxError(400, 'MALFORMED', 'Nonce must be 24 bytes');
  }
  const wraps = parseWraps(
    record.wraps,
    device.accountId,
    recipientAccountId
  ).map((wrap) => ({ ...wrap, messageId: record.id as string }));
  const wrapHashes = commitWraps(wraps);
  const signatureBytes = base64ToBytes(signature);
  const pq = device.mldsaPublicKey != null;
  const expected = pq ? ML_DSA_65_SIGNATURE_BYTES : ED25519_SIGNATURE_BYTES;
  if (!signatureBytes || signatureBytes.length !== expected) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'Message signature is invalid'
    );
  }
  if (
    !verifyDmEnvelopeSignature({
      id: record.id as string,
      senderAccountId: device.accountId,
      senderDeviceId: device.deviceId,
      recipientAccountId,
      nonce,
      ciphertext,
      wrapCommitments: wrapHashes,
      signature: signatureBytes,
      alg: pq ? 'ml-dsa-65' : 'ed25519',
      ed25519PublicKey: device.publicKey,
      mldsaPublicKey: device.mldsaPublicKey,
    })
  ) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'Message signature does not verify'
    );
  }
  const createdAt = new Date().toISOString();
  const stored: StoredMessage = {
    id: record.id,
    conversationId: dmConversationId(device.accountId, recipientAccountId),
    senderAccountId: device.accountId,
    recipientAccountId,
    senderDeviceId: device.deviceId,
    createdAt,
    ciphertext,
    nonce,
    signature,
    signatureDomain: DM_V1_MESSAGE_DOMAIN,
    wrapHashes,
  };
  const saved = await dmStore().insertMessage(stored, wraps);
  // Mailbox commit is the send result. Alert lookups and insert run after
  // the response so a slow or failing alert cannot hold or fail the send.
  scheduleDmNotification({
    messageId: saved.message.id,
    senderAccountId: saved.message.senderAccountId,
    recipientAccountId: saved.message.recipientAccountId,
    conversationId: saved.message.conversationId,
    createdAt: saved.message.createdAt,
  });
  return {
    created: saved.outcome === 'created',
    message: {
      id: saved.message.id,
      createdAt: saved.message.createdAt,
      conversationId: saved.message.conversationId,
    },
  };
}

function pageLimit(value: unknown): number {
  if (value === undefined) return DM_V1_PAGE_DEFAULT;
  const limit = Number(value);
  if (!Number.isInteger(limit) || limit < 1 || limit > DM_V1_PAGE_MAX) {
    throw new DmMailboxError(400, 'MALFORMED', 'limit must be 1..100');
  }
  return limit;
}

function decodeCursor(
  value: unknown
): { createdAt: string; id: string } | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value) {
    throw new DmMailboxError(400, 'MALFORMED', 'cursor is invalid');
  }
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad =
    padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const raw = base64ToBytes(padded + pad);
  if (!raw) throw new DmMailboxError(400, 'MALFORMED', 'cursor is invalid');
  const text = new TextDecoder().decode(raw);
  const split = text.indexOf('|');
  if (split <= 0)
    throw new DmMailboxError(400, 'MALFORMED', 'cursor is invalid');
  const createdAt = text.slice(0, split);
  const id = text.slice(split + 1);
  if (!MESSAGE_ID_RE.test(id) || Number.isNaN(Date.parse(createdAt))) {
    throw new DmMailboxError(400, 'MALFORMED', 'cursor is invalid');
  }
  return { createdAt, id };
}

export function encodeDmCursor(createdAt: string, id: string): string {
  const bytes = new TextEncoder().encode(`${createdAt}|${id}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

export async function purgeAckedDmMailbox(
  nowMs = Date.now(),
  accountId?: string
): Promise<number> {
  if (!accountId) return 0;
  return dmStore().purgeAckedEnvelopes(nowMs, accountId);
}

/** How long a mailbox wait holds before the client asks again. */
export const DM_MAILBOX_WAIT_MS = 20_000;
const DM_MAILBOX_WAIT_TICK_MS = 400;

function readWaitAfter(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !MESSAGE_ID_RE.test(value)) {
    throw new DmMailboxError(400, 'MALFORMED', 'after is invalid');
  }
  return value;
}

/**
 * Hold until this device's newest mailbox id differs from `after`, or the
 * wait ends. The list read stays the source of the messages themselves.
 */
export async function waitForDmMailbox(
  device: DmDeviceContext,
  query: { after?: unknown },
  opts?: {
    timeoutMs?: number;
    tickMs?: number;
    signal?: AbortSignal;
  }
): Promise<{ changed: boolean; latestId: string | null }> {
  const after = readWaitAfter(query.after);
  const timeoutMs = opts?.timeoutMs ?? DM_MAILBOX_WAIT_MS;
  const tickMs = opts?.tickMs ?? DM_MAILBOX_WAIT_TICK_MS;
  const deadline = Date.now() + timeoutMs;
  const startedDeleteAt = await dmStore().latestDeleteAt(device.accountId);
  while (!opts?.signal?.aborted) {
    const newest = (
      await dmStore().listForDevice(device.accountId, device.deviceId, {
        limit: 1,
      })
    )[0];
    const latestId = newest?.id ?? null;
    const deletedAt = await dmStore().latestDeleteAt(device.accountId);
    if (
      (latestId && latestId !== (after ?? null)) ||
      (deletedAt != null && deletedAt !== startedDeleteAt)
    ) {
      return { changed: true, latestId };
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) return { changed: false, latestId };
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, Math.min(tickMs, remaining));
      opts?.signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }
  return { changed: false, latestId: after ?? null };
}

export async function listDmMessages(
  device: DmDeviceContext,
  query: { limit?: unknown; cursor?: unknown }
): Promise<{
  messages: DmWireMessage[];
  nextCursor: string | null;
  deletedIds: string[];
}> {
  await purgeAckedDmMailbox(Date.now(), device.accountId);
  const limit = pageLimit(query.limit);
  const before = decodeCursor(query.cursor);
  const entries = await dmStore().listForDevice(
    device.accountId,
    device.deviceId,
    {
      limit,
      before,
    }
  );
  const acks = await dmStore().listAcks(entries.map((entry) => entry.id));
  const last =
    entries.length === limit ? entries[entries.length - 1] : undefined;
  const deletedIds = await dmStore().listDeletedIds(device.accountId, 500);
  return {
    messages: entries.map((entry) => toWire(entry, acks)),
    nextCursor: last ? encodeDmCursor(last.createdAt, last.id) : null,
    deletedIds,
  };
}

export async function deleteDmMessage(
  device: DmDeviceContext,
  messageId: string
): Promise<{ deleted: boolean }> {
  if (!MESSAGE_ID_RE.test(messageId)) {
    throw new DmMailboxError(400, 'MALFORMED', 'Message id is invalid');
  }
  const entry = await dmStore().getForDevice(
    device.accountId,
    device.deviceId,
    messageId
  );
  if (!entry) {
    throw new DmMailboxError(404, 'NOT_FOUND', 'Message not found');
  }
  if (entry.senderAccountId !== device.accountId) {
    throw new DmMailboxError(403, 'FORBIDDEN', 'Only the sender can delete');
  }
  const deleted = await dmStore().deleteMessage({
    messageId,
    accountId: device.accountId,
    deletedAt: new Date().toISOString(),
  });
  return { deleted };
}

export async function getDmMessage(
  device: DmDeviceContext,
  messageId: string
): Promise<DmWireMessage> {
  if (!MESSAGE_ID_RE.test(messageId)) {
    throw new DmMailboxError(400, 'MALFORMED', 'Message id is invalid');
  }
  const entry = await dmStore().getForDevice(
    device.accountId,
    device.deviceId,
    messageId
  );
  if (!entry) {
    throw new DmMailboxError(404, 'NOT_FOUND', 'Message not found');
  }
  const acks = await dmStore().listAcks([entry.id]);
  return toWire(entry, acks);
}

export async function ackDmMessage(
  device: DmDeviceContext,
  body: unknown
): Promise<{ created: boolean; ack: StoredAck }> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DmMailboxError(400, 'MALFORMED', 'JSON body is required');
  }
  const record = body as Record<string, unknown>;
  if (
    typeof record.messageId !== 'string' ||
    !MESSAGE_ID_RE.test(record.messageId)
  ) {
    throw new DmMailboxError(400, 'MALFORMED', 'Message id is invalid');
  }
  if (record.signatureDomain !== DM_V1_ACK_DOMAIN) {
    throw new DmMailboxError(
      400,
      'DOMAIN_MISMATCH',
      'signatureDomain must be onsocial-dm-v1:ack'
    );
  }
  const signature = requireBase64(record.signature, 'signature');
  const signatureBytes = base64ToBytes(signature);
  if (!signatureBytes || signatureBytes.length !== ED25519_SIGNATURE_BYTES) {
    throw new DmMailboxError(400, 'BAD_SIGNATURE', 'Ack signature is invalid');
  }
  const entry = await dmStore().getForDevice(
    device.accountId,
    device.deviceId,
    record.messageId
  );
  if (!entry) {
    throw new DmMailboxError(404, 'NOT_FOUND', 'Message not found');
  }
  const message = canonicalAckBytes({
    messageId: record.messageId,
    accountId: device.accountId,
    deviceId: device.deviceId,
  });
  if (!verifyEd25519(signatureBytes, message, device.publicKey)) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'Ack signature does not verify'
    );
  }
  const ack: StoredAck = {
    messageId: record.messageId,
    accountId: device.accountId,
    deviceId: device.deviceId,
    ackedAt: new Date().toISOString(),
    signature,
    signatureDomain: DM_V1_ACK_DOMAIN,
  };
  const outcome = await dmStore().insertAck(ack);
  return { created: outcome === 'created', ack };
}
