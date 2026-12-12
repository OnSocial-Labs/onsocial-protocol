// On-chain dm_device/* record. Wallet NEP-413 acct_sig, mldsa always null.

import { base58Encode } from '../../advanced/bootstrap.js';
import { parseEd25519PublicKey } from '../../advanced/nep366.js';
import { methodForSessionKey } from '../../advanced/session.js';
import { socialStorageUsage } from '../../internal/post-storage-budget.js';
import { base58Decode, base64ToBytes, bytesToBase64 } from './bytes.js';
import { verifyNep413, type DmDeviceKeys } from './crypto.js';
import {
  DM_BACKUP_ARGON2_M_KIB,
  DM_BACKUP_ARGON2_P,
  DM_BACKUP_ARGON2_T,
  DM_BACKUP_DEVICE_ID,
  DM_V1_ACCT_DOMAIN,
  DM_V1_DOMAIN,
  ED25519_PUBLIC_KEY_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_KEM_1024_PUBLIC_KEY_BYTES,
  NEP413_NONCE_BYTES,
  PLATFORM_ONBOARDING_ALLOWANCE_BYTES,
  bytesToHex,
  canonicalAcctMessage,
  decodeHex,
  dmAcctRecipient,
  dmDevicePath,
  parseDmAcctRecipient,
} from './domain.js';

export interface DmAcctSig {
  domain: typeof DM_V1_ACCT_DOMAIN;
  /** `onsocial-dm-v1:<network>:<contractId>`. */
  recipient: string;
  nonce: string;
  public_key: string;
  signature: string;
  account_id: string;
  /** Present only when the wallet included a NEP-413 callback URL. */
  callback_url?: string;
}

export interface DmKdfParams {
  alg: 'argon2id';
  /** Memory cost in KiB. Production backup uses 65,536 (64 MiB). */
  m: number;
  t: number;
  p: number;
}

export const DM_BACKUP_KDF: DmKdfParams = {
  alg: 'argon2id',
  m: DM_BACKUP_ARGON2_M_KIB,
  t: DM_BACKUP_ARGON2_T,
  p: DM_BACKUP_ARGON2_P,
};

export interface DmDeviceRecord {
  v: 1;
  domain: typeof DM_V1_DOMAIN;
  device_id: string;
  ed25519: string;
  ml_kem1024: string;
  mldsa: null;
  acct_sig: DmAcctSig;
  /** Set only for the account history key at `dm_device/backup`. */
  role?: 'backup';
  /** Argon2id parameters used to derive the backup root. Honored on restore. */
  kdf?: DmKdfParams;
}

export type DmRecordCheck =
  | { ok: true; record: DmDeviceRecord }
  | { ok: false; reason: string };

export interface DmAllowanceView {
  current_allowance?: number;
  first_write_ns?: number | null;
  config?: { onboarding_bytes?: number };
}

const ML_DSA_65_PREFIX = 'ml-dsa-65:';

export function accountPublicKey(raw: Uint8Array): string {
  if (raw.length === ML_DSA_65_PUBLIC_KEY_BYTES) {
    return `${ML_DSA_65_PREFIX}${base58Encode(raw)}`;
  }
  if (raw.length !== ED25519_PUBLIC_KEY_BYTES) {
    throw new Error('Account public key must be 32 bytes');
  }
  return `ed25519:${base58Encode(raw)}`;
}

export function parseAccountPublicKey(publicKey: string): Uint8Array | null {
  if (publicKey.startsWith('ed25519:')) {
    try {
      return parseEd25519PublicKey(publicKey);
    } catch {
      const raw = base64ToBytes(publicKey.slice('ed25519:'.length));
      if (!raw || raw.length !== ED25519_PUBLIC_KEY_BYTES) return null;
      return raw;
    }
  }
  if (
    publicKey.length > ML_DSA_65_PREFIX.length &&
    publicKey.slice(0, ML_DSA_65_PREFIX.length).toLowerCase() ===
      ML_DSA_65_PREFIX
  ) {
    try {
      const raw = base58Decode(publicKey.slice(ML_DSA_65_PREFIX.length));
      if (raw.length !== ML_DSA_65_PUBLIC_KEY_BYTES) return null;
      return raw;
    } catch {
      return null;
    }
  }
  return null;
}

/** `ed25519:` strings stay as the wallet sent them. ML-DSA prefixes normalize. */
export function canonicalAccountPublicKey(publicKey: string): string | null {
  if (publicKey.startsWith('ed25519:')) {
    return parseAccountPublicKey(publicKey) ? publicKey : null;
  }
  const raw = parseAccountPublicKey(publicKey);
  if (!raw || raw.length !== ML_DSA_65_PUBLIC_KEY_BYTES) return null;
  return accountPublicKey(raw);
}

export function buildDmDeviceRecord(input: {
  accountId: string;
  network: 'mainnet' | 'testnet';
  contractId: string;
  device: Pick<DmDeviceKeys, 'id' | 'ed25519PublicKey' | 'mlKemPublicKey'>;
  acct: { nonce: Uint8Array; publicKey: string; signature: string };
  callbackUrl?: string | null;
}): DmDeviceRecord {
  const deviceId = bytesToHex(input.device.ed25519PublicKey);
  if (deviceId !== input.device.id) {
    throw new Error('Device id must be the hex encoding of the Ed25519 key');
  }
  if (input.device.mlKemPublicKey.length !== ML_KEM_1024_PUBLIC_KEY_BYTES) {
    throw new Error('ML-KEM-1024 public key must be 1568 bytes');
  }
  if (input.acct.nonce.length !== NEP413_NONCE_BYTES) {
    throw new Error('NEP-413 nonce must be 32 bytes');
  }
  const accountKey = canonicalAccountPublicKey(input.acct.publicKey);
  if (!accountKey) {
    throw new Error('Account public key is not ed25519 or ml-dsa-65');
  }
  const ed25519B64 = bytesToBase64(input.device.ed25519PublicKey);
  const mlKemB64 = bytesToBase64(input.device.mlKemPublicKey);
  const recipient = dmAcctRecipient(input.network, input.contractId);
  const record: DmDeviceRecord = {
    v: 1,
    domain: DM_V1_DOMAIN,
    device_id: deviceId,
    ed25519: ed25519B64,
    ml_kem1024: mlKemB64,
    mldsa: null,
    acct_sig: {
      domain: DM_V1_ACCT_DOMAIN,
      recipient,
      nonce: bytesToBase64(input.acct.nonce),
      public_key: accountKey,
      signature: input.acct.signature,
      account_id: input.accountId,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    },
  };
  const check = verifyDmDeviceRecord(record, input.accountId, {
    network: input.network,
    contractId: input.contractId,
  });
  if (!check.ok) {
    throw new Error(`Device record failed local verification: ${check.reason}`);
  }
  return record;
}

export function buildDmBackupDeviceRecord(input: {
  accountId: string;
  network: 'mainnet' | 'testnet';
  contractId: string;
  device: Pick<DmDeviceKeys, 'ed25519PublicKey' | 'mlKemPublicKey'>;
  kdf?: DmKdfParams;
  acct: { nonce: Uint8Array; publicKey: string; signature: string };
  callbackUrl?: string | null;
}): DmDeviceRecord {
  if (input.device.ed25519PublicKey.length !== ED25519_PUBLIC_KEY_BYTES) {
    throw new Error('Ed25519 public key must be 32 bytes');
  }
  if (input.device.mlKemPublicKey.length !== ML_KEM_1024_PUBLIC_KEY_BYTES) {
    throw new Error('ML-KEM-1024 public key must be 1568 bytes');
  }
  if (input.acct.nonce.length !== NEP413_NONCE_BYTES) {
    throw new Error('NEP-413 nonce must be 32 bytes');
  }
  const accountKey = canonicalAccountPublicKey(input.acct.publicKey);
  if (!accountKey) {
    throw new Error('Account public key is not ed25519 or ml-dsa-65');
  }
  const kdf = input.kdf ?? DM_BACKUP_KDF;
  if (!validKdf(kdf)) {
    throw new Error('Backup KDF parameters are invalid');
  }
  const recipient = dmAcctRecipient(input.network, input.contractId);
  const record: DmDeviceRecord = {
    v: 1,
    domain: DM_V1_DOMAIN,
    device_id: DM_BACKUP_DEVICE_ID,
    ed25519: bytesToBase64(input.device.ed25519PublicKey),
    ml_kem1024: bytesToBase64(input.device.mlKemPublicKey),
    mldsa: null,
    role: 'backup',
    kdf,
    acct_sig: {
      domain: DM_V1_ACCT_DOMAIN,
      recipient,
      nonce: bytesToBase64(input.acct.nonce),
      public_key: accountKey,
      signature: input.acct.signature,
      account_id: input.accountId,
      ...(input.callbackUrl ? { callback_url: input.callbackUrl } : {}),
    },
  };
  const check = verifyDmDeviceRecord(record, input.accountId, {
    network: input.network,
    contractId: input.contractId,
  });
  if (!check.ok) {
    throw new Error(`Backup record failed local verification: ${check.reason}`);
  }
  return record;
}

function validKdf(value: unknown): value is DmKdfParams {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const kdf = value as Partial<DmKdfParams>;
  return (
    kdf.alg === 'argon2id' &&
    kdfParam(kdf.m, 8, 256 * 1024) &&
    kdfParam(kdf.t, 1, 16) &&
    kdfParam(kdf.p, 1, 4)
  );
}

function kdfParam(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export function verifyDmDeviceRecord(
  value: unknown,
  expectedAccountId?: string,
  expectedBinding?: { network: string; contractId: string }
): DmRecordCheck {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'record must be an object' };
  }
  const record = value as Partial<DmDeviceRecord>;
  if (record.v !== 1) return { ok: false, reason: 'version' };
  if (record.domain !== DM_V1_DOMAIN) return { ok: false, reason: 'domain' };
  if (record.mldsa !== null) return { ok: false, reason: 'mldsa' };
  if (record.role !== undefined && record.role !== 'backup') {
    return { ok: false, reason: 'role' };
  }
  if (record.kdf !== undefined && !validKdf(record.kdf)) {
    return { ok: false, reason: 'kdf' };
  }
  if (typeof record.device_id !== 'string') {
    return { ok: false, reason: 'device_id' };
  }
  const backup = record.device_id === DM_BACKUP_DEVICE_ID;
  if (backup !== (record.role === 'backup')) {
    return { ok: false, reason: backup ? 'role' : 'device_id' };
  }
  if (!backup) {
    const deviceKey = decodeHex(record.device_id);
    if (!deviceKey || deviceKey.length !== ED25519_PUBLIC_KEY_BYTES) {
      return { ok: false, reason: 'device_id' };
    }
  }
  if (
    typeof record.ed25519 !== 'string' ||
    typeof record.ml_kem1024 !== 'string'
  ) {
    return { ok: false, reason: 'keys' };
  }
  const ed = base64ToBytes(record.ed25519);
  const kem = base64ToBytes(record.ml_kem1024);
  if (!ed || ed.length !== ED25519_PUBLIC_KEY_BYTES) {
    return { ok: false, reason: 'ed25519' };
  }
  if (!backup && bytesToHex(ed) !== record.device_id) {
    return { ok: false, reason: 'ed25519' };
  }
  if (!kem || kem.length !== ML_KEM_1024_PUBLIC_KEY_BYTES) {
    return { ok: false, reason: 'ml_kem1024' };
  }
  const acct = record.acct_sig;
  if (!acct || typeof acct !== 'object') {
    return { ok: false, reason: 'acct_sig' };
  }
  if (acct.domain !== DM_V1_ACCT_DOMAIN)
    return { ok: false, reason: 'acct domain' };
  if (
    typeof acct.recipient !== 'string' ||
    typeof acct.account_id !== 'string'
  ) {
    return { ok: false, reason: 'acct recipient' };
  }
  const bound = parseDmAcctRecipient(acct.recipient);
  if (!bound) return { ok: false, reason: 'acct recipient' };
  if (
    expectedBinding &&
    (bound.network !== expectedBinding.network ||
      bound.contractId !== expectedBinding.contractId)
  ) {
    return { ok: false, reason: 'acct recipient' };
  }
  if (expectedAccountId && acct.account_id !== expectedAccountId) {
    return { ok: false, reason: 'account' };
  }
  if (
    acct.callback_url !== undefined &&
    typeof acct.callback_url !== 'string'
  ) {
    return { ok: false, reason: 'acct callback' };
  }
  const expectedMessage = canonicalAcctMessage({
    accountId: acct.account_id,
    deviceId: record.device_id,
    ed25519PublicKeyB64: record.ed25519,
    mlKemPublicKeyB64: record.ml_kem1024,
    network: bound.network,
    contractId: bound.contractId,
    ...(record.role === 'backup' ? { role: 'backup' as const } : {}),
    ...(record.kdf ? { kdf: record.kdf } : {}),
  });
  const nonce =
    typeof acct.nonce === 'string' ? base64ToBytes(acct.nonce) : null;
  const signature =
    typeof acct.signature === 'string' ? base64ToBytes(acct.signature) : null;
  const publicKey =
    typeof acct.public_key === 'string'
      ? parseAccountPublicKey(acct.public_key)
      : null;
  if (
    !nonce ||
    nonce.length !== NEP413_NONCE_BYTES ||
    !signature ||
    !publicKey
  ) {
    return { ok: false, reason: 'acct signature' };
  }
  const valid = verifyNep413({
    publicKey,
    message: expectedMessage,
    nonce,
    recipient: acct.recipient,
    signature,
    callbackUrl: acct.callback_url,
  });
  if (!valid) return { ok: false, reason: 'acct signature' };
  return { ok: true, record: record as DmDeviceRecord };
}

export function dmDeviceStorageBytes(
  accountId: string,
  record: DmDeviceRecord
): number {
  return socialStorageUsage(
    `${accountId}/${dmDevicePath(record.device_id)}`,
    record
  );
}

/**
 * Bytes the registration may draw before a user-paid write.
 * A first write (no `first_write_ns`) uses the 6,000 B onboarding grant.
 */
export function allowanceBytesForDeviceRecord(
  info: DmAllowanceView | null | undefined
): number {
  const onboarding =
    info?.config?.onboarding_bytes ?? PLATFORM_ONBOARDING_ALLOWANCE_BYTES;
  if (!info || info.first_write_ns == null) return onboarding;
  return info.current_allowance ?? 0;
}

export type DmRegistrationPath = 'delegate' | 'wallet';

export function chooseDeviceRegistrationPath(input: {
  storageBytes: number;
  allowanceBytes: number;
  delegateAvailable: boolean;
}): DmRegistrationPath {
  if (
    input.delegateAvailable &&
    input.allowanceBytes > 0 &&
    input.storageBytes <= input.allowanceBytes
  ) {
    return 'delegate';
  }
  return 'wallet';
}

/** FullAccess delegate that will actually sign `execute`, not a function-call session. */
export function fullAccessExecuteDelegateAvailable(
  session: {
    supportsAttachedDeposit: boolean;
    methodNames: readonly string[];
  } | null
): boolean {
  if (!session?.supportsAttachedDeposit) return false;
  return methodForSessionKey(session.methodNames) === 'execute';
}
