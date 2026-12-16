import { createHash } from 'crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import nacl from 'tweetnacl';
import { base58Encode } from '@onsocial/sdk/advanced';

export const TICKET_PASS_LIVE_PREFIX = 'os2';
export const TICKET_PASS_LIVE_PQ_PREFIX = 'os3';
export const TICKET_PASS_LIVE_RECIPIENT = 'onsocial.ticket.pass';
export const TICKET_PASS_PRESENT_PREFIX = 'os4';

const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
const ML_DSA_65_SIGNATURE_BYTES = 3309;

export interface TicketPassLivePayload {
  format: typeof TICKET_PASS_LIVE_PREFIX | typeof TICKET_PASS_LIVE_PQ_PREFIX;
  collectionId: string;
  tokenId: string;
  expMs: number;
  publicKeyB64u: string;
  nonceB64u: string;
  signatureB64u: string;
}

function encodeU32(value: number): Uint8Array {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return new Uint8Array(buffer);
}

function encodeString(value: string): Uint8Array {
  const bytes = Buffer.from(value, 'utf8');
  const len = encodeU32(bytes.length);
  const out = new Uint8Array(len.length + bytes.length);
  out.set(len);
  out.set(bytes, len.length);
  return out;
}

function encodeOptionalString(value: string | null): Uint8Array {
  if (value == null) return new Uint8Array([0]);
  const encoded = encodeString(value);
  const out = new Uint8Array(1 + encoded.length);
  out[0] = 1;
  out.set(encoded, 1);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function hashNep413Payload(input: {
  message: string;
  nonce: Uint8Array;
  recipient: string;
}): Uint8Array {
  const prefix = encodeU32(2 ** 31 + 413);
  const payload = concatBytes([
    encodeString(input.message),
    input.nonce,
    encodeString(input.recipient),
    encodeOptionalString(null),
  ]);
  return new Uint8Array(
    createHash('sha256')
      .update(Buffer.from(concatBytes([prefix, payload])))
      .digest()
  );
}

function base64ToBytes(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, 'base64'));
}

function base64UrlToBytes(value: string): Uint8Array {
  const pad = value.length % 4 === 0 ? 0 : 4 - (value.length % 4);
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(pad);
  return base64ToBytes(b64);
}

function buildTicketPassLiveMessage(input: {
  collectionId: string;
  tokenId: string;
  expMs: number;
}): string {
  return `os-pass|${input.collectionId}|${input.tokenId}|${input.expMs}`;
}

export function parseTicketPassLivePayload(
  raw: string
): TicketPassLivePayload | null {
  const value = raw.trim();
  let format: TicketPassLivePayload['format'] | null = null;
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

export function isTicketPassLiveFresh(
  expMs: number,
  nowMs: number = Date.now()
): boolean {
  return Number.isFinite(expMs) && expMs > nowMs;
}

export function verifyTicketPassLivePayload(
  signedPayload: string,
  nowMs: number = Date.now()
): { ok: true; payload: TicketPassLivePayload } | { ok: false; error: string } {
  const payload = parseTicketPassLivePayload(signedPayload);
  if (!payload) {
    return { ok: false, error: 'invalid_payload' };
  }
  if (!isTicketPassLiveFresh(payload.expMs, nowMs)) {
    return { ok: false, error: 'expired' };
  }

  let publicKeyRaw: Uint8Array;
  let nonce: Uint8Array;
  let signature: Uint8Array;
  try {
    publicKeyRaw = base64UrlToBytes(payload.publicKeyB64u);
    nonce = base64UrlToBytes(payload.nonceB64u);
    signature = base64UrlToBytes(payload.signatureB64u);
  } catch {
    return { ok: false, error: 'damaged' };
  }
  if (nonce.length !== 32) return { ok: false, error: 'damaged' };

  const message = buildTicketPassLiveMessage(payload);
  const digest = hashNep413Payload({
    message,
    nonce,
    recipient: TICKET_PASS_LIVE_RECIPIENT,
  });

  if (payload.format === TICKET_PASS_LIVE_PREFIX) {
    if (publicKeyRaw.length !== 32 || signature.length !== 64) {
      return { ok: false, error: 'damaged' };
    }
    const valid = nacl.sign.detached.verify(digest, signature, publicKeyRaw);
    if (!valid) return { ok: false, error: 'invalid_signature' };
    return { ok: true, payload };
  }

  if (
    publicKeyRaw.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    signature.length !== ML_DSA_65_SIGNATURE_BYTES
  ) {
    return { ok: false, error: 'damaged' };
  }
  let valid = false;
  try {
    valid = ml_dsa65.verify(signature, digest, publicKeyRaw);
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, error: 'invalid_signature' };
  return { ok: true, payload };
}

export function nearPublicKeyFromTicketPayload(
  payload: TicketPassLivePayload
): string {
  const raw = base64UrlToBytes(payload.publicKeyB64u);
  if (payload.format === TICKET_PASS_LIVE_PREFIX) {
    return `ed25519:${base58Encode(raw)}`;
  }
  return `ml-dsa-65:${base58Encode(raw)}`;
}

export function encodeTicketPassPresentQr(passId: string): string {
  const id = passId.trim();
  if (!id || id.includes('|')) return '';
  return `${TICKET_PASS_PRESENT_PREFIX}|${id}`;
}

export function parseTicketPassPresentScan(
  raw: string
): { passId: string } | null {
  const value = raw.trim();
  if (!value.startsWith(`${TICKET_PASS_PRESENT_PREFIX}|`)) return null;
  const passId = value.slice(TICKET_PASS_PRESENT_PREFIX.length + 1).trim();
  if (!passId || passId.includes('|') || passId.length > 128) return null;
  return { passId };
}
