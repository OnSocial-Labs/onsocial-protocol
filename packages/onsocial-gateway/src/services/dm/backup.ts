// Passkey blob and history_grant mailbox. Backup device fetches only.

import {
  DM_BACKUP_DEVICE_ID,
  DM_ML_DSA_65_SIGNATURE_TEXT_MAX,
  DM_QR_TTL_MS,
  DM_V1_HISTORY_GRANT_DOMAIN,
  DM_V1_MAX_CIPHERTEXT_BYTES,
  DM_V1_MAX_WRAPS,
  ED25519_PUBLIC_KEY_BYTES,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  ML_KEM_1024_CIPHERTEXT_BYTES,
  SECRETBOX_NONCE_BYTES,
  base64ToBytes,
  canonicalHistoryGrantBytes,
  decodeHex,
  dmConversationId,
  verifyDmEnvelopeSignature,
  verifyEd25519,
  type DmMessageAlg,
} from '@onsocial/sdk';
import {
  cachedMldsaPublicKey,
  hasCachedDmDeviceVerdict,
  readDmDeviceVerdict,
  type DmDeviceLookupBilling,
  type DmDeviceVerdict,
} from './device-chain.js';
import { DmMailboxError } from './errors.js';
import type { DmDeviceContext } from './service.js';
import {
  dmStore,
  type StoredBackupBlob,
  type StoredHistoryGrant,
} from './store.js';

const ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
const TOKEN_RE = /^[0-9a-f]{64}$/;
const DEVICE_RE = /^[0-9a-f]{64}$/;
const WRAPPED_KEY_BYTES = 48;
const GRANT_WITHOUT_TOKEN_MS = 24 * 60 * 60 * 1000;
/** Uncached chain reads one history-grant post may start. */
export const DM_HISTORY_GRANT_LOOKUP_CAP = 32;
const QR_SKEW_MS = 30_000;

export async function readBackupBlob(
  accountId: string
): Promise<StoredBackupBlob | null> {
  return dmStore().getBackupBlob(accountId);
}

export async function writeBackupBlob(
  device: DmDeviceContext,
  body: unknown
): Promise<StoredBackupBlob> {
  const record = objectBody(body);
  const credentialId =
    typeof record.credentialId === 'string' ? record.credentialId.trim() : '';
  const seq = record.seq;
  const nonce = requireText(record.nonce, 'nonce');
  const ciphertext = requireText(record.ciphertext, 'ciphertext');
  if (
    !base64ToBytes(nonce) ||
    base64ToBytes(nonce)?.length !== SECRETBOX_NONCE_BYTES
  ) {
    throw new DmMailboxError(400, 'MALFORMED', 'Backup nonce must be 24 bytes');
  }
  if (!base64ToBytes(ciphertext)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'Backup ciphertext must be base64'
    );
  }
  if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) {
    throw new DmMailboxError(400, 'MALFORMED', 'Backup sequence is invalid');
  }
  if (credentialId.length > 512) {
    throw new DmMailboxError(400, 'MALFORMED', 'Credential id is too long');
  }
  return dmStore().putBackupBlob({
    accountId: device.accountId,
    credentialId,
    seq,
    nonce,
    ciphertext,
    updatedAt: new Date().toISOString(),
  });
}

export async function removeBackupBlob(
  device: DmDeviceContext
): Promise<boolean> {
  return dmStore().deleteBackupBlob(device.accountId);
}

export async function postHistoryGrants(
  device: DmDeviceContext,
  body: unknown,
  nowMs = Date.now(),
  options?: { clientIp?: string }
): Promise<StoredHistoryGrant[]> {
  if (device.deviceId === DM_BACKUP_DEVICE_ID) {
    throw new DmMailboxError(
      403,
      'BACKUP_FETCH_ONLY',
      'Backup device is fetch-only'
    );
  }
  const record = objectBody(body);
  if (!Array.isArray(record.grants) || record.grants.length === 0) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'At least one history grant is required'
    );
  }
  if (record.grants.length > 100) {
    throw new DmMailboxError(400, 'MALFORMED', 'Too many history grants');
  }
  const grants = record.grants.map((item) => parseGrant(device, item, nowMs));
  const billing: DmDeviceLookupBilling = {
    accountId: device.accountId,
    clientIp: options?.clientIp,
  };
  const verdicts = await loadGrantSenderVerdicts(grants, billing);
  for (const grant of grants) {
    if (!grant.messageSignature || !grant.messageSenderAccountId) continue;
    const verdict = verdicts.get(
      senderKey(grant.messageSenderAccountId, grant.messageSenderDeviceId)
    );
    if (!verdict) continue;
    verifyGrantMessageSignature(grant, verdict);
  }
  return dmStore().insertHistoryGrants(grants);
}

export async function listHistoryGrants(
  device: DmDeviceContext,
  token: unknown,
  nowMs = Date.now()
): Promise<StoredHistoryGrant[]> {
  const filter = token === undefined ? undefined : requireToken(token);
  return dmStore().listHistoryGrants({
    accountId: device.accountId,
    targetDeviceId: device.deviceId,
    token: filter,
    nowMs,
  });
}

export async function ackHistoryGrants(
  device: DmDeviceContext,
  body: unknown
): Promise<string[]> {
  const record = objectBody(body);
  if (!Array.isArray(record.ids) || record.ids.length === 0) {
    throw new DmMailboxError(400, 'MALFORMED', 'Grant ids are required');
  }
  const ids = record.ids.map((id) => {
    if (typeof id !== 'string' || !ID_RE.test(id)) {
      throw new DmMailboxError(400, 'MALFORMED', 'Grant id is invalid');
    }
    return id;
  });
  return dmStore().ackHistoryGrants({
    accountId: device.accountId,
    targetDeviceId: device.deviceId,
    ids,
    ackedAt: new Date().toISOString(),
  });
}

function parseGrant(
  device: DmDeviceContext,
  value: unknown,
  nowMs: number
): StoredHistoryGrant {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new DmMailboxError(400, 'MALFORMED', 'History grant is malformed');
  }
  const grant = value as Record<string, unknown>;
  if (grant.v !== 1) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant version is invalid'
    );
  }
  if (grant.signatureDomain !== DM_V1_HISTORY_GRANT_DOMAIN) {
    throw new DmMailboxError(
      400,
      'DOMAIN_MISMATCH',
      'signatureDomain must be onsocial-dm-v1:history-grant'
    );
  }
  if (typeof grant.id !== 'string' || !ID_RE.test(grant.id)) {
    throw new DmMailboxError(400, 'MALFORMED', 'History grant id is invalid');
  }
  if (
    grant.accountId !== device.accountId ||
    grant.senderDeviceId !== device.deviceId
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant sender does not match'
    );
  }
  const target =
    typeof grant.targetDeviceId === 'string'
      ? grant.targetDeviceId.trim().toLowerCase()
      : '';
  if (target !== DM_BACKUP_DEVICE_ID && !DEVICE_RE.test(target)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant target is invalid'
    );
  }
  if (typeof grant.messageId !== 'string' || !ID_RE.test(grant.messageId)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message id is invalid'
    );
  }
  const token =
    grant.token === null || grant.token === undefined
      ? null
      : requireToken(grant.token);
  if (
    typeof grant.exp !== 'number' ||
    !Number.isSafeInteger(grant.exp) ||
    grant.exp <= nowMs
  ) {
    throw new DmMailboxError(400, 'GRANT_EXPIRED', 'History grant is expired');
  }
  const ttl = token ? DM_QR_TTL_MS + QR_SKEW_MS : GRANT_WITHOUT_TOKEN_MS;
  if (grant.exp - nowMs > ttl) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant expires too far ahead'
    );
  }
  const kemCiphertext = requireText(grant.kemCiphertext, 'kemCiphertext');
  const wrappedKey = requireText(grant.wrappedKey, 'wrappedKey');
  const wrapNonce = requireText(grant.wrapNonce, 'wrapNonce');
  const signature = requireText(grant.signature, 'signature');
  if (base64ToBytes(kemCiphertext)?.length !== ML_KEM_1024_CIPHERTEXT_BYTES) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant KEM ciphertext is invalid'
    );
  }
  if (base64ToBytes(wrapNonce)?.length !== SECRETBOX_NONCE_BYTES) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant nonce is invalid'
    );
  }
  if (base64ToBytes(wrappedKey)?.length !== WRAPPED_KEY_BYTES) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant wrapped key is invalid'
    );
  }
  const signatureBytes = base64ToBytes(signature);
  if (!signatureBytes || signatureBytes.length !== ED25519_SIGNATURE_BYTES) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'History grant signature is invalid'
    );
  }
  const ciphertext = optionalBase64(grant.ciphertext, 'ciphertext');
  const messageNonce = optionalBase64(grant.messageNonce, 'messageNonce');
  if (
    ciphertext &&
    (base64ToBytes(ciphertext)?.length ?? 0) > DM_V1_MAX_CIPHERTEXT_BYTES
  ) {
    throw new DmMailboxError(
      413,
      'CIPHERTEXT_TOO_LARGE',
      'Ciphertext is too large'
    );
  }
  if (
    messageNonce &&
    base64ToBytes(messageNonce)?.length !== SECRETBOX_NONCE_BYTES
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message nonce must be 24 bytes'
    );
  }
  const recipientAccountId = optionalAccount(grant.recipientAccountId);
  const conversationId = optionalLine(grant.conversationId);
  const messageCreatedAt = optionalLine(grant.messageCreatedAt);
  const messageSenderAccountId = optionalAccount(
    grant.messageSenderAccountId,
    'message sender'
  );
  const messageSenderDeviceId = optionalDevice(grant.messageSenderDeviceId);
  const messageSignature = optionalMessageSignature(grant.messageSignature);
  const messageWrapHashes = optionalWrapHashes(grant.messageWrapHashes);
  const totalGrants = optionalTotal(grant.totalGrants);
  const message = canonicalHistoryGrantBytes({
    accountId: device.accountId,
    senderDeviceId: device.deviceId,
    targetDeviceId: target,
    messageId: grant.messageId,
    token,
    exp: grant.exp,
    kemCiphertext,
    wrappedKey,
    wrapNonce,
    ciphertext,
    messageNonce,
    recipientAccountId,
    conversationId,
    messageCreatedAt,
    messageSenderAccountId,
    messageSenderDeviceId,
    messageSignature,
    messageWrapHashes,
    totalGrants,
  });
  if (!verifyEd25519(signatureBytes, message, device.publicKey)) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'History grant signature does not verify'
    );
  }
  if (messageSignature) {
    if (
      !ciphertext ||
      !messageNonce ||
      !recipientAccountId ||
      !messageSenderAccountId ||
      !messageSenderDeviceId
    ) {
      throw new DmMailboxError(
        400,
        'MALFORMED',
        'History grant message signature is invalid'
      );
    }
  }
  assertMessageSender({
    posterAccountId: device.accountId,
    messageSenderAccountId,
    recipientAccountId,
    conversationId,
  });
  return {
    id: grant.id,
    accountId: device.accountId,
    senderDeviceId: device.deviceId,
    targetDeviceId: target,
    token,
    expiresAt: new Date(grant.exp).toISOString(),
    messageId: grant.messageId,
    kemCiphertext,
    wrappedKey,
    wrapNonce,
    signature,
    signatureDomain: DM_V1_HISTORY_GRANT_DOMAIN,
    createdAt: new Date(nowMs).toISOString(),
    ackedAt: null,
    ciphertext,
    messageNonce,
    recipientAccountId,
    conversationId,
    messageCreatedAt,
    messageSenderAccountId,
    messageSenderDeviceId,
    messageSignature,
    messageWrapHashes,
    totalGrants,
  };
}

function optionalLine(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || value.length > 200) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant field is invalid'
    );
  }
  return value;
}

function optionalAccount(value: unknown, label = 'recipient'): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !/^[a-z0-9._-]{2,64}$/.test(value)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      `History grant ${label} is invalid`
    );
  }
  return value;
}

function optionalDevice(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (typeof value !== 'string' || !DEVICE_RE.test(value)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message sender device is invalid'
    );
  }
  return value;
}

function optionalMessageSignature(value: unknown): string | null {
  if (value == null || value === '') return null;
  if (
    typeof value !== 'string' ||
    value.length > DM_ML_DSA_65_SIGNATURE_TEXT_MAX
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message signature is invalid'
    );
  }
  const text = requireText(value, 'messageSignature');
  const length = base64ToBytes(text)?.length;
  if (
    length !== ED25519_SIGNATURE_BYTES &&
    length !== ML_DSA_65_SIGNATURE_BYTES
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message signature is invalid'
    );
  }
  return text;
}

function senderKey(accountId: string, deviceId: string | null): string {
  return `${accountId}\n${deviceId ?? ''}`;
}

/**
 * The original sender is the poster, or the other account on that message.
 * A third account is not a conversation peer and cannot be looked up here.
 */
function assertMessageSender(input: {
  posterAccountId: string;
  messageSenderAccountId: string | null;
  recipientAccountId: string | null;
  conversationId: string | null;
}): void {
  const sender = input.messageSenderAccountId;
  if (!sender) return;
  const poster = input.posterAccountId;
  const recipient = input.recipientAccountId;
  if (sender === poster) {
    if (
      input.conversationId &&
      recipient &&
      recipient !== poster &&
      input.conversationId !== dmConversationId(poster, recipient)
    ) {
      throw new DmMailboxError(
        400,
        'MALFORMED',
        'History grant message sender is invalid'
      );
    }
    return;
  }
  if (recipient !== poster) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message sender is invalid'
    );
  }
  if (
    input.conversationId &&
    input.conversationId !== dmConversationId(poster, sender)
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant message sender is invalid'
    );
  }
}

async function loadGrantSenderVerdicts(
  grants: readonly StoredHistoryGrant[],
  billing: DmDeviceLookupBilling
): Promise<Map<string, DmDeviceVerdict>> {
  const pending = new Map<string, { accountId: string; deviceId: string }>();
  for (const grant of grants) {
    if (
      !grant.messageSignature ||
      !grant.messageSenderAccountId ||
      !grant.messageSenderDeviceId
    ) {
      continue;
    }
    pending.set(
      senderKey(grant.messageSenderAccountId, grant.messageSenderDeviceId),
      {
        accountId: grant.messageSenderAccountId,
        deviceId: grant.messageSenderDeviceId,
      }
    );
  }
  let uncached = 0;
  for (const pair of pending.values()) {
    if (!hasCachedDmDeviceVerdict(pair.accountId, pair.deviceId)) uncached += 1;
  }
  if (uncached > DM_HISTORY_GRANT_LOOKUP_CAP) {
    throw new DmMailboxError(
      429,
      'DEVICE_LOOKUP_LIMIT',
      'Too many device registration lookups'
    );
  }
  const verdicts = new Map<string, DmDeviceVerdict>();
  for (const [key, pair] of pending) {
    verdicts.set(
      key,
      await readDmDeviceVerdict(
        pair.accountId,
        pair.deviceId,
        billing.clientIp,
        billing
      )
    );
  }
  return verdicts;
}

/**
 * Check the original sender signature when that device is still on chain.
 * The algorithm comes from the cached device record. A missing PQ sender is
 * not checked with the Ed25519 device id; the client flags it unverified.
 */
function verifyGrantMessageSignature(
  grant: StoredHistoryGrant,
  verdict: DmDeviceVerdict
): void {
  if (
    !grant.messageSignature ||
    !grant.messageNonce ||
    !grant.ciphertext ||
    !grant.recipientAccountId ||
    !grant.messageSenderAccountId ||
    !grant.messageSenderDeviceId
  ) {
    return;
  }
  // A revoked or missing sender is not authenticated with the Ed25519 device id.
  // The restoring client flags that message unverified.
  if (!verdict.ok) return;
  const mldsaPublicKey = cachedMldsaPublicKey(verdict);
  const alg: DmMessageAlg = mldsaPublicKey ? 'ml-dsa-65' : 'ed25519';
  const ed25519PublicKey = verdict.ed25519
    ? base64ToBytes(verdict.ed25519)
    : decodeHex(grant.messageSenderDeviceId);
  if (
    !ed25519PublicKey ||
    ed25519PublicKey.length !== ED25519_PUBLIC_KEY_BYTES
  ) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'History grant message signature does not verify'
    );
  }
  const signature = base64ToBytes(grant.messageSignature);
  if (
    !signature ||
    !verifyDmEnvelopeSignature({
      id: grant.messageId,
      senderAccountId: grant.messageSenderAccountId,
      senderDeviceId: grant.messageSenderDeviceId,
      recipientAccountId: grant.recipientAccountId,
      nonce: grant.messageNonce,
      ciphertext: grant.ciphertext,
      wrapCommitments: grant.messageWrapHashes ?? [],
      signature,
      alg,
      ed25519PublicKey,
      mldsaPublicKey,
    })
  ) {
    throw new DmMailboxError(
      400,
      'BAD_SIGNATURE',
      'History grant message signature does not verify'
    );
  }
}

function optionalWrapHashes(value: unknown): string[] | null {
  if (value == null) return null;
  if (!Array.isArray(value) || value.length > DM_V1_MAX_WRAPS) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant wrap hashes are invalid'
    );
  }
  const hashes: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !DEVICE_RE.test(item)) {
      throw new DmMailboxError(
        400,
        'MALFORMED',
        'History grant wrap hashes are invalid'
      );
    }
    hashes.push(item);
  }
  return hashes;
}

function optionalTotal(value: unknown): number | null {
  if (value == null || value === '') return null;
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 100_000
  ) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant total is invalid'
    );
  }
  return value;
}

function optionalBase64(value: unknown, label: string): string | null {
  if (value == null || value === '') return null;
  return requireText(value, label);
}

function requireToken(value: unknown): string {
  if (typeof value !== 'string' || !TOKEN_RE.test(value)) {
    throw new DmMailboxError(
      400,
      'MALFORMED',
      'History grant token is invalid'
    );
  }
  return value;
}

function requireText(value: unknown, label: string): string {
  if (typeof value !== 'string' || !base64ToBytes(value)) {
    throw new DmMailboxError(400, 'MALFORMED', `${label} must be base64`);
  }
  return value;
}

function objectBody(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new DmMailboxError(400, 'MALFORMED', 'JSON body is required');
  }
  return body as Record<string, unknown>;
}
