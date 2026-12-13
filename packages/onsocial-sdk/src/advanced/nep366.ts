// Minimal NEP-366 SignedDelegateAction encoder.

import { sha3_256 } from '@noble/hashes/sha3';
import { utf8ToBytes } from '@noble/hashes/utils';
import type { SignerFn } from './session-key.js';

const ML_DSA_65_PUBKEY_HASH_DOMAIN = 'near:ml-dsa-65-pubkey-hash:v1';

const ENCODABLE_CURVES = {
  ed25519: { tag: 0, publicKeyLength: 32, signatureLength: 64 },
  'ml-dsa-65': { tag: 2, publicKeyLength: 1952, signatureLength: 3309 },
} as const;

const DECODE_LENGTHS: Record<string, number> = {
  ed25519: 32,
  'ml-dsa-65': 1952,
  'ml-dsa-65-hash': 32,
};

export type DelegateInnerAction =
  | {
      type: 'FunctionCall';
      methodName: string;
      args: Uint8Array | string; // string is JSON-stringified; we encode utf8
      gas: bigint | string; // yoctoGas (u64)
      deposit: bigint | string; // yoctoNEAR (u128)
    }
  | {
      type: 'Transfer';
      deposit: bigint | string;
    }
  | {
      type: 'AddKey';
      publicKey: string; // ed25519:<base58> or ml-dsa-65:<base58>
      accessKey: AccessKey;
    }
  | {
      type: 'DeleteKey';
      publicKey: string; // ed25519:<base58> or ml-dsa-65:<base58>
    };

export interface AccessKey {
  nonce?: bigint | string;
  permission:
    | { type: 'FullAccess' }
    | {
        type: 'FunctionCall';
        allowance: bigint | string | null;
        receiverId: string;
        methodNames: string[];
      };
}

export interface BuildSignedDelegateInput {
  senderId: string;
  receiverId: string;
  actions: DelegateInnerAction[];
  nonce: bigint | string;
  maxBlockHeight: bigint | string;
  sessionPublicKey: string;
  sign: SignerFn;
}

export interface BuildSignedDelegateResult {
  base64: string;
  bytes: Uint8Array;
}

/** Borsh-encodes and signs a `SignedDelegateAction`. */
export async function buildSignedDelegate(
  input: BuildSignedDelegateInput
): Promise<BuildSignedDelegateResult> {
  const sessionKey = parseEncodablePublicKey(input.sessionPublicKey);

  const delegateBytes = encodeDelegateAction({
    senderId: input.senderId,
    receiverId: input.receiverId,
    actions: input.actions,
    nonce: BigInt(input.nonce),
    maxBlockHeight: BigInt(input.maxBlockHeight),
    publicKeyTag: sessionKey.tag,
    publicKeyBytes: sessionKey.bytes,
  });

  const ON_CHAIN_NEP_366 = (1 << 30) + 366; // 0x40000000 + 366
  const signable = concat(u32le(ON_CHAIN_NEP_366), delegateBytes);

  const hash = await sha256(signable);
  const signature = await input.sign(hash);
  if (
    !(signature instanceof Uint8Array) ||
    signature.length !== sessionKey.signatureLength
  ) {
    throw new Error(
      `delegate signer must return ${sessionKey.signatureLength} bytes (got ${signature?.length ?? 'unknown'})`
    );
  }

  const signedBytes = concat(delegateBytes, u8(sessionKey.tag), signature);

  return { base64: bytesToBase64(signedBytes), bytes: signedBytes };
}

function u8(n: number): Uint8Array {
  return new Uint8Array([n & 0xff]);
}

function u32le(n: number): Uint8Array {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n >>> 0, true);
  return out;
}

function u64le(n: bigint): Uint8Array {
  if (n < 0n) throw new RangeError('u64 cannot be negative');
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, n, true);
  return out;
}

function u128le(n: bigint): Uint8Array {
  if (n < 0n) throw new RangeError('u128 cannot be negative');
  const out = new Uint8Array(16);
  const lo = n & 0xffffffffffffffffn;
  const hi = n >> 64n;
  const view = new DataView(out.buffer);
  view.setBigUint64(0, lo, true);
  view.setBigUint64(8, hi, true);
  return out;
}

function borshString(s: string): Uint8Array {
  const bytes = new TextEncoder().encode(s);
  return concat(u32le(bytes.length), bytes);
}

function borshBytes(b: Uint8Array): Uint8Array {
  return concat(u32le(b.length), b);
}

function borshOption<T>(
  value: T | null | undefined,
  enc: (v: T) => Uint8Array
): Uint8Array {
  return value === null || value === undefined
    ? u8(0)
    : concat(u8(1), enc(value));
}

function borshVec<T>(items: T[], enc: (v: T) => Uint8Array): Uint8Array {
  return concat(u32le(items.length), ...items.map(enc));
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function encodeTaggedPublicKey(
  tag: number,
  raw: Uint8Array,
  length: number
): Uint8Array {
  if (raw.length !== length) {
    throw new Error(`public key must be ${length} bytes, got ${raw.length}`);
  }
  return concat(u8(tag), raw);
}

interface InternalDelegate {
  senderId: string;
  receiverId: string;
  actions: DelegateInnerAction[];
  nonce: bigint;
  maxBlockHeight: bigint;
  publicKeyTag: number;
  publicKeyBytes: Uint8Array;
}

function encodeDelegateAction(d: InternalDelegate): Uint8Array {
  const length =
    d.publicKeyTag === ENCODABLE_CURVES['ml-dsa-65'].tag
      ? ENCODABLE_CURVES['ml-dsa-65'].publicKeyLength
      : ENCODABLE_CURVES.ed25519.publicKeyLength;
  return concat(
    borshString(d.senderId),
    borshString(d.receiverId),
    borshVec(d.actions, encodeAction),
    u64le(d.nonce),
    u64le(d.maxBlockHeight),
    encodeTaggedPublicKey(d.publicKeyTag, d.publicKeyBytes, length)
  );
}

function encodeAction(a: DelegateInnerAction): Uint8Array {
  switch (a.type) {
    case 'FunctionCall': {
      const args =
        typeof a.args === 'string' ? new TextEncoder().encode(a.args) : a.args;
      return concat(
        u8(2),
        borshString(a.methodName),
        borshBytes(args),
        u64le(BigInt(a.gas)),
        u128le(BigInt(a.deposit))
      );
    }
    case 'Transfer': {
      return concat(u8(3), u128le(BigInt(a.deposit)));
    }
    case 'AddKey': {
      const pk = parseEncodablePublicKey(a.publicKey);
      return concat(
        u8(5),
        encodeTaggedPublicKey(pk.tag, pk.bytes, pk.bytes.length),
        encodeAccessKey(a.accessKey)
      );
    }
    case 'DeleteKey': {
      const pk = parseEncodablePublicKey(a.publicKey);
      return concat(
        u8(6),
        encodeTaggedPublicKey(pk.tag, pk.bytes, pk.bytes.length)
      );
    }
  }
}

function encodeAccessKey(k: AccessKey): Uint8Array {
  const nonce = u64le(BigInt(k.nonce ?? 0));
  if (k.permission.type === 'FullAccess') {
    return concat(nonce, u8(1));
  }
  const p = k.permission;
  return concat(
    nonce,
    u8(0),
    borshOption(
      p.allowance === null || p.allowance === undefined
        ? null
        : BigInt(p.allowance),
      (v) => u128le(v)
    ),
    borshString(p.receiverId),
    borshVec(p.methodNames, borshString)
  );
}

function curvePrefix(key: string): string {
  const idx = key.indexOf(':');
  return idx > 0 ? key.slice(0, idx).toLowerCase() : '';
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

interface EncodablePublicKey {
  curve: 'ed25519' | 'ml-dsa-65';
  tag: number;
  bytes: Uint8Array;
  signatureLength: number;
}

function parseEncodablePublicKey(key: string): EncodablePublicKey {
  const curve = curvePrefix(key);
  if (curve === 'ml-dsa-65-hash') {
    throw new Error(
      'ml-dsa-65-hash keys cannot be used in NEP-366 delegates; pass the full ml-dsa-65 public key'
    );
  }
  const decoded = decodePrefixedKey(key);
  if (decoded.curve === 'ed25519') {
    return {
      curve: 'ed25519',
      tag: ENCODABLE_CURVES.ed25519.tag,
      bytes: decoded.bytes,
      signatureLength: ENCODABLE_CURVES.ed25519.signatureLength,
    };
  }
  if (decoded.curve === 'ml-dsa-65') {
    return {
      curve: 'ml-dsa-65',
      tag: ENCODABLE_CURVES['ml-dsa-65'].tag,
      bytes: decoded.bytes,
      signatureLength: ENCODABLE_CURVES['ml-dsa-65'].signatureLength,
    };
  }
  throw new Error(
    `Only ed25519 and ml-dsa-65 keys are supported in delegates (got "${decoded.curve}")`
  );
}

/** Raw bytes of an `ed25519:`, `ml-dsa-65:`, or `ml-dsa-65-hash:` key. */
export function decodePrefixedKey(key: string): {
  curve: string;
  bytes: Uint8Array;
} {
  const idx = key.indexOf(':');
  if (idx <= 0) {
    throw new Error(`Public key missing curve prefix: ${key}`);
  }
  const curve = key.slice(0, idx).toLowerCase();
  const length = DECODE_LENGTHS[curve];
  if (length === undefined) {
    throw new Error(`Unsupported public key curve "${curve}"`);
  }
  const decoded = base58Decode(key.slice(idx + 1));
  if (decoded.length !== length) {
    throw new Error(
      `${curve} key must decode to ${length} bytes, got ${decoded.length}`
    );
  }
  return { curve, bytes: decoded };
}

/**
 * On-trie ML-DSA-65 handle: SHA3-256 of
 * `near:ml-dsa-65-pubkey-hash:v1` || raw 1952-byte public key.
 */
export function mlDsa65PublicKeyHandle(rawPublicKey: Uint8Array): Uint8Array {
  if (rawPublicKey.length !== ENCODABLE_CURVES['ml-dsa-65'].publicKeyLength) {
    throw new Error(
      `ML-DSA-65 public key must be 1952 bytes, got ${rawPublicKey.length}`
    );
  }
  const domain = utf8ToBytes(ML_DSA_65_PUBKEY_HASH_DOMAIN);
  const input = new Uint8Array(domain.length + rawPublicKey.length);
  input.set(domain, 0);
  input.set(rawPublicKey, domain.length);
  return sha3_256(input);
}

/**
 * True when `listed` and `candidate` are the same access key.
 * Ed25519 compares raw key bytes. ML-DSA-65 also matches a listed
 * `ml-dsa-65-hash:` handle to the full `ml-dsa-65:` key.
 */
export function nearAccessKeysMatch(
  listed: string,
  candidate: string
): boolean {
  if (listed === candidate) return true;
  let listedKey: { curve: string; bytes: Uint8Array };
  let candidateKey: { curve: string; bytes: Uint8Array };
  try {
    listedKey = decodePrefixedKey(listed);
    candidateKey = decodePrefixedKey(candidate);
  } catch {
    return false;
  }
  if (listedKey.curve === 'ed25519' && candidateKey.curve === 'ed25519') {
    return sameBytes(listedKey.bytes, candidateKey.bytes);
  }
  if (candidateKey.curve !== 'ml-dsa-65') return false;
  if (listedKey.curve === 'ml-dsa-65') {
    return sameBytes(listedKey.bytes, candidateKey.bytes);
  }
  if (listedKey.curve === 'ml-dsa-65-hash') {
    try {
      return sameBytes(
        listedKey.bytes,
        mlDsa65PublicKeyHandle(candidateKey.bytes)
      );
    } catch {
      return false;
    }
  }
  return false;
}

/** Parses `ed25519:<base58>` into raw 32-byte key bytes. */
export function parseEd25519PublicKey(key: string): Uint8Array {
  const idx = key.indexOf(':');
  if (idx < 0) {
    throw new Error(
      `Public key missing curve prefix (expected "ed25519:<base58>"): ${key}`
    );
  }
  const curve = key.slice(0, idx);
  if (curve !== 'ed25519') {
    throw new Error(
      `Only ed25519 keys supported in delegates (got "${curve}")`
    );
  }
  const decoded = base58Decode(key.slice(idx + 1));
  if (decoded.length !== 32) {
    throw new Error(
      `ed25519 key must decode to 32 bytes, got ${decoded.length}`
    );
  }
  return decoded;
}

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BASE58_MAP = (() => {
  const m = new Int8Array(128).fill(-1);
  for (let i = 0; i < BASE58_ALPHABET.length; i++) {
    m[BASE58_ALPHABET.charCodeAt(i)] = i;
  }
  return m;
})();

function base58Decode(s: string): Uint8Array {
  if (s.length === 0) return new Uint8Array(0);

  let zeros = 0;
  while (zeros < s.length && s[zeros] === '1') zeros++;

  const size = Math.ceil((s.length * 733) / 1000) + 1; // ~log256(58) bound
  const b256 = new Uint8Array(size);
  let length = 0;

  for (let i = zeros; i < s.length; i++) {
    const code = s.charCodeAt(i);
    let carry = code < 128 ? BASE58_MAP[code] : -1;
    if (carry < 0)
      throw new Error(`Invalid base58 char at index ${i}: "${s[i]}"`);
    let j = 0;
    for (let k = size - 1; (carry !== 0 || j < length) && k >= 0; k--, j++) {
      carry += 58 * b256[k];
      b256[k] = carry & 0xff;
      carry >>= 8;
    }
    if (carry !== 0) throw new Error('base58 overflow');
    length = j;
  }

  let start = size - length;
  while (start < size && b256[start] === 0) start++;
  const out = new Uint8Array(zeros + (size - start));
  out.set(b256.subarray(start), zeros);
  return out;
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof globalThis.crypto.subtle.digest === 'function'
  ) {
    // Copy into a fresh view to satisfy `BufferSource` typing.
    const view = new Uint8Array(data.byteLength);
    view.set(data);
    const buf = await globalThis.crypto.subtle.digest('SHA-256', view);
    return new Uint8Array(buf);
  }
  const nodeCrypto = await import('node:crypto');
  return new Uint8Array(nodeCrypto.createHash('sha256').update(data).digest());
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
