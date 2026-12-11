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
  verifyEd25519,
  type DmDeviceKeys,
} from './crypto.js';
import {
  DM_V1_MAX_PLAINTEXT_BYTES,
  DM_V1_MAX_WRAPS,
  DM_V1_MESSAGE_DOMAIN,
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
  const message = canonicalMessageBytes({
    id: input.id,
    senderAccountId: input.senderAccountId,
    senderDeviceId: input.sender.id,
    recipientAccountId: input.recipientAccountId,
    nonce: nonceB64,
    ciphertext: ciphertextB64,
    wrapCommitments: wrapHashes,
  });
  const signature = signEd25519(message, input.sender.ed25519SecretKey);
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

export function openDmMessage(input: {
  envelope: {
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
  reader: DmDeviceKeys;
  senderEd25519PublicKey: Uint8Array;
}): Uint8Array {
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
  if (bytesToHex(input.senderEd25519PublicKey) !== envelope.senderDeviceId) {
    throw new DmCryptoError(
      'SENDER_KEY_MISMATCH',
      'Sender key does not match the device id'
    );
  }
  const message = canonicalMessageBytes({
    id: envelope.id,
    senderAccountId: envelope.senderAccountId,
    senderDeviceId: envelope.senderDeviceId,
    recipientAccountId: envelope.recipientAccountId,
    nonce: envelope.nonce,
    ciphertext: envelope.ciphertext,
    wrapCommitments: envelope.wrapHashes,
  });
  if (!verifyEd25519(signature, message, input.senderEd25519PublicKey)) {
    throw new DmCryptoError(
      'BAD_SIGNATURE',
      'Message signature does not verify'
    );
  }
  const kemCiphertext = base64ToBytes(wrap.kemCiphertext);
  const wrappedKey = base64ToBytes(wrap.wrappedKey);
  const wrapNonce = base64ToBytes(wrap.wrapNonce);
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
    return secretboxOpen(messageKey, nonce, ciphertext);
  } catch (error) {
    if (error instanceof DmCryptoError) throw error;
    throw new DmCryptoError('DECRYPT_FAILED', 'Message could not be opened');
  }
}

export function openDmText(input: Parameters<typeof openDmMessage>[0]): string {
  return bytesToUtf8(openDmMessage(input));
}
