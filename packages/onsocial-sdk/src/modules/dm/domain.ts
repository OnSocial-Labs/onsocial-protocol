// Domain labels and canonical byte strings for DM v1.
// The gateway verifies these exact strings. Keep the line order stable.

import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, utf8ToBytes as hashUtf8 } from '@noble/hashes/utils';

export const DM_V1_DOMAIN = 'onsocial-dm-v1';
export const DM_V1_MESSAGE_DOMAIN = 'onsocial-dm-v1:message';
export const DM_V1_WRAP_DOMAIN = 'onsocial-dm-v1:wrap';
export const DM_V1_ACK_DOMAIN = 'onsocial-dm-v1:ack';
export const DM_V1_DEVICE_AUTH_DOMAIN = 'onsocial-dm-v1:device-auth';
export const DM_V1_ACCT_DOMAIN = 'onsocial-dm-v1:acct';
/** Literal `dm_device/backup` id. Not a hex session key. */
export const DM_BACKUP_DEVICE_ID = 'backup';
/** Prefix mixed into the Argon2id salt before SHA-256. */
export const DM_V1_BACKUP_SALT_DOMAIN = 'onsocial-dm-v1/backup-salt';
/** HKDF info for `seed_B` from the Argon2id root. */
export const DM_V1_BACKUP_SEED_INFO = 'onsocial-dm-v1/backup-seed';
/** HKDF info for the backup Ed25519 seed (`sig_B`). */
export const DM_V1_BACKUP_ED25519_INFO = 'onsocial-dm-v1/backup-ed25519';
/** HKDF info for the backup ML-KEM-1024 seed. */
export const DM_V1_BACKUP_MLKEM_INFO = 'onsocial-dm-v1/backup-mlkem';
/** WebAuthn PRF salt label. The 32-byte salt is SHA-256 of this string. */
export const DM_V1_PRF_SALT = 'onsocial-dm-v1/prf';
/** HKDF info for the passkey wrap key. */
export const DM_V1_PASSKEY_WRAP_INFO = 'onsocial-dm-v1/passkey-wrap';
export const DM_V1_HISTORY_GRANT_DOMAIN = 'onsocial-dm-v1:history-grant';
export const DM_V1_DEVICE_FP_DOMAIN = 'onsocial-dm-v1:device-fp';
/** QR transfer link lifetime. The payload carries no keys. */
export const DM_QR_TTL_MS = 5 * 60 * 1000;
/** Argon2id memory in KiB. 65,536 KiB is 64 MiB. */
export const DM_BACKUP_ARGON2_M_KIB = 64 * 1024;
export const DM_BACKUP_ARGON2_T = 3;
export const DM_BACKUP_ARGON2_P = 1;
/**
 * Legacy recipient label. New records use `dmAcctRecipient(network, contractId)`,
 * which starts with this domain so a verifier can tell a DM account signature
 * from any other NEP-413 payload.
 */
export const DM_V1_ACCT_RECIPIENT = 'onsocial-dm-v1';

/** NEAR protocol `storage_byte_cost`. One byte is 10^19 yoctoNEAR. */
export const NEAR_STORAGE_BYTE_COST_YOCTO = 10n ** 19n;

export const DM_DEVICE_ID_HEADER = 'x-onsocial-dm-device';
export const DM_DEVICE_SIG_HEADER = 'x-onsocial-dm-sig';
export const DM_DEVICE_TS_HEADER = 'x-onsocial-dm-ts';

/** Platform onboarding allowance the first sponsored write draws from. */
export const PLATFORM_ONBOARDING_ALLOWANCE_BYTES = 6000;
/** Inner `core.execute` deposit for a FullAccess NEP-366 device registration. */
export const DM_DEVICE_REGISTRATION_DEPOSIT_YOCTO = 1n;

/** FIPS 203 Table 3, ML-KEM-1024. */
export const ML_KEM_1024_PUBLIC_KEY_BYTES = 1568;
export const ML_KEM_1024_SECRET_KEY_BYTES = 3168;
export const ML_KEM_1024_CIPHERTEXT_BYTES = 1568;
export const ML_KEM_1024_SHARED_SECRET_BYTES = 32;

export const SECRETBOX_KEY_BYTES = 32;
export const SECRETBOX_NONCE_BYTES = 24;
export const ED25519_PUBLIC_KEY_BYTES = 32;
export const ED25519_SECRET_KEY_BYTES = 32;
export const ED25519_SIGNATURE_BYTES = 64;
/** FIPS 204 ML-DSA-65. NEAR writes the full key as `ml-dsa-65:`. */
export const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
export const ML_DSA_65_SECRET_KEY_BYTES = 4032;
export const ML_DSA_65_SIGNATURE_BYTES = 3309;
/** `core` `max_value_bytes`. Each `set` value is checked on its own. */
export const DM_DEVICE_VALUE_MAX_BYTES = 10_240;
export const NEP413_NONCE_BYTES = 32;

export const DM_V1_MAX_CIPHERTEXT_BYTES = 64 * 1024;
export const DM_V1_MAX_PLAINTEXT_BYTES =
  DM_V1_MAX_CIPHERTEXT_BYTES - 16; /* poly1305 tag */
export const DM_V1_MAX_WRAPS = 32;
export const DM_DEVICE_AUTH_SKEW_MS = 5 * 60 * 1000;
export const DM_V1_PAGE_DEFAULT = 50;
export const DM_V1_PAGE_MAX = 100;

/** HKDF info for a client-encrypted media blob. */
export const DM_V1_MEDIA_DOMAIN = 'onsocial-dm-v1:media';
/** Ciphertext cap for one encrypted image or video blob. */
export const DM_V1_MAX_MEDIA_BYTES = 32 * 1024 * 1024;
export const DM_V1_MEDIA_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export type DmMediaContentType = (typeof DM_V1_MEDIA_CONTENT_TYPES)[number];

export function isDmMediaContentType(
  value: string
): value is DmMediaContentType {
  return (DM_V1_MEDIA_CONTENT_TYPES as readonly string[]).includes(value);
}

export const DM_MEDIA_TYPE_HEADER = 'X-OnSocial-DM-Media-Content-Type';
export const DM_MEDIA_NONCE_HEADER = 'X-OnSocial-DM-Media-Nonce';
export const DM_MEDIA_SHA_HEADER = 'X-OnSocial-DM-Media-Sha256';
export const DM_MEDIA_EXPOSED_HEADERS = [
  DM_MEDIA_TYPE_HEADER,
  DM_MEDIA_NONCE_HEADER,
  DM_MEDIA_SHA_HEADER,
] as const;

export const DM_DEVICE_PATH_PREFIX = 'dm_device/';
/** Companion ML-DSA-65 public key. Not the device record. */
export const DM_DEVICE_PQ_PATH_PREFIX = 'dm_device_pq/';
/**
 * Readers reject a stored NEP-413 callback URL longer than this.
 * The URL stays in the account-signature hash. It is not removed first.
 */
export const DM_ACCT_CALLBACK_URL_MAX = 2048;
/**
 * Registration refuses a callback longer than this. An ML-DSA-65 wallet
 * key already fills most of the 10,240-byte value cap.
 */
export const DM_ACCT_CALLBACK_URL_WRITE_MAX = 32;
/** Base64 length of a 3,309-byte ML-DSA-65 signature (no padding). */
export const DM_ML_DSA_65_SIGNATURE_TEXT_MAX = 4412;

export function dmDevicePath(deviceId: string): string {
  return `${DM_DEVICE_PATH_PREFIX}${deviceId}`;
}

export function dmDevicePqPath(deviceId: string): string {
  return `${DM_DEVICE_PQ_PATH_PREFIX}${deviceId}`;
}

export function dmConversationId(a: string, b: string): string {
  return [a, b].sort().join('::');
}

/** Sorted-key JSON so a device-auth body hash does not depend on key order. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined)
    .sort();
  return `{${keys
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`;
}

/** SHA-256 hex of the canonical body. GET/HEAD use the empty input. */
export function dmBodySha256(body: unknown | undefined): string {
  if (body === undefined) return bytesToHex(sha256(new Uint8Array()));
  return bytesToHex(sha256(hashUtf8(canonicalJson(body))));
}

function lines(domain: string, rows: string[]): Uint8Array {
  return hashUtf8(`${[domain, 'v:1', ...rows].join('\n')}\n`);
}

export function canonicalDeviceAuthBytes(input: {
  accountId: string;
  deviceId: string;
  method: string;
  path: string;
  timestampMs: number;
  bodySha256: string;
}): Uint8Array {
  return lines(DM_V1_DEVICE_AUTH_DOMAIN, [
    `account:${input.accountId}`,
    `device:${input.deviceId}`,
    `method:${input.method.toUpperCase()}`,
    `path:${input.path}`,
    `ts:${input.timestampMs}`,
    `body:${input.bodySha256}`,
  ]);
}

export interface DmWrapRef {
  recipientAccountId: string;
  recipientDeviceId: string;
}

export interface DmWrapMaterial extends DmWrapRef {
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
}

/** SHA-256 of one wrap. Readers check their wrap against this list. */
export function commitWrap(wrap: DmWrapMaterial): string {
  return bytesToHex(
    sha256(
      hashUtf8(
        [
          wrap.recipientAccountId,
          wrap.recipientDeviceId,
          wrap.kemCiphertext,
          wrap.wrappedKey,
          wrap.wrapNonce,
        ].join('|')
      )
    )
  );
}

export function commitWraps(wraps: readonly DmWrapMaterial[]): string[] {
  return wraps.map(commitWrap).sort();
}

export function canonicalMessageBytes(input: {
  id: string;
  senderAccountId: string;
  senderDeviceId: string;
  recipientAccountId: string;
  nonce: string;
  ciphertext: string;
  wrapCommitments: readonly string[];
  /**
   * Set only for an ML-DSA-65 envelope. Legacy Ed25519 omits the row so the
   * signed bytes stay identical to the original DM v1 message.
   */
  alg?: 'ml-dsa-65';
}): Uint8Array {
  const wraps = [...input.wrapCommitments].sort().join(',');
  const rows = [
    `id:${input.id}`,
    `sender:${input.senderAccountId}`,
    `sender_device:${input.senderDeviceId}`,
    `recipient:${input.recipientAccountId}`,
    `nonce:${input.nonce}`,
    `ciphertext:${input.ciphertext}`,
    `wraps:${wraps}`,
  ];
  if (input.alg === 'ml-dsa-65') rows.push('alg:ml-dsa-65');
  return lines(DM_V1_MESSAGE_DOMAIN, rows);
}

export function canonicalAckBytes(input: {
  messageId: string;
  accountId: string;
  deviceId: string;
}): Uint8Array {
  return lines(DM_V1_ACK_DOMAIN, [
    `message_id:${input.messageId}`,
    `account:${input.accountId}`,
    `device:${input.deviceId}`,
  ]);
}

/** Wallet NEP-413 message that binds an account to a device record. */
export function canonicalAcctMessage(input: {
  accountId: string;
  deviceId: string;
  ed25519PublicKeyB64: string;
  mlKemPublicKeyB64: string;
  network: string;
  contractId: string;
  /** Present for `dm_device/backup` so a path grantee cannot swap the role. */
  role?: 'backup';
  /** Present when the record stores Argon2id parameters. */
  kdf?: { alg: 'argon2id'; m: number; t: number; p: number };
  /**
   * 64-hex SHA-256 of the companion ML-DSA-65 key. Omitted for legacy
   * devices so an existing account signature still matches byte for byte.
   */
  mldsaSha256?: string;
}): string {
  const rows = [
    DM_V1_ACCT_DOMAIN,
    'v:1',
    `account:${input.accountId}`,
    `device:${input.deviceId}`,
    `network:${input.network}`,
    `contract:${input.contractId}`,
    `ed25519:${input.ed25519PublicKeyB64}`,
    `ml_kem1024:${input.mlKemPublicKeyB64}`,
  ];
  if (input.mldsaSha256) rows.push(`mldsa_sha256:${input.mldsaSha256}`);
  if (input.role) rows.push(`role:${input.role}`);
  if (input.kdf) {
    rows.push(
      `kdf:${input.kdf.alg}:${input.kdf.m}:${input.kdf.t}:${input.kdf.p}`
    );
  }
  return rows.join('\n');
}

export function dmAcctRecipient(network: string, contractId: string): string {
  return `${DM_V1_DOMAIN}:${network}:${contractId}`;
}

export function parseDmAcctRecipient(
  recipient: string
): { network: 'mainnet' | 'testnet'; contractId: string } | null {
  const prefix = `${DM_V1_DOMAIN}:`;
  if (!recipient.startsWith(prefix)) return null;
  const rest = recipient.slice(prefix.length);
  const split = rest.indexOf(':');
  if (split <= 0 || split === rest.length - 1) return null;
  const network = rest.slice(0, split);
  const contractId = rest.slice(split + 1);
  if (network !== 'mainnet' && network !== 'testnet') return null;
  if (!/^[a-z0-9._-]+$/.test(contractId)) return null;
  return { network, contractId };
}

export function randomMessageId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

export function decodeHex(value: string): Uint8Array | null {
  if (!/^[0-9a-f]+$/.test(value) || value.length % 2 !== 0) return null;
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export { bytesToHex };
