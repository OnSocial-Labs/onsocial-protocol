// Seal and open one text message for a set of device wraps.

import {
  base64ToBytes,
  bytesToBase64,
  bytesToUtf8,
  utf8ToBytes,
} from './bytes.js';
import {
  decapsulateWrap,
  deriveWrapKey,
  encapsulateWrap,
  randomSecretboxKey,
  randomSecretboxNonce,
  secretboxOpen,
  secretboxSeal,
  signEd25519,
  signMlDsa65,
  verifyEd25519,
  verifyMlDsa65,
  type DmDeviceKeys,
} from './crypto.js';
import {
  DM_V1_MAX_PLAINTEXT_BYTES,
  DM_V1_MAX_WRAPS,
  DM_V1_MESSAGE_DOMAIN,
  ED25519_PUBLIC_KEY_BYTES,
  ED25519_SIGNATURE_BYTES,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  bytesToHex,
  canonicalMessageBytes,
  commitWrap,
  commitWraps,
  type DmWrapRef,
} from './domain.js';

export interface DmPublicDevice {
  accountId: string;
  deviceId: string;
  ed25519PublicKey: Uint8Array;
  mlKemPublicKey: Uint8Array;
}

export interface DmWrapWire extends DmWrapRef {
  kemCiphertext: string;
  wrappedKey: string;
  wrapNonce: string;
}

export interface DmCipherEnvelope {
  id: string;
  senderAccountId: string;
  senderDeviceId: string;
  recipientAccountId: string;
  ciphertext: string;
  nonce: string;
  signature: string;
  signatureDomain: typeof DM_V1_MESSAGE_DOMAIN;
  wraps: DmWrapWire[];
  wrapHashes: string[];
}

export class DmCryptoError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'DmCryptoError';
    this.code = code;
  }
}

function companionSigner(
  sender: DmDeviceKeys
): { publicKey: Uint8Array; secretKey: Uint8Array } | null {
  if (sender.mldsaPublicKey == null && sender.mldsaSecretKey == null) {
    return null;
  }
  if (
    !sender.mldsaPublicKey ||
    !sender.mldsaSecretKey ||
    sender.mldsaPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    sender.mldsaSecretKey.length !== ML_DSA_65_SECRET_KEY_BYTES
  ) {
    throw new DmCryptoError(
      'PQ_KEY_INVALID',
      'ML-DSA-65 device key is invalid'
    );
  }
  return {
    publicKey: sender.mldsaPublicKey,
    secretKey: sender.mldsaSecretKey,
  };
}

function asPlaintext(plaintext: string | Uint8Array): Uint8Array {
  const bytes =
    typeof plaintext === 'string' ? utf8ToBytes(plaintext) : plaintext;
  if (bytes.length > DM_V1_MAX_PLAINTEXT_BYTES) {
    throw new DmCryptoError(
      'PLAINTEXT_TOO_LARGE',
      'DM v1 text messages must fit in the mailbox ciphertext cap'
    );
  }
  return bytes;
}

function publicFromKeys(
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

export function sealDmMessage(input: {
  id: string;
  sender: DmDeviceKeys;
  senderAccountId: string;
  recipientAccountId: string;
  recipientDevices: readonly DmPublicDevice[];
  copyDevices?: readonly DmPublicDevice[];
  plaintext: string | Uint8Array;
}): DmCipherEnvelope {
  if (input.senderAccountId === input.recipientAccountId) {
    throw new DmCryptoError('SELF_MESSAGE', 'Choose a different recipient');
  }
  if (input.recipientDevices.length === 0) {
    throw new DmCryptoError(
      'NO_RECIPIENT_DEVICE',
      'A recipient device is required'
    );
  }
  const plaintext = asPlaintext(input.plaintext);
  const targets = new Map<string, DmPublicDevice>();
  const add = (device: DmPublicDevice) => {
    targets.set(`${device.accountId}:${device.deviceId}`, device);
  };
  add(publicFromKeys(input.senderAccountId, input.sender));
  for (const device of input.copyDevices ?? []) add(device);
  for (const device of input.recipientDevices) {
    if (device.accountId !== input.recipientAccountId) {
      throw new DmCryptoError(
        'WRAP_ACCOUNT',
        'Recipient wraps must use the recipient account'
      );
    }
    add(device);
  }
  if (targets.size > DM_V1_MAX_WRAPS) {
    throw new DmCryptoError('TOO_MANY_WRAPS', 'Too many device wraps');
  }

  const messageKey = randomSecretboxKey();
  const nonce = randomSecretboxNonce();
  const ciphertext = secretboxSeal(messageKey, nonce, plaintext);
  const nonceB64 = bytesToBase64(nonce);
  const ciphertextB64 = bytesToBase64(ciphertext);

  const wraps: DmWrapWire[] = [];
  for (const device of targets.values()) {
    const { kemCiphertext, sharedSecret } = encapsulateWrap(
      device.mlKemPublicKey
    );
    const wrapKey = deriveWrapKey(sharedSecret, kemCiphertext);
    const wrapNonce = randomSecretboxNonce();
    const wrappedKey = secretboxSeal(wrapKey, wrapNonce, messageKey);
    wraps.push({
      recipientAccountId: device.accountId,
      recipientDeviceId: device.deviceId,
      kemCiphertext: bytesToBase64(kemCiphertext),
      wrappedKey: bytesToBase64(wrappedKey),
      wrapNonce: bytesToBase64(wrapNonce),
    });
  }

  const wrapHashes = commitWraps(wraps);
  const pq = companionSigner(input.sender);
  const message = canonicalMessageBytes({
    id: input.id,
    senderAccountId: input.senderAccountId,
    senderDeviceId: input.sender.id,
    recipientAccountId: input.recipientAccountId,
    nonce: nonceB64,
    ciphertext: ciphertextB64,
    wrapCommitments: wrapHashes,
    ...(pq ? { alg: 'ml-dsa-65' as const } : {}),
  });
  const signature = pq
    ? signMlDsa65(message, pq.secretKey)
    : signEd25519(message, input.sender.ed25519SecretKey);
  return {
    id: input.id,
    senderAccountId: input.senderAccountId,
    senderDeviceId: input.sender.id,
    recipientAccountId: input.recipientAccountId,
    ciphertext: ciphertextB64,
    nonce: nonceB64,
    signature: bytesToBase64(signature),
    signatureDomain: DM_V1_MESSAGE_DOMAIN,
    wraps,
    wrapHashes,
  };
}

export type DmMessageAlg = 'ed25519' | 'ml-dsa-65';

export interface DmEnvelopeFields {
  id: string;
  senderAccountId: string;
  senderDeviceId: string;
  recipientAccountId: string;
  nonce: string;
  ciphertext: string;
  wrapCommitments: readonly string[];
}

/**
 * Verify a message signature with the algorithm from the verified device
 * record. A set ML-DSA key rejects a 64-byte Ed25519 signature. A legacy
 * record (`mldsa` unset) verifies Ed25519 over the original canonical bytes.
 * Signature length never selects the algorithm.
 */
export function verifyDmEnvelopeSignature(
  input: DmEnvelopeFields & {
    signature: Uint8Array;
    alg: DmMessageAlg;
    ed25519PublicKey: Uint8Array;
    mldsaPublicKey: Uint8Array | null;
  }
): boolean {
  const fields = {
    id: input.id,
    senderAccountId: input.senderAccountId,
    senderDeviceId: input.senderDeviceId,
    recipientAccountId: input.recipientAccountId,
    nonce: input.nonce,
    ciphertext: input.ciphertext,
    wrapCommitments: input.wrapCommitments,
  };
  if (input.alg === 'ml-dsa-65') {
    if (
      !input.mldsaPublicKey ||
      input.mldsaPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
      input.signature.length !== ML_DSA_65_SIGNATURE_BYTES
    ) {
      return false;
    }
    return verifyMlDsa65(
      input.signature,
      canonicalMessageBytes({ ...fields, alg: 'ml-dsa-65' }),
      input.mldsaPublicKey
    );
  }
  if (
    input.signature.length !== ED25519_SIGNATURE_BYTES ||
    input.ed25519PublicKey.length !== ED25519_PUBLIC_KEY_BYTES
  ) {
    return false;
  }
  return verifyEd25519(
    input.signature,
    canonicalMessageBytes(fields),
    input.ed25519PublicKey
  );
}

type OpenEnvelope = {
  id: string;
  senderAccountId: string;
  senderDeviceId: string;
  recipientAccountId: string;
  ciphertext: string;
  nonce: string;
  signature: string;
  signatureDomain: string;
  wraps: readonly DmWrapWire[];
  wrapHashes: readonly string[];
};

function prepareOpen(input: { envelope: OpenEnvelope; reader: DmDeviceKeys }): {
  nonce: Uint8Array;
  ciphertext: Uint8Array;
  wrap: DmWrapWire;
  signature: Uint8Array;
} {
  const envelope = input.envelope;
  if (envelope.signatureDomain !== DM_V1_MESSAGE_DOMAIN) {
    throw new DmCryptoError(
      'DOMAIN_MISMATCH',
      'Message domain label is not DM v1'
    );
  }
  const signature = base64ToBytes(envelope.signature);
  const nonce = base64ToBytes(envelope.nonce);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  if (!signature || !nonce || !ciphertext) {
    throw new DmCryptoError(
      'MALFORMED',
      'Message envelope is not valid base64'
    );
  }
  const wrap = envelope.wraps.find(
    (item) => item.recipientDeviceId === input.reader.id
  );
  if (!wrap) {
    throw new DmCryptoError('WRAP_NOT_FOUND', 'No wrap for this device');
  }
  if (!envelope.wrapHashes.includes(commitWrap(wrap))) {
    throw new DmCryptoError('WRAP_NOT_FOUND', 'Wrap is not in the signed set');
  }
  return { nonce, ciphertext, wrap, signature };
}

function decryptWrap(input: {
  reader: DmDeviceKeys;
  wrap: DmWrapWire;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}): Uint8Array {
  const kemCiphertext = base64ToBytes(input.wrap.kemCiphertext);
  const wrappedKey = base64ToBytes(input.wrap.wrappedKey);
  const wrapNonce = base64ToBytes(input.wrap.wrapNonce);
  if (!kemCiphertext || !wrappedKey || !wrapNonce) {
    throw new DmCryptoError('MALFORMED', 'Wrap is not valid base64');
  }
  try {
    const sharedSecret = decapsulateWrap(
      kemCiphertext,
      input.reader.mlKemSecretKey
    );
    const wrapKey = deriveWrapKey(sharedSecret, kemCiphertext);
    const messageKey = secretboxOpen(wrapKey, wrapNonce, wrappedKey);
    return secretboxOpen(messageKey, input.nonce, input.ciphertext);
  } catch (error) {
    if (error instanceof DmCryptoError) throw error;
    throw new DmCryptoError('DECRYPT_FAILED', 'Message could not be opened');
  }
}

export function openDmMessage(input: {
  envelope: OpenEnvelope;
  reader: DmDeviceKeys;
  senderEd25519PublicKey: Uint8Array;
  /**
   * Companion key from the verified device record. Set only when that
   * record bound `mldsa_sha256`. Omitted for a legacy Ed25519 device.
   */
  senderMldsaPublicKey?: Uint8Array | null;
}): Uint8Array {
  const envelope = input.envelope;
  const prepared = prepareOpen(input);
  if (bytesToHex(input.senderEd25519PublicKey) !== envelope.senderDeviceId) {
    throw new DmCryptoError(
      'SENDER_KEY_MISMATCH',
      'Sender key does not match the device id'
    );
  }
  const alg: DmMessageAlg = input.senderMldsaPublicKey
    ? 'ml-dsa-65'
    : 'ed25519';
  if (
    !verifyDmEnvelopeSignature({
      id: envelope.id,
      senderAccountId: envelope.senderAccountId,
      senderDeviceId: envelope.senderDeviceId,
      recipientAccountId: envelope.recipientAccountId,
      nonce: envelope.nonce,
      ciphertext: envelope.ciphertext,
      wrapCommitments: envelope.wrapHashes,
      signature: prepared.signature,
      alg,
      ed25519PublicKey: input.senderEd25519PublicKey,
      mldsaPublicKey: input.senderMldsaPublicKey ?? null,
    })
  ) {
    throw new DmCryptoError(
      'BAD_SIGNATURE',
      'Message signature does not verify'
    );
  }
  return decryptWrap({
    reader: input.reader,
    wrap: prepared.wrap,
    nonce: prepared.nonce,
    ciphertext: prepared.ciphertext,
  });
}

/**
 * Open a wrap whose PQ sender key is gone. The Ed25519 device id is not a
 * substitute. Callers must mark the result `senderUnverified`.
 */
export function openUnverifiedDmMessage(input: {
  envelope: OpenEnvelope;
  reader: DmDeviceKeys;
}): Uint8Array {
  const prepared = prepareOpen(input);
  return decryptWrap({
    reader: input.reader,
    wrap: prepared.wrap,
    nonce: prepared.nonce,
    ciphertext: prepared.ciphertext,
  });
}

export function openDmText(input: Parameters<typeof openDmMessage>[0]): string {
  return bytesToUtf8(openDmMessage(input));
}
