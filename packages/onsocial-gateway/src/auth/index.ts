import { createHash, randomBytes } from 'crypto';
import jwt from 'jsonwebtoken';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import nacl from 'tweetnacl';
import tweetnacl_util from 'tweetnacl-util';
const { decodeBase64 } = tweetnacl_util;
import { config } from '../config/index.js';
import { rpcQuery } from '../rpc/index.js';
import { getTierInfo } from '../tiers/index.js';
import { logger } from '../logger.js';
import type { JwtPayload } from '../types/index.js';

// ── Constants ─────────────────────────────────────────────────

/** Challenge validity window */
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

/** NEP-413 message prefix */
const AUTH_PREFIX = 'OnSocial API Auth';

/** FIPS 204 ML-DSA-65 sizes on the NEAR wire. */
const ML_DSA_65_PUBLIC_KEY_BYTES = 1952;
const ML_DSA_65_SIGNATURE_BYTES = 3309;
/**
 * Login is unauthenticated. Base58 decode is quadratic, so refuse a payload
 * longer than a real key before decoding it.
 * 32 raw bytes encode to at most 44 base58 characters.
 * 1952 raw bytes encode to at most 2667.
 * Signatures on this route are base64, not base58: 64 bytes is 88 characters
 * and 3309 bytes is 4412.
 */
const ED25519_KEY_TEXT_MAX = 60;
const ML_DSA_65_KEY_TEXT_MAX = 2700;
const ED25519_SIGNATURE_TEXT_MAX = 88;
const ML_DSA_65_SIGNATURE_TEXT_MAX = 4412;
const ML_DSA_65_PREFIX = 'ml-dsa-65:';
const ML_DSA_65_HASH_PREFIX = 'ml-dsa-65-hash:';
/** Domain tag hashed ahead of the raw public key. See NEAR `MlDsa65PubkeyV1`. */
const ML_DSA_65_PUBKEY_HASH_DOMAIN = 'near:ml-dsa-65-pubkey-hash:v1';

/** NEP-413 recipient (must match what portal passes to wallet) */
const AUTH_RECIPIENT = 'OnSocial Gateway';

// ── Challenge store ───────────────────────────────────────────

interface StoredChallenge {
  accountId: string;
  nonce: string; // base64
  message: string;
  issuedAt: string;
  expiresAt: string;
}

interface ParsedAuthMessage {
  accountId: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
  network: string;
}

interface UsedAuthMessage {
  expiresAt: string;
}

const challengeStore = new Map<string, StoredChallenge>();
const usedMessageStore = new Map<string, UsedAuthMessage>();

/** Purge expired challenges periodically */
setInterval(() => {
  const now = Date.now();
  for (const [key, challenge] of challengeStore) {
    if (Date.parse(challenge.expiresAt) < now) {
      challengeStore.delete(key);
    }
  }

  for (const [key, usedMessage] of usedMessageStore) {
    if (Date.parse(usedMessage.expiresAt) < now) {
      usedMessageStore.delete(key);
    }
  }
}, 60_000);

function authMessageKey(accountId: string, message: string): string {
  return `${accountId}:${createHash('sha256').update(message).digest('hex')}`;
}

/**
 * Generate short-lived access JWT for authenticated user.
 * Token includes tier for rate limiting without re-checking on every request.
 */
export async function generateToken(accountId: string): Promise<string> {
  const tierInfo = await getTierInfo(accountId);

  const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
    accountId,
    tier: tierInfo.tier,
    kind: 'access',
  };

  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

/** Short-lived access JWT bound to one listed community app. No refresh cookie. */
export async function generateAppToken(
  accountId: string,
  appId: string
): Promise<string> {
  const tierInfo = await getTierInfo(accountId);
  const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
    accountId,
    tier: tierInfo.tier,
    kind: 'access',
    appId,
  };
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  } as jwt.SignOptions);
}

/**
 * App-scoped refresh JWT. Lives as long as the granted `apps/<appId>/`
 * session key so graph reads do not die while writes still work.
 * Distinct `kind` so it cannot mint a viewer session via `/auth/refresh`.
 */
export const APP_REFRESH_EXPIRES_IN = '90d';

export function generateAppRefreshToken(
  accountId: string,
  appId: string
): string {
  return jwt.sign(
    {
      accountId,
      appId,
      kind: 'app_refresh',
      jti: randomBytes(16).toString('hex'),
    },
    config.refreshSecret,
    { expiresIn: APP_REFRESH_EXPIRES_IN } as jwt.SignOptions
  );
}

/**
 * Generate long-lived refresh JWT.
 * Contains only identity — tier is re-resolved on refresh.
 */
export function generateRefreshToken(accountId: string): string {
  return jwt.sign({ accountId, kind: 'refresh' }, config.refreshSecret, {
    expiresIn: config.refreshExpiresIn,
  } as jwt.SignOptions);
}

/**
 * Verify and decode a refresh token.
 * Returns the accountId or null if invalid/expired.
 */
export function verifyRefreshToken(
  token: string
): { accountId: string } | null {
  try {
    const payload = jwt.verify(token, config.refreshSecret) as {
      accountId?: string;
      kind?: string;
    };
    if (payload.kind !== 'refresh' || !payload.accountId) return null;
    return { accountId: payload.accountId };
  } catch {
    return null;
  }
}

/**
 * Verify an app-scoped refresh token. Rejects viewer refresh tokens.
 */
export function verifyAppRefreshToken(
  token: string
): { accountId: string; appId: string } | null {
  try {
    const payload = jwt.verify(token, config.refreshSecret) as {
      accountId?: string;
      appId?: string;
      kind?: string;
    };
    if (
      payload.kind !== 'app_refresh' ||
      !payload.accountId ||
      !payload.appId
    ) {
      return null;
    }
    return { accountId: payload.accountId, appId: payload.appId };
  } catch {
    return null;
  }
}

/**
 * Verify and decode access JWT token.
 */
export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, config.jwtSecret) as JwtPayload;
  } catch {
    return null;
  }
}

// ── Challenge generation ──────────────────────────────────────

export interface AuthChallenge {
  message: string;
  recipient: string;
  nonce: string; // base64
}

function buildAuthMessage(input: {
  accountId: string;
  nonce: string;
  issuedAt: string;
  expiresAt: string;
}): string {
  return [
    AUTH_PREFIX,
    `Account: ${input.accountId}`,
    `Nonce: ${input.nonce}`,
    `Issued: ${input.issuedAt}`,
    `Expires: ${input.expiresAt}`,
    `Network: ${config.nearNetwork}`,
  ].join('\n');
}

function parseAuthMessage(message: string): ParsedAuthMessage | null {
  const lines = message.split('\n');
  if (lines.length !== 6 || lines[0] !== AUTH_PREFIX) {
    return null;
  }

  const accountId = lines[1]?.replace(/^Account: /, '');
  const nonce = lines[2]?.replace(/^Nonce: /, '');
  const issuedAt = lines[3]?.replace(/^Issued: /, '');
  const expiresAt = lines[4]?.replace(/^Expires: /, '');
  const network = lines[5]?.replace(/^Network: /, '');

  if (!accountId || !nonce || !issuedAt || !expiresAt || !network) {
    return null;
  }

  return { accountId, nonce, issuedAt, expiresAt, network };
}

/**
 * Generate a server-side auth challenge for a given account.
 * The portal will pass this to wallet.signMessage().
 */
export function createAuthChallenge(accountId: string): AuthChallenge {
  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + CHALLENGE_TTL_MS).toISOString();
  const nonce = randomBytes(32).toString('base64');

  const message = buildAuthMessage({ accountId, nonce, issuedAt, expiresAt });

  const challenge: StoredChallenge = {
    accountId,
    nonce,
    message,
    issuedAt,
    expiresAt,
  };

  // Key by accountId — one active challenge per account
  challengeStore.set(accountId, challenge);

  return { message, recipient: AUTH_RECIPIENT, nonce };
}

// ── NEP-413 serialization (matches backend exactly) ───────────

function encodeU32(value: number): Uint8Array {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setUint32(0, value, true);
  return new Uint8Array(buffer);
}

function encodeString(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  const len = encodeU32(bytes.length);
  const out = new Uint8Array(len.length + bytes.length);
  out.set(len);
  out.set(bytes, len.length);
  return out;
}

function encodeOptionalString(value: string | null): Uint8Array {
  if (value == null) {
    return new Uint8Array([0]);
  }
  const encoded = encodeString(value);
  const out = new Uint8Array(1 + encoded.length);
  out[0] = 1;
  out.set(encoded, 1);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  const totalLength = parts.reduce((sum, part) => sum + part.length, 0);
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

/**
 * Serialize NEP-413 payload and SHA-256 hash it.
 * Identical to the backend's serializeNep413Payload.
 */
function serializeNep413Payload(input: {
  message: string;
  nonce: Uint8Array;
  recipient: string;
  callbackUrl: string | null;
}): Uint8Array {
  const prefix = encodeU32(2 ** 31 + 413);
  const payload = concatBytes([
    encodeString(input.message),
    input.nonce,
    encodeString(input.recipient),
    encodeOptionalString(input.callbackUrl),
  ]);

  return createHash('sha256')
    .update(Buffer.from(concatBytes([prefix, payload])))
    .digest();
}

// ── Signature verification ────────────────────────────────────

/**
 * Parse NEAR public key format
 * Format: "ed25519:<base58 or base64 encoded key>"
 */
function parsePublicKey(publicKey: string): Uint8Array | null {
  const [curve, keyData] = publicKey.split(':');

  if (curve !== 'ed25519' || !keyData) {
    return null;
  }
  if (keyData.length > ED25519_KEY_TEXT_MAX) return null;

  try {
    // Try base64 first (common wallet public-key encoding)
    const b64 = decodeBase64(keyData);
    if (b64.length === 32) return b64;
  } catch {
    // Not valid base64 — fall through to base58
  }

  try {
    // Try base58 (used by NEAR CLI / near-api-js)
    const b58 = base58Decode(keyData);
    if (b58.length === 32) return b58;
  } catch {
    // Not valid base58 either
  }

  return null;
}

/**
 * Simple base58 decoder for NEAR public keys
 */
function base58Decode(str: string): Uint8Array {
  if (str.length > ED25519_KEY_TEXT_MAX) {
    throw new Error('base58 key is too long');
  }
  const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const bytes: number[] = [];

  for (const char of str) {
    let carry = ALPHABET.indexOf(char);
    if (carry < 0) throw new Error('Invalid base58 character');

    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }

    while (carry > 0) {
      bytes.push(carry & 0xff);
      carry >>= 8;
    }
  }

  // Handle leading zeros
  for (const char of str) {
    if (char !== '1') break;
    bytes.push(0);
  }

  return new Uint8Array(bytes.reverse());
}

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = (() => {
  const map = new Int8Array(128).fill(-1);
  for (let i = 0; i < BASE58_ALPHABET.length; i++) {
    map[BASE58_ALPHABET.charCodeAt(i)] = i;
  }
  return map;
})();

/** Byte-exact base58 for 1952-byte ML-DSA keys. Ed25519 keeps `base58Decode`. */
function base58DecodeExact(value: string): Uint8Array {
  if (value.length > ML_DSA_65_KEY_TEXT_MAX) {
    throw new Error('base58 key is too long');
  }
  if (value.length === 0) return new Uint8Array(0);
  let zeros = 0;
  while (zeros < value.length && value[zeros] === '1') zeros++;
  const size = Math.ceil((value.length * 733) / 1000) + 1;
  const decoded = new Uint8Array(size);
  let length = 0;
  for (let i = zeros; i < value.length; i++) {
    const code = value.charCodeAt(i);
    let carry = code < 128 ? BASE58_MAP[code] : -1;
    if (carry < 0) throw new Error('Invalid base58 character');
    let j = 0;
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 58 * decoded[k];
      decoded[k] = carry & 0xff;
      carry >>= 8;
    }
    if (carry !== 0) throw new Error('base58 overflow');
    length = j;
  }
  let start = size - length;
  while (start < size && decoded[start] === 0) start++;
  const out = new Uint8Array(zeros + (size - start));
  out.set(decoded.subarray(start), zeros);
  return out;
}

function authKeyCurve(publicKey: string): 'ed25519' | 'ml-dsa-65' | null {
  if (publicKey.startsWith('ed25519:')) return 'ed25519';
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return null;
  if (publicKey.slice(0, colon).toLowerCase() === 'ml-dsa-65') {
    return 'ml-dsa-65';
  }
  return null;
}

function parseMlDsaPublicKey(publicKey: string): Uint8Array | null {
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return null;
  if (publicKey.slice(0, colon).toLowerCase() !== 'ml-dsa-65') return null;
  const encoded = publicKey.slice(colon + 1);
  if (encoded.length > ML_DSA_65_KEY_TEXT_MAX) return null;
  try {
    const raw = base58DecodeExact(encoded);
    if (raw.length !== ML_DSA_65_PUBLIC_KEY_BYTES) return null;
    return raw;
  } catch {
    return null;
  }
}

function canonicalMlDsaPublicKey(publicKey: string): string | null {
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return null;
  if (!parseMlDsaPublicKey(publicKey)) return null;
  return `${ML_DSA_65_PREFIX}${publicKey.slice(colon + 1)}`;
}

function mlDsaPublicKeyHandle(publicKey: Uint8Array): Uint8Array {
  return new Uint8Array(
    createHash('sha3-256')
      .update(ML_DSA_65_PUBKEY_HASH_DOMAIN)
      .update(publicKey)
      .digest()
  );
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  return left.every((byte, index) => byte === right[index]);
}

function keyPrefix(value: string): { curve: string; data: string } | null {
  const colon = value.indexOf(':');
  if (colon <= 0) return null;
  return {
    curve: value.slice(0, colon).toLowerCase(),
    data: value.slice(colon + 1),
  };
}

function queryResultError(result: unknown): string | null {
  if (!result || typeof result !== 'object') return null;
  const error = (result as { error?: unknown }).error;
  if (error == null || error === '') return null;
  return typeof error === 'string' ? error : JSON.stringify(error);
}

function listedMlDsaKeyMatches(
  listed: string | undefined,
  fullKey: string,
  handle: Uint8Array,
  publicKey: Uint8Array
): boolean {
  if (!listed) return false;
  if (listed === fullKey) return true;
  const parts = keyPrefix(listed);
  if (!parts || parts.data.length > ML_DSA_65_KEY_TEXT_MAX) return false;
  try {
    if (parts.curve === ML_DSA_65_HASH_PREFIX.slice(0, -1)) {
      return sameBytes(base58DecodeExact(parts.data), handle);
    }
    if (parts.curve === ML_DSA_65_PREFIX.slice(0, -1)) {
      return sameBytes(base58DecodeExact(parts.data), publicKey);
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Verify that a public key belongs to an account via NEAR RPC
 */
async function verifyKeyBelongsToAccount(
  accountId: string,
  publicKey: string
): Promise<boolean> {
  try {
    const result = await rpcQuery<{ keys: Array<{ public_key: string }> }>({
      request_type: 'view_access_key_list',
      account_id: accountId,
      finality: 'final',
    });

    if ('keys' in result && Array.isArray(result.keys)) {
      // Compare decoded key bytes (not format-dependent strings) so
      // ed25519:<base64> and ed25519:<base58> of the same key both match.
      const incomingBytes = parsePublicKey(publicKey);
      if (!incomingBytes) return false;

      return result.keys.some((key: { public_key: string }) => {
        // Fast path: exact string match
        if (key.public_key === publicKey) return true;
        // Slow path: decode both and compare bytes
        const rpcBytes = parsePublicKey(key.public_key);
        if (!rpcBytes || rpcBytes.length !== incomingBytes.length) return false;
        return rpcBytes.every((b, i) => b === incomingBytes[i]);
      });
    }

    return false;
  } catch (error) {
    logger.error({ accountId, error }, 'Failed to verify key ownership');
    return false;
  }
}

/**
 * ML-DSA keys are stored by hash. A list entry `ml-dsa-65-hash:` or a
 * `view_access_key` of the full `ml-dsa-65:` key both prove ownership.
 * HTTP 200 `result.error` is a missing key, not a transport failure.
 */
async function verifyMlDsaKeyBelongsToAccount(
  accountId: string,
  publicKey: string,
  publicKeyBytes: Uint8Array
): Promise<boolean> {
  const handle = mlDsaPublicKeyHandle(publicKeyBytes);
  try {
    const listed = await rpcQuery<{
      keys?: Array<{ public_key?: string }>;
      error?: unknown;
    }>({
      request_type: 'view_access_key_list',
      account_id: accountId,
      finality: 'final',
    });
    if (!queryResultError(listed) && Array.isArray(listed.keys)) {
      const matched = listed.keys.some((key) =>
        listedMlDsaKeyMatches(key.public_key, publicKey, handle, publicKeyBytes)
      );
      if (matched) return true;
    }
  } catch (error) {
    logger.error({ accountId, error }, 'Failed to list ML-DSA access keys');
  }

  try {
    const viewed = await rpcQuery<{
      permission?: unknown;
      error?: unknown;
    }>({
      request_type: 'view_access_key',
      account_id: accountId,
      public_key: publicKey,
      finality: 'final',
    });
    if (queryResultError(viewed)) return false;
    if (viewed.permission === 'FullAccess') return true;
    return Boolean(
      viewed.permission &&
        typeof viewed.permission === 'object' &&
        'FunctionCall' in viewed.permission
    );
  } catch (error) {
    logger.error({ accountId, error }, 'Failed to view ML-DSA access key');
    return false;
  }
}

function readAuthNonce(nonce: string): Uint8Array | { error: string } {
  try {
    const nonceBytes = new Uint8Array(Buffer.from(nonce, 'base64'));
    if (nonceBytes.length !== 32) return { error: 'Invalid challenge nonce' };
    return nonceBytes;
  } catch {
    return { error: 'Invalid challenge nonce' };
  }
}

function verifyEd25519AuthSignature(
  message: string,
  signature: string,
  publicKey: string,
  nonce: string
): { valid: boolean; error?: string } {
  const pubKeyBytes = parsePublicKey(publicKey);
  if (!pubKeyBytes || pubKeyBytes.length !== 32) {
    return { valid: false, error: 'Invalid public key format' };
  }
  if (signature.length > ED25519_SIGNATURE_TEXT_MAX) {
    return { valid: false, error: 'Invalid signature length' };
  }

  let signatureBytes: Uint8Array;
  try {
    signatureBytes = decodeBase64(signature);
  } catch {
    return { valid: false, error: 'Invalid signature encoding' };
  }
  if (signatureBytes.length !== 64) {
    return { valid: false, error: 'Invalid signature length' };
  }

  const nonceBytes = readAuthNonce(nonce);
  if ('error' in nonceBytes) {
    return { valid: false, error: nonceBytes.error };
  }

  const messageHash = serializeNep413Payload({
    message,
    nonce: nonceBytes,
    recipient: AUTH_RECIPIENT,
    callbackUrl: null,
  });

  const isValid = nacl.sign.detached.verify(
    new Uint8Array(messageHash),
    signatureBytes,
    pubKeyBytes
  );
  if (!isValid) return { valid: false, error: 'Invalid signature' };
  return { valid: true };
}

function verifyMlDsaAuthSignature(
  message: string,
  signature: string,
  publicKey: string,
  nonce: string
): { valid: boolean; error?: string; publicKeyBytes?: Uint8Array } {
  const pubKeyBytes = parseMlDsaPublicKey(publicKey);
  if (!pubKeyBytes) {
    return { valid: false, error: 'Invalid public key format' };
  }
  if (signature.length > ML_DSA_65_SIGNATURE_TEXT_MAX) {
    return { valid: false, error: 'Invalid signature length' };
  }

  let signatureBytes: Uint8Array;
  try {
    signatureBytes = decodeBase64(signature);
  } catch {
    return { valid: false, error: 'Invalid signature encoding' };
  }
  if (signatureBytes.length !== ML_DSA_65_SIGNATURE_BYTES) {
    return { valid: false, error: 'Invalid signature length' };
  }

  const nonceBytes = readAuthNonce(nonce);
  if ('error' in nonceBytes) {
    return { valid: false, error: nonceBytes.error };
  }

  const messageHash = serializeNep413Payload({
    message,
    nonce: nonceBytes,
    recipient: AUTH_RECIPIENT,
    callbackUrl: null,
  });

  let isValid = false;
  try {
    isValid = ml_dsa65.verify(
      signatureBytes,
      new Uint8Array(messageHash),
      pubKeyBytes
    );
  } catch {
    isValid = false;
  }
  if (!isValid) return { valid: false, error: 'Invalid signature' };
  return { valid: true, publicKeyBytes: pubKeyBytes };
}

/**
 * Verify NEAR signature against a server-issued challenge.
 * Uses the same NEP-413 serialization + SHA-256 as the backend Social Key flow.
 *
 * Steps:
 * 1. Look up stored challenge for the account
 * 2. Validate challenge hasn't expired
 * 3. Verify message matches stored challenge
 * 4. Serialize NEP-413 payload, SHA-256 hash, verify ed25519 or ml-dsa-65
 * 5. Verify public key belongs to account (NEAR RPC)
 * 6. Consume the challenge (one-time use)
 */
export async function verifyNearSignature(
  accountId: string,
  message: string,
  signature: string,
  publicKey: string
): Promise<{ valid: boolean; error?: string }> {
  const challenge = challengeStore.get(accountId);

  if (challenge) {
    // Verify message matches the issued challenge exactly when present.
    if (message !== challenge.message) {
      return { valid: false, error: 'Message does not match challenge' };
    }
  }

  const parsedMessage = parseAuthMessage(message);
  if (!parsedMessage) {
    return { valid: false, error: 'Invalid auth message format' };
  }

  if (parsedMessage.accountId !== accountId) {
    return { valid: false, error: 'Auth message account mismatch' };
  }

  if (parsedMessage.network !== config.nearNetwork) {
    return { valid: false, error: 'Auth message network mismatch' };
  }

  const issuedAtMs = Date.parse(parsedMessage.issuedAt);
  const expiresAtMs = Date.parse(parsedMessage.expiresAt);
  if (!Number.isFinite(issuedAtMs) || !Number.isFinite(expiresAtMs)) {
    return { valid: false, error: 'Invalid auth message timestamps' };
  }

  const now = Date.now();
  if (issuedAtMs > now + 60_000) {
    return { valid: false, error: 'Auth message timestamp is in the future' };
  }

  if (expiresAtMs < now) {
    return { valid: false, error: 'Challenge has expired' };
  }

  if (expiresAtMs - issuedAtMs > CHALLENGE_TTL_MS + 1_000) {
    return { valid: false, error: 'Auth message validity window is invalid' };
  }

  const usedMessageKey = authMessageKey(accountId, message);
  const usedMessage = usedMessageStore.get(usedMessageKey);
  if (usedMessage && Date.parse(usedMessage.expiresAt) >= now) {
    return { valid: false, error: 'Challenge has already been used' };
  }

  if (challenge) {
    // Step 2: Validate expiry
    if (Date.parse(challenge.expiresAt) < now) {
      challengeStore.delete(accountId);
      return { valid: false, error: 'Challenge has expired' };
    }

    usedMessageStore.delete(usedMessageKey);
  }

  const curve = authKeyCurve(publicKey);
  if (curve === 'ed25519') {
    const ed25519 = verifyEd25519AuthSignature(
      message,
      signature,
      publicKey,
      parsedMessage.nonce
    );
    if (!ed25519.valid) return ed25519;
    const keyBelongsToAccount = await verifyKeyBelongsToAccount(
      accountId,
      publicKey
    );
    if (!keyBelongsToAccount) {
      return { valid: false, error: 'Public key does not belong to account' };
    }
  } else if (curve === 'ml-dsa-65') {
    const mlDsa = verifyMlDsaAuthSignature(
      message,
      signature,
      publicKey,
      parsedMessage.nonce
    );
    if (!mlDsa.valid) return mlDsa;
    const canonical = canonicalMlDsaPublicKey(publicKey);
    if (!canonical || !mlDsa.publicKeyBytes) {
      return { valid: false, error: 'Invalid public key format' };
    }
    const keyBelongsToAccount = await verifyMlDsaKeyBelongsToAccount(
      accountId,
      canonical,
      mlDsa.publicKeyBytes
    );
    if (!keyBelongsToAccount) {
      return { valid: false, error: 'Public key does not belong to account' };
    }
  } else {
    return { valid: false, error: 'Invalid public key format' };
  }

  // Consume the challenge (one-time use) when verification is tied to an issued challenge.
  if (challenge) {
    challengeStore.delete(accountId);
  }
  usedMessageStore.set(usedMessageKey, { expiresAt: parsedMessage.expiresAt });

  return { valid: true };
}

/**
 * Get tier from token or default to 'free'
 */
export function getTierFromToken(
  token: string | undefined
): JwtPayload['tier'] {
  if (!token) return 'free';

  const payload = verifyToken(token);
  return payload?.tier || 'free';
}
