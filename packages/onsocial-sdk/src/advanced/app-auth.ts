// execute_app proof. The contract hashes these exact request bytes.

import type { SignerFn } from './session-key.js';

export const EXECUTE_APP_DOMAIN = 'onsocial:execute_app:v1';

/** Default proof lifetime: 15 minutes, in nanoseconds. */
export const APP_AUTH_TTL_NS = 15n * 60n * 1_000_000_000n;

export interface AppAuth {
  public_key: string;
  signature: string;
  nonce: number;
  app_id: string;
  /** Block timestamp in nanoseconds, as a decimal string (`U64`). */
  expires_at: string;
}

/** `nowMs` (milliseconds) converted to nanoseconds, plus the 15-minute ttl. */
export function defaultAppAuthExpiresAt(nowMs = Date.now()): string {
  return (BigInt(nowMs) * 1_000_000n + APP_AUTH_TTL_NS).toString();
}

/** `max(now, lastUsed + 1)` so two calls in the same millisecond stay ordered. */
export function nextAppAuthNonce(lastUsed: number, now = Date.now()): number {
  return Math.max(now, lastUsed + 1);
}

export function appIdFromGrantPath(
  path: string | undefined
): string | undefined {
  if (!path) return undefined;
  const trimmed = path.endsWith('/') ? path.slice(0, -1) : path;
  const parts = trimmed.split('/');
  if (parts[0] !== 'apps' || !parts[1] || parts[1].includes('..'))
    return undefined;
  return parts[1];
}

/**
 * Borsh body, same order as the contract:
 * domain, contract id, predecessor id, app id (each a length-prefixed string),
 * request sha256 (length-prefixed bytes), nonce (u64 little-endian),
 * expires_at (u64 little-endian nanoseconds).
 */
export function encodeExecuteAppMessage(input: {
  contractId: string;
  predecessorId: string;
  appId: string;
  requestSha256: Uint8Array;
  nonce: number;
  expiresAt: bigint;
}): Uint8Array {
  const parts = [
    borshString(EXECUTE_APP_DOMAIN),
    borshString(input.contractId),
    borshString(input.predecessorId),
    borshString(input.appId),
    borshBytes(input.requestSha256),
    u64le(input.nonce),
    u64leBig(input.expiresAt),
  ];
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

export async function signExecuteAppAuth(input: {
  requestJson: string;
  appId: string;
  publicKey: string;
  sign: SignerFn;
  contractId: string;
  predecessorId: string;
  nonce: number;
  /** Nanosecond `U64` string. Omitted uses `defaultAppAuthExpiresAt`. */
  expiresAt?: string;
}): Promise<{ request: string; app_auth: AppAuth }> {
  const expiresAt = input.expiresAt ?? defaultAppAuthExpiresAt();
  const requestBytes = new TextEncoder().encode(input.requestJson);
  const digest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', requestBytes)
  );
  const message = encodeExecuteAppMessage({
    contractId: input.contractId,
    predecessorId: input.predecessorId,
    appId: input.appId,
    requestSha256: digest,
    nonce: input.nonce,
    expiresAt: parseU64(expiresAt),
  });
  const signature = await input.sign(message);
  if (!(signature instanceof Uint8Array) || signature.length === 0) {
    throw new Error('app signer must return signature bytes');
  }
  return {
    request: input.requestJson,
    app_auth: {
      public_key: input.publicKey,
      signature: bytesToBase64(signature),
      nonce: input.nonce,
      app_id: input.appId,
      expires_at: expiresAt,
    },
  };
}

/** Standard base64, the wire form of NEAR `Base64VecU8`. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return btoa(binary);
}

function borshString(value: string): Uint8Array {
  return borshBytes(new TextEncoder().encode(value));
}

function borshBytes(value: Uint8Array): Uint8Array {
  const out = new Uint8Array(4 + value.length);
  new DataView(out.buffer).setUint32(0, value.length, true);
  out.set(value, 4);
  return out;
}

function u64le(value: number): Uint8Array {
  return u64leBig(BigInt(value));
}

function u64leBig(value: bigint): Uint8Array {
  if (value < 0n || value > 0xffffffffffffffffn) {
    throw new Error('u64 out of range');
  }
  const out = new Uint8Array(8);
  const view = new DataView(out.buffer);
  view.setUint32(0, Number(value & 0xffffffffn), true);
  view.setUint32(4, Number((value >> 32n) & 0xffffffffn), true);
  return out;
}

function parseU64(value: string): bigint {
  if (!/^\d+$/.test(value)) {
    throw new Error('expires_at must be a u64 string');
  }
  const parsed = BigInt(value);
  if (parsed > 0xffffffffffffffffn) {
    throw new Error('expires_at must be a u64 string');
  }
  return parsed;
}
