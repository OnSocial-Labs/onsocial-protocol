// DM v1 history backup: 12-word recovery, Passkey-PRF wrap, and QR transfer.
// The backup device id is the literal "backup". Its Ed25519 key is sig_B.

import { ed25519 } from '@noble/curves/ed25519';
import { argon2idAsync } from '@noble/hashes/argon2';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { BIP39_ENGLISH } from './bip39-english.js';
import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  concatBytes,
  utf8ToBytes as textBytes,
} from './bytes.js';
import {
  decapsulateWrap,
  deriveWrapKey,
  encapsulateWrap,
  randomSecretboxNonce,
  secretboxOpen,
  secretboxSeal,
  signEd25519,
  verifyEd25519,
  type DmDeviceKeys,
} from './crypto.js';
import { verifyDmEnvelopeSignature, type DmMessageAlg } from './seal.js';
import {
  DM_BACKUP_DEVICE_ID,
  DM_QR_TTL_MS,
  DM_V1_BACKUP_ED25519_INFO,
  DM_V1_BACKUP_MLKEM_INFO,
  DM_V1_BACKUP_SALT_DOMAIN,
  DM_V1_BACKUP_SEED_INFO,
  DM_V1_DEVICE_FP_DOMAIN,
  DM_V1_HISTORY_GRANT_DOMAIN,
  DM_V1_PASSKEY_WRAP_INFO,
  DM_V1_PRF_SALT,
  ED25519_PUBLIC_KEY_BYTES,
  SECRETBOX_KEY_BYTES,
  bytesToHex,
  randomMessageId,
} from './domain.js';
import {
  DM_BACKUP_KDF,
  type DmDeviceRecord,
  type DmKdfParams,
} from './record.js';
import type { DmPublicDevice, DmWrapWire } from './seal.js';

const WORD_INDEX = new Map(BIP39_ENGLISH.map((word, index) => [word, index]));
const PHRASE_WORDS = 12;
const ENTROPY_BYTES = 16;
const MLKEM_SEED_BYTES = 64;

export class DmBackupError extends Error {
  readonly code: 'WRONG_WORDS' | 'EXPIRED' | 'MISMATCH' | 'MALFORMED';

  constructor(
    code: 'WRONG_WORDS' | 'EXPIRED' | 'MISMATCH' | 'MALFORMED',
    message: string
  ) {
    super(message);
    this.name = 'DmBackupError';
    this.code = code;
  }
}

export interface DmQrLink {
  v: 1;
  account: string;
  device_id: string;
  fp: string;
  t: string;
  exp: number;
}

export interface DmPasskeyBlob {
  nonce: string;
  ciphertext: string;
}

export interface DmHistoryGrant {
  v: 1;
  id: string;
  accountId: string;
  senderDeviceId: string;
  targetDeviceId: string;
  messageId: string;
  token: string | null;
  exp: number;
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
  signature: string;
  signatureDomain: typeof DM_V1_HISTORY_GRANT_DOMAIN;
  /** Ciphertext of the original message. Signed with the grant. */
  ciphertext?: string | null;
  messageNonce?: string | null;
  recipientAccountId?: string | null;
  conversationId?: string | null;
  messageCreatedAt?: string | null;
  /** Original envelope author. Not the device that posted the grant. */
  messageSenderAccountId?: string | null;
  messageSenderDeviceId?: string | null;
  messageSignature?: string | null;
  messageWrapHashes?: string[] | null;
  /** How many grants the sender will post for this transfer. */
  totalGrants?: number | null;
}

export interface HistoryGrantInput {
  accountId: string;
  senderDeviceId: string;
  targetDeviceId: string;
  messageId: string;
  token: string | null;
  exp: number;
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
  ciphertext?: string | null;
  messageNonce?: string | null;
  recipientAccountId?: string | null;
  conversationId?: string | null;
  messageCreatedAt?: string | null;
  messageSenderAccountId?: string | null;
  messageSenderDeviceId?: string | null;
  messageSignature?: string | null;
  messageWrapHashes?: readonly string[] | null;
  totalGrants?: number | null;
}

export function normalizeRecoveryPhrase(phrase: string): string {
  return phrase.trim().toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

/** 128-bit entropy plus a 4-bit SHA-256 checksum, as 12 BIP-39 words. */
export function generateRecoveryPhrase(
  entropy: Uint8Array = randomBytes(ENTROPY_BYTES)
): string {
  return entropyToPhrase(entropy);
}

export function validateRecoveryPhrase(phrase: string): boolean {
  try {
    phraseToEntropy(normalizeRecoveryPhrase(phrase));
    return true;
  } catch {
    return false;
  }
}

export function backupKdfSalt(accountId: string): Uint8Array {
  return sha256(
    concatBytes([
      textBytes(DM_V1_BACKUP_SALT_DOMAIN),
      textBytes(accountId.trim().toLowerCase()),
    ])
  );
}

export async function deriveBackupRoot(input: {
  accountId: string;
  phrase: string;
  kdf?: DmKdfParams;
}): Promise<Uint8Array> {
  const phrase = normalizeRecoveryPhrase(input.phrase);
  if (!validateRecoveryPhrase(phrase)) {
    throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
  }
  const kdf = input.kdf ?? DM_BACKUP_KDF;
  return argon2idAsync(textBytes(phrase), backupKdfSalt(input.accountId), {
    t: kdf.t,
    m: kdf.m,
    p: kdf.p,
    dkLen: SECRETBOX_KEY_BYTES,
  });
}

/** `seed_B = HKDF-SHA-256(root, info = onsocial-dm-v1/backup-seed)`. */
export function backupSeed(root: Uint8Array): Uint8Array {
  if (root.length !== SECRETBOX_KEY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Backup root must be 32 bytes');
  }
  return hkdf(
    sha256,
    root,
    new Uint8Array(),
    textBytes(DM_V1_BACKUP_SEED_INFO),
    SECRETBOX_KEY_BYTES
  );
}

export function backupDeviceFromSeed(seedB: Uint8Array): DmDeviceKeys {
  if (seedB.length !== SECRETBOX_KEY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Backup seed must be 32 bytes');
  }
  const edSecret = hkdf(
    sha256,
    seedB,
    new Uint8Array(),
    textBytes(DM_V1_BACKUP_ED25519_INFO),
    ED25519_PUBLIC_KEY_BYTES
  );
  const kemSeed = hkdf(
    sha256,
    seedB,
    new Uint8Array(),
    textBytes(DM_V1_BACKUP_MLKEM_INFO),
    MLKEM_SEED_BYTES
  );
  const edPublic = ed25519.getPublicKey(edSecret);
  const kem = ml_kem1024.keygen(kemSeed);
  return {
    id: DM_BACKUP_DEVICE_ID,
    ed25519PublicKey: edPublic,
    ed25519SecretKey: edSecret,
    mlKemPublicKey: kem.publicKey,
    mlKemSecretKey: kem.secretKey,
  };
}

export function backupDeviceFromRoot(root: Uint8Array): DmDeviceKeys {
  return backupDeviceFromSeed(backupSeed(root));
}

export async function backupDeviceFromPhrase(input: {
  accountId: string;
  phrase: string;
  kdf?: DmKdfParams;
}): Promise<{ root: Uint8Array; device: DmDeviceKeys }> {
  const root = await deriveBackupRoot(input);
  return { root, device: backupDeviceFromRoot(root) };
}

export async function restoreBackupDevice(input: {
  accountId: string;
  phrase: string;
  record: DmDeviceRecord;
}): Promise<DmDeviceKeys> {
  if (
    input.record.device_id !== DM_BACKUP_DEVICE_ID ||
    input.record.role !== 'backup'
  ) {
    throw new DmBackupError('MISMATCH', 'Backup device is not registered.');
  }
  let device: DmDeviceKeys;
  try {
    device = (
      await backupDeviceFromPhrase({
        accountId: input.accountId,
        phrase: input.phrase,
        kdf: input.record.kdf ?? DM_BACKUP_KDF,
      })
    ).device;
  } catch (error) {
    if (error instanceof DmBackupError && error.code === 'WRONG_WORDS')
      throw error;
    throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
  }
  if (bytesToBase64(device.ed25519PublicKey) !== input.record.ed25519) {
    throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
  }
  return device;
}

/** 32-byte WebAuthn PRF eval salt. */
export function passkeyPrfSalt(): Uint8Array {
  return sha256(textBytes(DM_V1_PRF_SALT));
}

/** `pk_wrap = HKDF(prf_out, info = onsocial-dm-v1/passkey-wrap)`. */
export function passkeyWrapKey(prfOut: Uint8Array): Uint8Array {
  if (prfOut.length < SECRETBOX_KEY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Passkey PRF output is too short');
  }
  return hkdf(
    sha256,
    prfOut,
    new Uint8Array(),
    textBytes(DM_V1_PASSKEY_WRAP_INFO),
    SECRETBOX_KEY_BYTES
  );
}

export function wrapBackupRoot(input: {
  root: Uint8Array;
  prfOut: Uint8Array;
  phrase?: string | null;
  nonce?: Uint8Array;
}): DmPasskeyBlob {
  if (input.root.length !== SECRETBOX_KEY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Backup root must be 32 bytes');
  }
  const phrase = input.phrase
    ? textBytes(normalizeRecoveryPhrase(input.phrase))
    : new Uint8Array();
  if (phrase.length > 512) {
    throw new DmBackupError('MALFORMED', 'Recovery phrase is too long');
  }
  const length = new Uint8Array(2);
  new DataView(length.buffer).setUint16(0, phrase.length, false);
  const plaintext = concatBytes([input.root, length, phrase]);
  const nonce = input.nonce ?? randomSecretboxNonce();
  const ciphertext = secretboxSeal(
    passkeyWrapKey(input.prfOut),
    nonce,
    plaintext
  );
  return {
    nonce: bytesToBase64(nonce),
    ciphertext: bytesToBase64(ciphertext),
  };
}

export function unwrapBackupRoot(input: {
  blob: DmPasskeyBlob;
  prfOut: Uint8Array;
}): { root: Uint8Array; phrase: string | null } {
  const nonce = base64ToBytes(input.blob.nonce);
  const ciphertext = base64ToBytes(input.blob.ciphertext);
  if (!nonce || !ciphertext) {
    throw new DmBackupError('MALFORMED', 'Passkey blob is not valid base64');
  }
  let opened: Uint8Array;
  try {
    opened = secretboxOpen(passkeyWrapKey(input.prfOut), nonce, ciphertext);
  } catch {
    throw new DmBackupError(
      'MISMATCH',
      'This passkey does not match the backup.'
    );
  }
  if (opened.length < SECRETBOX_KEY_BYTES + 2) {
    throw new DmBackupError('MALFORMED', 'Passkey blob is truncated');
  }
  const root = opened.slice(0, SECRETBOX_KEY_BYTES);
  const phraseLength = new DataView(
    opened.buffer,
    opened.byteOffset + SECRETBOX_KEY_BYTES,
    2
  ).getUint16(0, false);
  const phraseBytes = opened.slice(SECRETBOX_KEY_BYTES + 2);
  if (phraseBytes.length !== phraseLength) {
    throw new DmBackupError('MALFORMED', 'Passkey blob phrase length is wrong');
  }
  return {
    root,
    phrase: phraseLength === 0 ? null : bytesToUtf8(phraseBytes),
  };
}

export function restoreBackupFromRoot(
  root: Uint8Array,
  record: DmDeviceRecord
): DmDeviceKeys {
  const device = backupDeviceFromRoot(root);
  if (
    record.device_id !== DM_BACKUP_DEVICE_ID ||
    bytesToBase64(device.ed25519PublicKey) !== record.ed25519
  ) {
    throw new DmBackupError(
      'MISMATCH',
      'This passkey does not match the backup.'
    );
  }
  return device;
}

export function dmDeviceFingerprint(input: {
  accountId: string;
  deviceId: string;
  ed25519: string;
  mlKem1024: string;
}): string {
  return bytesToHex(
    sha256(
      utf8ToBytes(
        [
          DM_V1_DEVICE_FP_DOMAIN,
          'v:1',
          `account:${input.accountId}`,
          `device:${input.deviceId}`,
          `ed25519:${input.ed25519}`,
          `ml_kem1024:${input.mlKem1024}`,
        ].join('\n') + '\n'
      )
    )
  );
}

export function createQrLinkPayload(input: {
  account: string;
  deviceId: string;
  fingerprint: string;
  nowMs?: number;
  token?: Uint8Array;
}): DmQrLink {
  const token = input.token ?? randomBytes(32);
  if (token.length !== 32) {
    throw new DmBackupError('MALFORMED', 'QR token must be 32 bytes');
  }
  const now = input.nowMs ?? Date.now();
  return {
    v: 1,
    account: input.account.trim().toLowerCase(),
    device_id: input.deviceId.trim().toLowerCase(),
    fp: input.fingerprint.trim().toLowerCase(),
    t: bytesToHex(token),
    exp: now + DM_QR_TTL_MS,
  };
}

export function encodeQrLink(payload: DmQrLink): string {
  return JSON.stringify({
    v: payload.v,
    account: payload.account,
    device_id: payload.device_id,
    fp: payload.fp,
    t: payload.t,
    exp: payload.exp,
  });
}

const QR_KEYS = ['v', 'account', 'device_id', 'fp', 't', 'exp'] as const;
const QR_SECRET_KEYS = [
  'root',
  'seed',
  'phrase',
  'secret',
  'key',
  'ciphertext',
  'words',
];

export function parseQrLink(raw: string): DmQrLink | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (QR_SECRET_KEYS.some((key) => key in record)) return null;
  if (record.v !== 1) return null;
  if (
    typeof record.account !== 'string' ||
    !/^[a-z0-9._-]{2,64}$/.test(record.account)
  ) {
    return null;
  }
  if (
    typeof record.device_id !== 'string' ||
    !/^[0-9a-f]{64}$/.test(record.device_id)
  ) {
    return null;
  }
  if (typeof record.fp !== 'string' || !/^[0-9a-f]{64}$/.test(record.fp))
    return null;
  if (typeof record.t !== 'string' || !/^[0-9a-f]{64}$/.test(record.t))
    return null;
  if (typeof record.exp !== 'number' || !Number.isSafeInteger(record.exp))
    return null;
  const extra = Object.keys(record).filter(
    (key) => !QR_KEYS.includes(key as (typeof QR_KEYS)[number])
  );
  if (extra.length > 0) return null;
  return {
    v: 1,
    account: record.account,
    device_id: record.device_id,
    fp: record.fp,
    t: record.t,
    exp: record.exp,
  };
}

export function qrLinkLive(payload: DmQrLink, nowMs = Date.now()): boolean {
  return payload.exp > nowMs;
}

export function verifyQrTransferTarget(
  record: DmDeviceRecord,
  payload: DmQrLink
): { ok: true } | { ok: false; reason: string } {
  if (!qrLinkLive(payload)) return { ok: false, reason: 'expired' };
  if (record.acct_sig.account_id !== payload.account) {
    return { ok: false, reason: 'account' };
  }
  if (record.device_id !== payload.device_id || record.role === 'backup') {
    return { ok: false, reason: 'device' };
  }
  const session = base64ToBytes(record.ed25519);
  if (!session || bytesToHex(session) !== record.device_id) {
    return { ok: false, reason: 'session_pk' };
  }
  const fp = dmDeviceFingerprint({
    accountId: record.acct_sig.account_id,
    deviceId: record.device_id,
    ed25519: record.ed25519,
    mlKem1024: record.ml_kem1024,
  });
  if (fp !== payload.fp) return { ok: false, reason: 'fp' };
  return { ok: true };
}

export function canonicalHistoryGrantBytes(
  input: HistoryGrantInput
): Uint8Array {
  return canonicalHistoryGrantMessage(input);
}

/** Signed bytes for one history grant, including the original envelope author. */
export function canonicalHistoryGrantMessage(
  input: HistoryGrantInput
): Uint8Array {
  const field = (value: string | null | undefined) =>
    value && value.length > 0 ? value : '-';
  const wraps = [...(input.messageWrapHashes ?? [])].sort().join(',');
  return textBytes(
    [
      DM_V1_HISTORY_GRANT_DOMAIN,
      'v:1',
      `account:${input.accountId}`,
      `sender_device:${input.senderDeviceId}`,
      `target_device:${input.targetDeviceId}`,
      `message_id:${input.messageId}`,
      `token:${input.token ?? '-'}`,
      `exp:${input.exp}`,
      `kem:${input.kemCiphertext}`,
      `wrapped:${input.wrappedKey}`,
      `nonce:${input.wrapNonce}`,
      `ciphertext:${field(input.ciphertext)}`,
      `message_nonce:${field(input.messageNonce)}`,
      `recipient:${field(input.recipientAccountId)}`,
      `conversation:${field(input.conversationId)}`,
      `created:${field(input.messageCreatedAt)}`,
      `message_sender:${field(input.messageSenderAccountId)}`,
      `message_sender_device:${field(input.messageSenderDeviceId)}`,
      `message_signature:${field(input.messageSignature)}`,
      `message_wraps:${wraps || '-'}`,
      `total:${input.totalGrants && input.totalGrants > 0 ? input.totalGrants : '-'}`,
    ].join('\n') + '\n'
  );
}

export function sealHistoryGrant(input: {
  sender: DmDeviceKeys;
  accountId: string;
  target: DmPublicDevice;
  messageId: string;
  messageKey: Uint8Array;
  token?: string | null;
  exp: number;
  id?: string;
  ciphertext?: string | null;
  messageNonce?: string | null;
  recipientAccountId?: string | null;
  conversationId?: string | null;
  messageCreatedAt?: string | null;
  messageSenderAccountId?: string | null;
  messageSenderDeviceId?: string | null;
  messageSignature?: string | null;
  messageWrapHashes?: readonly string[] | null;
  totalGrants?: number | null;
}): DmHistoryGrant {
  if (input.messageKey.length !== SECRETBOX_KEY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Message key must be 32 bytes');
  }
  const { kemCiphertext, sharedSecret } = encapsulateWrap(
    input.target.mlKemPublicKey
  );
  const wrapKey = deriveWrapKey(sharedSecret, kemCiphertext);
  const wrapNonce = randomSecretboxNonce();
  const wrappedKey = secretboxSeal(wrapKey, wrapNonce, input.messageKey);
  const kem = bytesToBase64(kemCiphertext);
  const wrapped = bytesToBase64(wrappedKey);
  const nonce = bytesToBase64(wrapNonce);
  const token = input.token ?? null;
  const signature = signEd25519(
    canonicalHistoryGrantBytes({
      accountId: input.accountId,
      senderDeviceId: input.sender.id,
      targetDeviceId: input.target.deviceId,
      messageId: input.messageId,
      token,
      exp: input.exp,
      kemCiphertext: kem,
      wrappedKey: wrapped,
      wrapNonce: nonce,
      ciphertext: input.ciphertext,
      messageNonce: input.messageNonce,
      recipientAccountId: input.recipientAccountId,
      conversationId: input.conversationId,
      messageCreatedAt: input.messageCreatedAt,
      messageSenderAccountId: input.messageSenderAccountId,
      messageSenderDeviceId: input.messageSenderDeviceId,
      messageSignature: input.messageSignature,
      messageWrapHashes: input.messageWrapHashes,
      totalGrants: input.totalGrants,
    }),
    input.sender.ed25519SecretKey
  );
  return {
    v: 1,
    id: input.id ?? randomMessageId(),
    accountId: input.accountId,
    senderDeviceId: input.sender.id,
    targetDeviceId: input.target.deviceId,
    messageId: input.messageId,
    token,
    exp: input.exp,
    kemCiphertext: kem,
    wrappedKey: wrapped,
    wrapNonce: nonce,
    signature: bytesToBase64(signature),
    signatureDomain: DM_V1_HISTORY_GRANT_DOMAIN,
    ciphertext: input.ciphertext ?? null,
    messageNonce: input.messageNonce ?? null,
    recipientAccountId: input.recipientAccountId ?? null,
    conversationId: input.conversationId ?? null,
    messageCreatedAt: input.messageCreatedAt ?? null,
    messageSenderAccountId: input.messageSenderAccountId ?? null,
    messageSenderDeviceId: input.messageSenderDeviceId ?? null,
    messageSignature: input.messageSignature ?? null,
    messageWrapHashes: input.messageWrapHashes
      ? [...input.messageWrapHashes]
      : null,
    totalGrants: input.totalGrants ?? null,
  };
}

export function messageKeyFromWrap(
  reader: DmDeviceKeys,
  wrap: DmWrapWire
): Uint8Array {
  if (wrap.recipientDeviceId !== reader.id) {
    throw new DmBackupError('MISMATCH', 'Wrap is for a different device');
  }
  const kemCiphertext = base64ToBytes(wrap.kemCiphertext);
  const wrappedKey = base64ToBytes(wrap.wrappedKey);
  const wrapNonce = base64ToBytes(wrap.wrapNonce);
  if (!kemCiphertext || !wrappedKey || !wrapNonce) {
    throw new DmBackupError('MALFORMED', 'Wrap is not valid base64');
  }
  const sharedSecret = decapsulateWrap(kemCiphertext, reader.mlKemSecretKey);
  const wrapKey = deriveWrapKey(sharedSecret, kemCiphertext);
  return secretboxOpen(wrapKey, wrapNonce, wrappedKey);
}

export function historyGrantForMessage(input: {
  sender: DmDeviceKeys;
  accountId: string;
  target: DmPublicDevice;
  messageId: string;
  wrap: DmWrapWire;
  token?: string | null;
  exp: number;
  ciphertext?: string | null;
  messageNonce?: string | null;
  recipientAccountId?: string | null;
  conversationId?: string | null;
  messageCreatedAt?: string | null;
  messageSenderAccountId?: string | null;
  messageSenderDeviceId?: string | null;
  messageSignature?: string | null;
  messageWrapHashes?: readonly string[] | null;
  totalGrants?: number | null;
}): DmHistoryGrant {
  return sealHistoryGrant({
    sender: input.sender,
    accountId: input.accountId,
    target: input.target,
    messageId: input.messageId,
    messageKey: messageKeyFromWrap(input.sender, input.wrap),
    token: input.token,
    exp: input.exp,
    ciphertext: input.ciphertext,
    messageNonce: input.messageNonce,
    recipientAccountId: input.recipientAccountId,
    conversationId: input.conversationId,
    messageCreatedAt: input.messageCreatedAt,
    messageSenderAccountId: input.messageSenderAccountId,
    messageSenderDeviceId: input.messageSenderDeviceId,
    messageSignature: input.messageSignature,
    messageWrapHashes: input.messageWrapHashes,
    totalGrants: input.totalGrants,
  });
}

export interface DmRestoredAuthor {
  ed25519PublicKey: Uint8Array;
  /**
   * Companion key from the verified device record. Null keeps the legacy
   * Ed25519 message bytes. Never inferred from the signature length.
   */
  mldsaPublicKey: Uint8Array | null;
}

/** Check the original envelope signature carried on a history grant. */
export function verifyRestoredMessageSignature(input: {
  grant: Pick<
    DmHistoryGrant,
    | 'messageId'
    | 'messageSenderAccountId'
    | 'messageSenderDeviceId'
    | 'recipientAccountId'
    | 'messageNonce'
    | 'ciphertext'
    | 'messageSignature'
    | 'messageWrapHashes'
  >;
  author: DmRestoredAuthor;
  alg: DmMessageAlg;
}): boolean {
  const grant = input.grant;
  if (
    !grant.messageSignature ||
    !grant.messageNonce ||
    !grant.ciphertext ||
    !grant.recipientAccountId ||
    !grant.messageSenderAccountId ||
    !grant.messageSenderDeviceId
  ) {
    return false;
  }
  const signature = base64ToBytes(grant.messageSignature);
  if (!signature) return false;
  return verifyDmEnvelopeSignature({
    id: grant.messageId,
    senderAccountId: grant.messageSenderAccountId,
    senderDeviceId: grant.messageSenderDeviceId,
    recipientAccountId: grant.recipientAccountId,
    nonce: grant.messageNonce,
    ciphertext: grant.ciphertext,
    wrapCommitments: grant.messageWrapHashes ?? [],
    signature,
    alg: input.alg,
    ed25519PublicKey: input.author.ed25519PublicKey,
    mldsaPublicKey: input.author.mldsaPublicKey,
  });
}

/** Open the granted message key and the signed ciphertext, when the grant carries one. */
export function openHistoryGrantText(input: {
  grant: DmHistoryGrant;
  reader: DmDeviceKeys;
  senderPublicKey: Uint8Array;
  nowMs?: number;
  token?: string | null;
  /** Original envelope author. When set, the message signature is checked. */
  messageAuthor?: DmRestoredAuthor | null;
  messageAlg?: DmMessageAlg;
}): string {
  const key = openHistoryGrant(input);
  const nonce = input.grant.messageNonce
    ? base64ToBytes(input.grant.messageNonce)
    : null;
  const ciphertext = input.grant.ciphertext
    ? base64ToBytes(input.grant.ciphertext)
    : null;
  if (!nonce || !ciphertext) {
    throw new DmBackupError(
      'MALFORMED',
      'History grant has no message ciphertext'
    );
  }
  return bytesToUtf8(secretboxOpen(key, nonce, ciphertext));
}

export function openHistoryGrant(input: {
  grant: DmHistoryGrant;
  reader: DmDeviceKeys;
  senderPublicKey: Uint8Array;
  nowMs?: number;
  token?: string | null;
  messageAuthor?: DmRestoredAuthor | null;
  messageAlg?: DmMessageAlg;
}): Uint8Array {
  const grant = input.grant;
  if (grant.v !== 1 || grant.signatureDomain !== DM_V1_HISTORY_GRANT_DOMAIN) {
    throw new DmBackupError('MALFORMED', 'History grant domain is not DM v1');
  }
  if (grant.targetDeviceId !== input.reader.id) {
    throw new DmBackupError(
      'MISMATCH',
      'History grant is for a different device'
    );
  }
  const now = input.nowMs ?? Date.now();
  if (grant.exp <= now) {
    throw new DmBackupError('EXPIRED', 'This transfer expired.');
  }
  if (input.token !== undefined && grant.token !== input.token) {
    throw new DmBackupError('MISMATCH', 'This transfer code does not match.');
  }
  if (
    input.token !== undefined &&
    input.token !== null &&
    !qrTokenLive(input.token, grant, now)
  ) {
    throw new DmBackupError('EXPIRED', 'This transfer expired.');
  }
  const signature = base64ToBytes(grant.signature);
  if (!signature) {
    throw new DmBackupError('MALFORMED', 'History grant signature is invalid');
  }
  const message = canonicalHistoryGrantBytes(grant);
  if (!verifyEd25519(signature, message, input.senderPublicKey)) {
    throw new DmBackupError(
      'MISMATCH',
      'History grant signature does not verify'
    );
  }
  if (input.messageAuthor) {
    const alg =
      input.messageAlg ??
      (input.messageAuthor.mldsaPublicKey ? 'ml-dsa-65' : 'ed25519');
    if (
      !verifyRestoredMessageSignature({
        grant,
        author: input.messageAuthor,
        alg,
      })
    ) {
      throw new DmBackupError('MISMATCH', 'Message signature does not verify');
    }
  }
  return messageKeyFromWrap(input.reader, {
    recipientAccountId: grant.accountId,
    recipientDeviceId: grant.targetDeviceId,
    kemCiphertext: grant.kemCiphertext,
    wrappedKey: grant.wrappedKey,
    wrapNonce: grant.wrapNonce,
  });
}

export function acceptLiveHistoryGrants(
  grants: readonly DmHistoryGrant[],
  input: { token: string; nowMs?: number; targetDeviceId: string }
): DmHistoryGrant[] {
  const now = input.nowMs ?? Date.now();
  return grants.filter(
    (grant) =>
      grant.targetDeviceId === input.targetDeviceId &&
      grant.token === input.token &&
      grant.exp > now
  );
}

function qrTokenLive(
  token: string,
  grant: DmHistoryGrant,
  now: number
): boolean {
  return grant.token === token && grant.exp > now;
}

function entropyToPhrase(entropy: Uint8Array): string {
  if (entropy.length !== ENTROPY_BYTES) {
    throw new DmBackupError('MALFORMED', 'Recovery entropy must be 128 bits');
  }
  const hash = sha256(entropy);
  const bits: number[] = [];
  pushBits(bits, entropy, 128);
  pushBits(bits, hash.subarray(0, 1), 4);
  const words: string[] = [];
  for (let i = 0; i < PHRASE_WORDS; i++) {
    let index = 0;
    for (let bit = 0; bit < 11; bit++) {
      index = (index << 1) | (bits[i * 11 + bit] ?? 0);
    }
    const word = BIP39_ENGLISH[index];
    if (!word)
      throw new DmBackupError(
        'MALFORMED',
        'Recovery word index is out of range'
      );
    words.push(word);
  }
  return words.join(' ');
}

function phraseToEntropy(phrase: string): Uint8Array {
  const words = phrase.split(' ');
  if (words.length !== PHRASE_WORDS) {
    throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
  }
  const bits: number[] = [];
  for (const word of words) {
    const index = WORD_INDEX.get(word);
    if (index === undefined)
      throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
    for (let bit = 10; bit >= 0; bit--) bits.push((index >> bit) & 1);
  }
  const entropy = bitsToBytes(bits.slice(0, 128));
  const checksum = sha256(entropy);
  const expected = (checksum[0] ?? 0) >> 4;
  let actual = 0;
  for (let i = 0; i < 4; i++) actual = (actual << 1) | (bits[128 + i] ?? 0);
  if (actual !== expected)
    throw new DmBackupError('WRONG_WORDS', 'Wrong words.');
  return entropy;
}

function pushBits(out: number[], bytes: Uint8Array, count: number): void {
  let written = 0;
  for (const byte of bytes) {
    for (let bit = 7; bit >= 0 && written < count; bit--) {
      out.push((byte >> bit) & 1);
      written += 1;
    }
  }
}

function bitsToBytes(bits: number[]): Uint8Array {
  const out = new Uint8Array(bits.length / 8);
  for (let i = 0; i < out.length; i++) {
    let value = 0;
    for (let bit = 0; bit < 8; bit++)
      value = (value << 1) | (bits[i * 8 + bit] ?? 0);
    out[i] = value;
  }
  return out;
}

export function sessionPublicKey(record: DmDeviceRecord): Uint8Array | null {
  const key = base64ToBytes(record.ed25519);
  if (!key || key.length !== ED25519_PUBLIC_KEY_BYTES) return null;
  if (
    record.device_id !== DM_BACKUP_DEVICE_ID &&
    bytesToHex(key) !== record.device_id
  ) {
    return null;
  }
  return key;
}
