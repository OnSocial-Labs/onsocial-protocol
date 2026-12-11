// Client-side encryption for DM media blobs.
// The gateway stores ciphertext only. The secretbox key never leaves the client
// except inside a sealed text message.

import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha2';
import { bytesToHex, randomBytes, utf8ToBytes } from '@noble/hashes/utils';
import { bytesToBase64, base64ToBytes } from './bytes.js';
import { secretboxOpen, secretboxSeal } from './crypto.js';
import { DmCryptoError } from './seal.js';
import {
  DM_V1_MAX_MEDIA_BYTES,
  DM_V1_MEDIA_DOMAIN,
  SECRETBOX_KEY_BYTES,
  SECRETBOX_NONCE_BYTES,
  isDmMediaContentType,
} from './domain.js';

export interface DmSealedMedia {
  /** 32-byte IKM. Keep this inside the sealed text message. */
  key: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}

export function dmMediaAuthBody(input: {
  id: string;
  contentType: string;
  nonce: string;
  sha256: string;
  byteLength: number;
}): Record<string, unknown> {
  return {
    v: 1,
    domain: DM_V1_MEDIA_DOMAIN,
    id: input.id,
    contentType: input.contentType,
    nonce: input.nonce,
    sha256: input.sha256,
    byteLength: input.byteLength,
  };
}

export function sealDmMedia(plaintext: Uint8Array): DmSealedMedia {
  if (plaintext.length === 0) {
    throw new DmCryptoError('MALFORMED', 'Media is empty');
  }
  if (plaintext.length + 16 > DM_V1_MAX_MEDIA_BYTES) {
    throw new DmCryptoError(
      'MEDIA_TOO_LARGE',
      'Encrypted media exceeds the cap'
    );
  }
  const key = randomBytes(SECRETBOX_KEY_BYTES);
  const nonce = randomBytes(SECRETBOX_NONCE_BYTES);
  const boxKey = mediaBoxKey(key, nonce);
  return {
    key,
    nonce,
    ciphertext: secretboxSeal(boxKey, nonce, plaintext),
  };
}

export function openDmMedia(sealed: {
  key: Uint8Array;
  nonce: Uint8Array;
  ciphertext: Uint8Array;
}): Uint8Array {
  if (
    sealed.key.length !== SECRETBOX_KEY_BYTES ||
    sealed.nonce.length !== SECRETBOX_NONCE_BYTES
  ) {
    throw new DmCryptoError(
      'MALFORMED',
      'Media key or nonce is the wrong length'
    );
  }
  try {
    return secretboxOpen(
      mediaBoxKey(sealed.key, sealed.nonce),
      sealed.nonce,
      sealed.ciphertext
    );
  } catch (error) {
    if (error instanceof DmCryptoError) throw error;
    throw new DmCryptoError('DECRYPT_FAILED', 'Media could not be opened');
  }
}

export function assertDmMediaContentType(contentType: string): string {
  const normalized =
    contentType.trim().toLowerCase().split(';')[0]?.trim() ?? '';
  if (!isDmMediaContentType(normalized)) {
    throw new DmCryptoError(
      'MEDIA_TYPE',
      'Media content type must be an image or video'
    );
  }
  return normalized;
}

function mediaBoxKey(key: Uint8Array, nonce: Uint8Array): Uint8Array {
  return hkdf(
    sha256,
    key,
    nonce,
    utf8ToBytes(DM_V1_MEDIA_DOMAIN),
    SECRETBOX_KEY_BYTES
  );
}

export function mediaCiphertextSha256(ciphertext: Uint8Array): string {
  return bytesToHex(sha256(ciphertext));
}

export function mediaNonceBase64(nonce: Uint8Array): string {
  return bytesToBase64(nonce);
}

export function mediaNonceBytes(nonce: string): Uint8Array {
  const bytes = base64ToBytes(nonce);
  if (!bytes || bytes.length !== SECRETBOX_NONCE_BYTES) {
    throw new DmCryptoError('MALFORMED', 'Media nonce must be 24 bytes');
  }
  return bytes;
}
