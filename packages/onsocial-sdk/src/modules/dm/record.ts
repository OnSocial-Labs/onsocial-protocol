// On-chain dm_device/* record. Wallet NEP-413 acct_sig, mldsa always null.

import { base58Encode } from '../../advanced/bootstrap.js';
import { parseEd25519PublicKey } from '../../advanced/nep366.js';
import { methodForSessionKey } from '../../advanced/session.js';
import { socialStorageUsage } from '../../internal/post-storage-budget.js';
import { base64ToBytes, bytesToBase64 } from './bytes.js';
import { verifyNep413, type DmDeviceKeys } from './crypto.js';
import {
  DM_V1_ACCT_DOMAIN,
  DM_V1_ACCT_RECIPIENT,
  DM_V1_DOMAIN,
  ED25519_PUBLIC_KEY_BYTES,
  ML_KEM_1024_PUBLIC_KEY_BYTES,
  NEP413_NONCE_BYTES,
  PLATFORM_ONBOARDING_ALLOWANCE_BYTES,
  bytesToHex,
  canonicalAcctMessage,
  decodeHex,
  dmDevicePath,
} from './domain.js';

export interface DmAcctSig {
  domain: typeof DM_V1_ACCT_DOMAIN;
  recipient: typeof DM_V1_ACCT_RECIPIENT;
  message: string;
  nonce: string;
  public_key: string;
  signature: string;
  account_id: string;
}

export interface DmDeviceRecord {
  v: 1;
  domain: typeof DM_V1_DOMAIN;
  device_id: string;
  ed25519: string;
  ml_kem1024: string;
  mldsa: null;
  acct_sig: DmAcctSig;
}

export type DmRecordCheck =
  | { ok: true; record: DmDeviceRecord }
  | { ok: false; reason: string };

export interface DmAllowanceView {
  current_allowance?: number;
  first_write_ns?: number | null;
  config?: { onboarding_bytes?: number };
}

export function accountPublicKey(raw: Uint8Array): string {
  if (raw.length !== ED25519_PUBLIC_KEY_BYTES) {
    throw new Error('Account public key must be 32 bytes');
  }
  return `ed25519:${base58Encode(raw)}`;
}

export function parseAccountPublicKey(publicKey: string): Uint8Array | null {
  if (!publicKey.startsWith('ed25519:')) return null;
  try {
    return parseEd25519PublicKey(publicKey);
  } catch {
    const raw = base64ToBytes(publicKey.slice('ed25519:'.length));
    if (!raw || raw.length !== ED25519_PUBLIC_KEY_BYTES) return null;
    return raw;
  }
}

export function buildDmDeviceRecord(input: {
  accountId: string;
  device: Pick<DmDeviceKeys, 'id' | 'ed25519PublicKey' | 'mlKemPublicKey'>;
  acct: { nonce: Uint8Array; publicKey: string; signature: string };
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
  const ed25519B64 = bytesToBase64(input.device.ed25519PublicKey);
  const mlKemB64 = bytesToBase64(input.device.mlKemPublicKey);
  const message = canonicalAcctMessage({
    accountId: input.accountId,
    deviceId,
    ed25519PublicKeyB64: ed25519B64,
    mlKemPublicKeyB64: mlKemB64,
  });
  const record: DmDeviceRecord = {
    v: 1,
    domain: DM_V1_DOMAIN,
    device_id: deviceId,
    ed25519: ed25519B64,
    ml_kem1024: mlKemB64,
    mldsa: null,
    acct_sig: {
      domain: DM_V1_ACCT_DOMAIN,
      recipient: DM_V1_ACCT_RECIPIENT,
      message,
      nonce: bytesToBase64(input.acct.nonce),
      public_key: input.acct.publicKey,
      signature: input.acct.signature,
      account_id: input.accountId,
    },
  };
  const check = verifyDmDeviceRecord(record, input.accountId);
  if (!check.ok) {
    throw new Error(`Device record failed local verification: ${check.reason}`);
  }
  return record;
}

export function verifyDmDeviceRecord(
  value: unknown,
  expectedAccountId?: string
): DmRecordCheck {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, reason: 'record must be an object' };
  }
  const record = value as Partial<DmDeviceRecord>;
  if (record.v !== 1) return { ok: false, reason: 'version' };
  if (record.domain !== DM_V1_DOMAIN) return { ok: false, reason: 'domain' };
  if (record.mldsa !== null) return { ok: false, reason: 'mldsa' };
  if (typeof record.device_id !== 'string') {
    return { ok: false, reason: 'device_id' };
  }
  const deviceKey = decodeHex(record.device_id);
  if (!deviceKey || deviceKey.length !== ED25519_PUBLIC_KEY_BYTES) {
    return { ok: false, reason: 'device_id' };
  }
  if (
    typeof record.ed25519 !== 'string' ||
    typeof record.ml_kem1024 !== 'string'
  ) {
    return { ok: false, reason: 'keys' };
  }
  const ed = base64ToBytes(record.ed25519);
  const kem = base64ToBytes(record.ml_kem1024);
  if (
    !ed ||
    ed.length !== ED25519_PUBLIC_KEY_BYTES ||
    bytesToHex(ed) !== record.device_id
  ) {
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
  if (acct.recipient !== DM_V1_ACCT_RECIPIENT) {
    return { ok: false, reason: 'acct recipient' };
  }
  if (typeof acct.account_id !== 'string' || typeof acct.message !== 'string') {
    return { ok: false, reason: 'acct message' };
  }
  if (expectedAccountId && acct.account_id !== expectedAccountId) {
    return { ok: false, reason: 'account' };
  }
  const expectedMessage = canonicalAcctMessage({
    accountId: acct.account_id,
    deviceId: record.device_id,
    ed25519PublicKeyB64: record.ed25519,
    mlKemPublicKeyB64: record.ml_kem1024,
  });
  if (acct.message !== expectedMessage) {
    return { ok: false, reason: 'acct message' };
  }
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
    message: acct.message,
    nonce,
    recipient: DM_V1_ACCT_RECIPIENT,
    signature,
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
