/**
 * Show-pass QR — NEP-413 signature from the holder's App social session key.
 * Signed once and saved on the device. Door verifies before admit.
 *
 * Formats (pipe-separated; token ids may contain `:`):
 *   os2|{collection}|{token}|{expMs}|{pkB64u}|{nonceB64u}|{sigB64u}  — ed25519 session (32 / 64 bytes)
 *   os3|…same fields…| — ml-dsa-65 session (1952 / 3309 bytes)
 */

import type { Session } from '@onsocial/sdk/advanced';
import {
  base58Encode,
  decodePrefixedKey,
  parseEd25519PublicKey,
  sessionKeyTypeFromPublicKey,
} from '@onsocial/sdk/advanced';
import {
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SIGNATURE_BYTES,
  verifyMlDsa65,
} from '@onsocial/sdk';
import {
  TICKET_PASS_SAVED_MAX_AHEAD_MS,
  ticketPassSavedTtlMs,
} from '@/features/scarces/ticket-pass-saved';
import {
  base64ToBytes,
  bytesToBase64,
  hashNep413Payload,
} from '@/lib/app-nep413';
import { accountOwnsPublicKey } from '@/lib/near-access-key';

export const TICKET_PASS_LIVE_PREFIX = 'os2';
export const TICKET_PASS_LIVE_PQ_PREFIX = 'os3';
export const TICKET_PASS_LIVE_RECIPIENT = 'onsocial.ticket.pass';

export type TicketPassLiveFormat =
  | typeof TICKET_PASS_LIVE_PREFIX
  | typeof TICKET_PASS_LIVE_PQ_PREFIX;

export interface TicketPassLivePayload {
  format: TicketPassLiveFormat;
  collectionId: string;
  tokenId: string;
  expMs: number;
  publicKeyB64u: string;
  nonceB64u: string;
  signatureB64u: string;
}

export type TicketPassLiveVerifyResult =
  | { ok: true; payload: TicketPassLivePayload }
  | { ok: false; error: string };

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlToBytes(value: string): Uint8Array {
  const pad = value.length % 4 === 0 ? 0 : 4 - (value.length % 4);
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad);
  return base64ToBytes(b64);
}

function nearPublicKeyFromRawEd25519(raw: Uint8Array): string {
  return `ed25519:${base58Encode(raw)}`;
}

function nearPublicKeyFromRawMlDsa(raw: Uint8Array): string {
  return `ml-dsa-65:${base58Encode(raw)}`;
}

export function isTicketPassLiveCode(raw: string): boolean {
  const value = raw.trim();
  return (
    value.startsWith(`${TICKET_PASS_LIVE_PREFIX}|`) ||
    value.startsWith(`${TICKET_PASS_LIVE_PQ_PREFIX}|`)
  );
}

export function buildTicketPassLiveMessage(input: {
  collectionId: string;
  tokenId: string;
  expMs: number;
}): string {
  return `os-pass|${input.collectionId}|${input.tokenId}|${input.expMs}`;
}

export function encodeTicketPassLivePayload(
  payload: TicketPassLivePayload
): string | null {
  const collection = payload.collectionId.trim();
  const token = payload.tokenId.trim();
  if (!collection || !token) return null;
  if (
    collection.includes('|') ||
    token.includes('|') ||
    collection.includes('\n') ||
    token.includes('\n')
  ) {
    return null;
  }
  if (!Number.isFinite(payload.expMs) || payload.expMs <= 0) return null;
  if (!payload.publicKeyB64u || !payload.nonceB64u || !payload.signatureB64u) {
    return null;
  }
  const prefix =
    payload.format === TICKET_PASS_LIVE_PQ_PREFIX
      ? TICKET_PASS_LIVE_PQ_PREFIX
      : TICKET_PASS_LIVE_PREFIX;
  return [
    prefix,
    collection,
    token,
    String(Math.floor(payload.expMs)),
    payload.publicKeyB64u,
    payload.nonceB64u,
    payload.signatureB64u,
  ].join('|');
}

export function parseTicketPassLivePayload(
  raw: string,
  expectedCollectionId?: string | null
): TicketPassLivePayload | null {
  const value = raw.trim();
  let format: TicketPassLiveFormat | null = null;
  if (value.startsWith(`${TICKET_PASS_LIVE_PREFIX}|`)) {
    format = TICKET_PASS_LIVE_PREFIX;
  } else if (value.startsWith(`${TICKET_PASS_LIVE_PQ_PREFIX}|`)) {
    format = TICKET_PASS_LIVE_PQ_PREFIX;
  } else {
    return null;
  }
  const parts = value.split('|');
  if (parts.length !== 7) return null;
  const [
    ,
    collectionId,
    tokenId,
    expRaw,
    publicKeyB64u,
    nonceB64u,
    signatureB64u,
  ] = parts;
  const collection = (collectionId ?? '').trim();
  const token = (tokenId ?? '').trim();
  const expMs = Number(expRaw);
  if (!collection || !token) return null;
  if (!Number.isFinite(expMs) || expMs <= 0) return null;
  if (!publicKeyB64u?.trim() || !nonceB64u?.trim() || !signatureB64u?.trim()) {
    return null;
  }
  if (!token.startsWith(`${collection}:`)) return null;
  if (
    expectedCollectionId?.trim() &&
    collection !== expectedCollectionId.trim()
  ) {
    return null;
  }
  return {
    format,
    collectionId: collection,
    tokenId: token,
    expMs: Math.floor(expMs),
    publicKeyB64u: publicKeyB64u.trim(),
    nonceB64u: nonceB64u.trim(),
    signatureB64u: signatureB64u.trim(),
  };
}

/** True when this saved code was signed by the current App session key. */
export function ticketPassLiveMatchesSessionKey(
  raw: string,
  nearPublicKey: string
): boolean {
  const payload = parseTicketPassLivePayload(raw);
  if (!payload || !nearPublicKey.trim()) return false;
  const sessionType = sessionKeyTypeFromPublicKey(nearPublicKey);
  if (sessionType === 'ed25519' && payload.format === TICKET_PASS_LIVE_PREFIX) {
    try {
      const publicKeyRaw = parseEd25519PublicKey(nearPublicKey);
      return bytesToBase64Url(publicKeyRaw) === payload.publicKeyB64u;
    } catch {
      return false;
    }
  }
  if (
    sessionType === 'ml-dsa-65' &&
    payload.format === TICKET_PASS_LIVE_PQ_PREFIX
  ) {
    try {
      const { bytes } = decodePrefixedKey(nearPublicKey);
      return bytesToBase64Url(bytes) === payload.publicKeyB64u;
    } catch {
      return false;
    }
  }
  return false;
}

export function isTicketPassLiveFresh(
  expMs: number,
  nowMs: number = Date.now()
): boolean {
  if (!Number.isFinite(expMs)) return false;
  if (expMs <= nowMs) return false;
  if (expMs > nowMs + TICKET_PASS_SAVED_MAX_AHEAD_MS) return false;
  return true;
}

async function verifyEd25519(
  publicKeyRaw: Uint8Array,
  signature: Uint8Array,
  messageHash: Uint8Array
): Promise<boolean> {
  if (publicKeyRaw.length !== 32 || signature.length !== 64) return false;
  const pub = new Uint8Array(publicKeyRaw.byteLength);
  pub.set(publicKeyRaw);
  const sig = new Uint8Array(signature.byteLength);
  sig.set(signature);
  const msg = new Uint8Array(messageHash.byteLength);
  msg.set(messageHash);
  const key = await crypto.subtle.importKey(
    'raw',
    pub,
    { name: 'Ed25519' },
    false,
    ['verify']
  );
  return crypto.subtle.verify({ name: 'Ed25519' }, key, sig, msg);
}

/** Silent sign with the holder's App social session key (ed25519 or ml-dsa-65). */
export async function signTicketPassLive(input: {
  session: Session;
  collectionId: string;
  tokenId: string;
  nowMs?: number;
  ttlMs?: number;
}): Promise<string | null> {
  const collectionId = input.collectionId.trim();
  const tokenId = input.tokenId.trim();
  if (!collectionId || !tokenId) return null;
  if (collectionId.includes('|') || tokenId.includes('|')) return null;

  const keyType = sessionKeyTypeFromPublicKey(input.session.key.publicKey);
  if (keyType !== 'ed25519' && keyType !== 'ml-dsa-65') return null;

  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = input.ttlMs ?? ticketPassSavedTtlMs({ nowMs });
  const expMs = nowMs + ttlMs;
  const nonce = new Uint8Array(32);
  crypto.getRandomValues(nonce);
  const message = buildTicketPassLiveMessage({
    collectionId,
    tokenId,
    expMs,
  });
  const digest = await hashNep413Payload({
    message,
    nonce,
    recipient: TICKET_PASS_LIVE_RECIPIENT,
  });
  const signature = await input.session.key.sign(digest);

  let format: TicketPassLiveFormat;
  let publicKeyRaw: Uint8Array;
  try {
    if (keyType === 'ed25519') {
      format = TICKET_PASS_LIVE_PREFIX;
      publicKeyRaw = parseEd25519PublicKey(input.session.key.publicKey);
      if (signature.length !== 64) return null;
    } else {
      format = TICKET_PASS_LIVE_PQ_PREFIX;
      publicKeyRaw = decodePrefixedKey(input.session.key.publicKey).bytes;
      if (
        publicKeyRaw.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
        signature.length !== ML_DSA_65_SIGNATURE_BYTES
      ) {
        return null;
      }
    }
  } catch {
    return null;
  }

  return encodeTicketPassLivePayload({
    format,
    collectionId,
    tokenId,
    expMs,
    publicKeyB64u: bytesToBase64Url(publicKeyRaw),
    nonceB64u: bytesToBase64Url(nonce),
    signatureB64u: bytesToBase64Url(signature),
  });
}

/**
 * Cryptographic + freshness checks for a scanned live pass.
 * Caller still loads on-chain token status and compares owner.
 */
export async function verifyTicketPassLiveCrypto(
  raw: string,
  expectedCollectionId?: string | null,
  nowMs: number = Date.now()
): Promise<TicketPassLiveVerifyResult> {
  const payload = parseTicketPassLivePayload(raw, expectedCollectionId);
  if (!payload) {
    return { ok: false, error: 'That code is not a Show pass.' };
  }
  if (!isTicketPassLiveFresh(payload.expMs, nowMs)) {
    return {
      ok: false,
      error:
        'Pass code expired. Ask the guest to open Show pass and save it again.',
    };
  }

  let publicKeyRaw: Uint8Array;
  let nonce: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKeyRaw = base64UrlToBytes(payload.publicKeyB64u);
    nonce = base64UrlToBytes(payload.nonceB64u);
    signature = base64UrlToBytes(payload.signatureB64u);
  } catch {
    return { ok: false, error: 'Pass code is damaged.' };
  }
  if (nonce.length !== 32) {
    return { ok: false, error: 'Pass code is damaged.' };
  }

  const message = buildTicketPassLiveMessage(payload);
  const digest = await hashNep413Payload({
    message,
    nonce,
    recipient: TICKET_PASS_LIVE_RECIPIENT,
  });

  let valid = false;
  if (payload.format === TICKET_PASS_LIVE_PREFIX) {
    if (publicKeyRaw.length !== 32 || signature.length !== 64) {
      return { ok: false, error: 'Pass code is damaged.' };
    }
    valid = await verifyEd25519(publicKeyRaw, signature, digest);
  } else {
    if (
      publicKeyRaw.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
      signature.length !== ML_DSA_65_SIGNATURE_BYTES
    ) {
      return { ok: false, error: 'Pass code is damaged.' };
    }
    valid = verifyMlDsa65(signature, digest, publicKeyRaw);
  }

  if (!valid) {
    return { ok: false, error: 'Pass signature is invalid.' };
  }

  return { ok: true, payload };
}

/** Confirm the signing key is on the token owner's account. */
export async function verifyTicketPassLiveOwnerKey(
  ownerId: string,
  payload: Pick<TicketPassLivePayload, 'format' | 'publicKeyB64u'>
): Promise<boolean> {
  let publicKeyRaw: Uint8Array;
  try {
    publicKeyRaw = base64UrlToBytes(payload.publicKeyB64u);
  } catch {
    return false;
  }

  let nearKey: string;
  if (payload.format === TICKET_PASS_LIVE_PREFIX) {
    if (publicKeyRaw.length !== 32) return false;
    nearKey = nearPublicKeyFromRawEd25519(publicKeyRaw);
  } else {
    if (publicKeyRaw.length !== ML_DSA_65_PUBLIC_KEY_BYTES) return false;
    nearKey = nearPublicKeyFromRawMlDsa(publicKeyRaw);
  }
  return accountOwnsPublicKey(ownerId, nearKey);
}