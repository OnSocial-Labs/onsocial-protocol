// DM v1 cryptography.
// Message bodies use XSalsa20-Poly1305 secretbox.
// Wrap keys are HKDF-SHA-256 over a standalone ML-KEM-1024 shared secret.
// Device HTTP authentication and acks stay Ed25519.
// Message signatures are Ed25519, or ML-DSA-65 when the local device holds
// a companion key. A legacy device (no companion key) still signs Ed25519.
// Account binding is a wallet NEP-413 signature (ed25519 or ml-dsa-65).
// The device record's mldsa field stays null. The public key lives at
// dm_device_pq/<id> and is bound by mldsa_sha256.

import { xsalsa20poly1305 } from '@noble/ciphers/salsa';
import { ed25519 } from '@noble/curves/ed25519';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { ml_kem1024 } from '@noble/post-quantum/ml-kem.js';
import { concatBytes } from './bytes.js';
import {
  DM_V1_WRAP_DOMAIN,
  ED25519_PUBLIC_KEY_BYTES,
  ED25519_SECRET_KEY_BYTES,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  ML_KEM_1024_CIPHERTEXT_BYTES,
  ML_KEM_1024_PUBLIC_KEY_BYTES,
  ML_KEM_1024_SHARED_SECRET_BYTES,
  NEP413_NONCE_BYTES,
  SECRETBOX_KEY_BYTES,
  SECRETBOX_NONCE_BYTES,
} from './domain.js';

const NEP413_MAGIC = 2 ** 31 + 413;

export interface DmDeviceKeys {
  id: string;
  ed25519PublicKey: Uint8Array;
  ed25519SecretKey: Uint8Array;
  mlKemPublicKey: Uint8Array;
  mlKemSecretKey: Uint8Array;
  /** Set on a new companion-key device. Absent on a legacy local device. */
  mldsaPublicKey?: Uint8Array;
  mldsaSecretKey?: Uint8Array;
}

export function generateDmDevice(): DmDeviceKeys {
  const { secretKey, publicKey } = ed25519.keygen();
  const kem = ml_kem1024.keygen();
  if (
    publicKey.length !== ED25519_PUBLIC_KEY_BYTES ||
    secretKey.length !== ED25519_SECRET_KEY_BYTES ||
    kem.publicKey.length !== ML_KEM_1024_PUBLIC_KEY_BYTES ||
    kem.secretKey.length !== 3168
  ) {
    throw new Error('DM device keygen returned unexpected lengths');
  }
  return {
    id: hexId(publicKey),
    ed25519PublicKey: publicKey,
    ed25519SecretKey: secretKey,
    mlKemPublicKey: kem.publicKey,
    mlKemSecretKey: kem.secretKey,
  };
}

function hexId(bytes: Uint8Array): string {
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function signEd25519(
  message: Uint8Array,
  secretKey: Uint8Array
): Uint8Array {
  if (secretKey.length !== ED25519_SECRET_KEY_BYTES) {
    throw new Error('Ed25519 secret key must be 32 bytes');
  }
  const signature = ed25519.sign(message, secretKey);
  if (signature.length !== ED25519_SIGNATURE_BYTES) {
    throw new Error('Ed25519 signature must be 64 bytes');
  }
  return signature;
}

export function verifyEd25519(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array
): boolean {
  if (
    signature.length !== ED25519_SIGNATURE_BYTES ||
    publicKey.length !== ED25519_PUBLIC_KEY_BYTES
  ) {
    return false;
  }
  try {
    return ed25519.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function generateMlDsa65Keypair(): {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
} {
  const key = ml_dsa65.keygen();
  if (
    key.publicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    key.secretKey.length !== ML_DSA_65_SECRET_KEY_BYTES
  ) {
    throw new Error('ML-DSA-65 keygen returned unexpected lengths');
  }
  return { publicKey: key.publicKey, secretKey: key.secretKey };
}

/** New device id plus an ML-DSA-65 companion key. Does not modify `device`. */
export function generateDmPqDevice(): DmDeviceKeys {
  const device = generateDmDevice();
  const pq = generateMlDsa65Keypair();
  return {
    ...device,
    mldsaPublicKey: pq.publicKey,
    mldsaSecretKey: pq.secretKey,
  };
}

export function signMlDsa65(
  message: Uint8Array,
  secretKey: Uint8Array
): Uint8Array {
  const signature = ml_dsa65.sign(message, secretKey);
  if (signature.length !== ML_DSA_65_SIGNATURE_BYTES) {
    throw new Error('ML-DSA-65 signature must be 3309 bytes');
  }
  return signature;
}

export function verifyMlDsa65(
  signature: Uint8Array,
  message: Uint8Array,
  publicKey: Uint8Array
): boolean {
  if (
    signature.length !== ML_DSA_65_SIGNATURE_BYTES ||
    publicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES
  ) {
    return false;
  }
  try {
    return ml_dsa65.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

export function secretboxSeal(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array
): Uint8Array {
  if (key.length !== SECRETBOX_KEY_BYTES) {
    throw new Error('secretbox key must be 32 bytes');
  }
  if (nonce.length !== SECRETBOX_NONCE_BYTES) {
    throw new Error('secretbox nonce must be 24 bytes');
  }
  return xsalsa20poly1305(key, nonce).encrypt(plaintext);
}

export function secretboxOpen(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertext: Uint8Array
): Uint8Array {
  if (key.length !== SECRETBOX_KEY_BYTES) {
    throw new Error('secretbox key must be 32 bytes');
  }
  if (nonce.length !== SECRETBOX_NONCE_BYTES) {
    throw new Error('secretbox nonce must be 24 bytes');
  }
  return xsalsa20poly1305(key, nonce).decrypt(ciphertext);
}

export function encapsulateWrap(recipientMlKemPublicKey: Uint8Array): {
  kemCiphertext: Uint8Array;
  sharedSecret: Uint8Array;
} {
  if (recipientMlKemPublicKey.length !== ML_KEM_1024_PUBLIC_KEY_BYTES) {
    throw new Error('ML-KEM-1024 public key must be 1568 bytes');
  }
  const { cipherText, sharedSecret } = ml_kem1024.encapsulate(
    recipientMlKemPublicKey
  );
  if (
    cipherText.length !== ML_KEM_1024_CIPHERTEXT_BYTES ||
    sharedSecret.length !== ML_KEM_1024_SHARED_SECRET_BYTES
  ) {
    throw new Error('ML-KEM-1024 encapsulation returned unexpected lengths');
  }
  return { kemCiphertext: cipherText, sharedSecret };
}

export function decapsulateWrap(
  kemCiphertext: Uint8Array,
  mlKemSecretKey: Uint8Array
): Uint8Array {
  if (kemCiphertext.length !== ML_KEM_1024_CIPHERTEXT_BYTES) {
    throw new Error('ML-KEM-1024 ciphertext must be 1568 bytes');
  }
  return ml_kem1024.decapsulate(kemCiphertext, mlKemSecretKey);
}

/** HKDF-SHA-256(shared secret, salt = SHA-256(kem ciphertext), info = wrap domain). */
export function deriveWrapKey(
  sharedSecret: Uint8Array,
  kemCiphertext: Uint8Array
): Uint8Array {
  const salt = sha256(kemCiphertext);
  return hkdf(
    sha256,
    sharedSecret,
    salt,
    utf8ToBytes(DM_V1_WRAP_DOMAIN),
    SECRETBOX_KEY_BYTES
  );
}

export function randomSecretboxKey(): Uint8Array {
  return randomBytes(SECRETBOX_KEY_BYTES);
}

export function randomSecretboxNonce(): Uint8Array {
  return randomBytes(SECRETBOX_NONCE_BYTES);
}

function encodeU32(value: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
}

function encodeString(value: string): Uint8Array {
  const bytes = utf8ToBytes(value);
  return concatBytes([encodeU32(bytes.length), bytes]);
}

/**
 * SHA-256 of the NEP-413 payload. Matches the gateway wallet-login hash:
 * magic || message || nonce || recipient || optional callback URL.
 * A missing callback is a single zero byte. A present callback is `1` plus
 * the borsh string.
 */
export function nep413Hash(
  message: string,
  nonce: Uint8Array,
  recipient: string,
  callbackUrl?: string | null
): Uint8Array {
  if (nonce.length !== NEP413_NONCE_BYTES) {
    throw new Error('NEP-413 nonce must be 32 bytes');
  }
  const callback =
    callbackUrl == null
      ? new Uint8Array([0])
      : concatBytes([new Uint8Array([1]), encodeString(callbackUrl)]);
  return sha256(
    concatBytes([
      encodeU32(NEP413_MAGIC),
      encodeString(message),
      nonce,
      encodeString(recipient),
      callback,
    ])
  );
}

export function signNep413(input: {
  secretKey: Uint8Array;
  message: string;
  nonce: Uint8Array;
  recipient: string;
  callbackUrl?: string | null;
}): Uint8Array {
  return signEd25519(
    nep413Hash(input.message, input.nonce, input.recipient, input.callbackUrl),
    input.secretKey
  );
}

export function verifyNep413(input: {
  publicKey: Uint8Array;
  message: string;
  nonce: Uint8Array;
  recipient: string;
  signature: Uint8Array;
  callbackUrl?: string | null;
}): boolean {
  try {
    const hash = nep413Hash(
      input.message,
      input.nonce,
      input.recipient,
      input.callbackUrl
    );
    if (
      input.publicKey.length === ED25519_PUBLIC_KEY_BYTES &&
      input.signature.length === ED25519_SIGNATURE_BYTES
    ) {
      return verifyEd25519(input.signature, hash, input.publicKey);
    }
    if (
      input.publicKey.length === ML_DSA_65_PUBLIC_KEY_BYTES &&
      input.signature.length === ML_DSA_65_SIGNATURE_BYTES
    ) {
      return ml_dsa65.verify(input.signature, hash, input.publicKey);
    }
    return false;
  } catch {
    return false;
  }
}
