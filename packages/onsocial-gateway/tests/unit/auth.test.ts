import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { createHash } from 'crypto';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import nacl from 'tweetnacl';
import tweetnacl_util from 'tweetnacl-util';

const { encodeBase64 } = tweetnacl_util;

// Mock external dependencies before importing modules
vi.mock('../../src/rpc/index.js', () => ({
  rpcQuery: vi.fn(),
  nearRpc: { call: vi.fn() },
}));

vi.mock('../../src/tiers/index.js', () => ({
  getTierInfo: vi.fn().mockResolvedValue({ tier: 'free', rateLimit: 60 }),
  clearTierCache: vi.fn(),
}));

vi.mock('../../src/config/index.js', () => ({
  config: {
    jwtSecret: 'test-secret-key-for-tests',
    jwtExpiresIn: '1h',
    refreshSecret: 'test-refresh-secret-for-tests',
    refreshExpiresIn: '7d',
    nodeEnv: 'development',
    nearNetwork: 'testnet',
    nearRpcUrl: 'https://rpc.testnet.near.org',
  },
}));

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    fatal: vi.fn(),
  },
}));

import {
  createAuthChallenge,
  verifyNearSignature,
  generateAppRefreshToken,
  generateAppToken,
  generateToken,
  generateRefreshToken,
  verifyAppRefreshToken,
  verifyRefreshToken,
  verifyToken,
} from '../../src/auth/index.js';
import { rpcQuery } from '../../src/rpc/index.js';

// ── Helpers ───────────────────────────────────────────────────

/** Reproduce the same NEP-413 serialization + SHA-256 as the gateway/backend */
function serializeAndHash(
  message: string,
  nonce: Uint8Array,
  recipient: string
): Uint8Array {
  const tag = 2 ** 31 + 413;
  const encU32 = (v: number) => {
    const b = new ArrayBuffer(4);
    new DataView(b).setUint32(0, v, true);
    return new Uint8Array(b);
  };
  const encStr = (s: string) => {
    const bytes = new TextEncoder().encode(s);
    const len = encU32(bytes.length);
    const out = new Uint8Array(len.length + bytes.length);
    out.set(len);
    out.set(bytes, len.length);
    return out;
  };

  const prefix = encU32(tag);
  const parts = [
    encStr(message),
    nonce,
    encStr(recipient),
    new Uint8Array([0]),
  ];
  const total = prefix.length + parts.reduce((s, p) => s + p.length, 0);
  const buf = new Uint8Array(total);
  let off = 0;
  buf.set(prefix, off);
  off += prefix.length;
  for (const p of parts) {
    buf.set(p, off);
    off += p.length;
  }

  return new Uint8Array(createHash('sha256').update(buf).digest());
}

/** Sign a challenge exactly as the wallet + portal would */
function signChallenge(
  challenge: { message: string; recipient: string; nonce: string },
  secretKey: Uint8Array
): string {
  const nonceBytes = Uint8Array.from(atob(challenge.nonce), (c) =>
    c.charCodeAt(0)
  );
  const hash = serializeAndHash(
    challenge.message,
    nonceBytes,
    challenge.recipient
  );
  return encodeBase64(nacl.sign.detached(hash, secretKey));
}

// ── Tests ─────────────────────────────────────────────────────

describe('Challenge-based auth', () => {
  const keyPair = nacl.sign.keyPair();
  const publicKeyBase64 = `ed25519:${encodeBase64(keyPair.publicKey)}`;
  const accountId = 'alice.testnet';

  beforeEach(() => {
    vi.clearAllMocks();
    // Default: RPC returns the matching public key
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [{ public_key: publicKeyBase64 }],
    });
  });

  it('full flow: challenge → sign → verify succeeds', async () => {
    const challenge = createAuthChallenge(accountId);
    const signature = signChallenge(challenge, keyPair.secretKey);

    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(result.valid).toBe(true);
  });

  it('rejects when no challenge was issued', async () => {
    const result = await verifyNearSignature(
      'nobody.testnet',
      'fake message',
      encodeBase64(new Uint8Array(64)),
      publicKeyBase64
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Invalid auth message format');
  });

  it('rejects when message does not match challenge', async () => {
    createAuthChallenge(accountId);

    const result = await verifyNearSignature(
      accountId,
      'tampered message',
      encodeBase64(new Uint8Array(64)),
      publicKeyBase64
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Message does not match challenge');
  });

  it('rejects invalid signature', async () => {
    const challenge = createAuthChallenge(accountId);
    const fakeSignature = encodeBase64(new Uint8Array(64));

    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      fakeSignature,
      publicKeyBase64
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Invalid signature');
  });

  it('rejects when key does not belong to account', async () => {
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [
        { public_key: 'ed25519:SOME_OTHER_KEY_AAAAAAAAAAAAAAAAAAAAAAAAA=' },
      ],
    });

    const challenge = createAuthChallenge(accountId);
    const signature = signChallenge(challenge, keyPair.secretKey);

    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Public key does not belong to account');
  });

  it('challenge is consumed after successful verify (one-time use)', async () => {
    const challenge = createAuthChallenge(accountId);
    const signature = signChallenge(challenge, keyPair.secretKey);

    const first = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(first.valid).toBe(true);

    // Same challenge again should fail
    const second = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(second.valid).toBe(false);
    expect(second.error).toBe('Challenge has already been used');
  });

  it('new challenge replaces old one', async () => {
    const old = createAuthChallenge(accountId);
    const fresh = createAuthChallenge(accountId);

    // Old message should not match the fresh challenge
    const result = await verifyNearSignature(
      accountId,
      old.message,
      signChallenge(old, keyPair.secretKey),
      publicKeyBase64
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Message does not match challenge');

    // Fresh one works
    const result2 = await verifyNearSignature(
      accountId,
      fresh.message,
      signChallenge(fresh, keyPair.secretKey),
      publicKeyBase64
    );
    expect(result2.valid).toBe(true);
  });

  it('accepts valid signature with cross-format key (base58 RPC, base64 client)', async () => {
    const ALPHABET =
      '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    function base58Encode(bytes: Uint8Array): string {
      const digits = [0];
      for (const byte of bytes) {
        let carry = byte;
        for (let j = 0; j < digits.length; j++) {
          carry += digits[j] << 8;
          digits[j] = carry % 58;
          carry = (carry / 58) | 0;
        }
        while (carry > 0) {
          digits.push(carry % 58);
          carry = (carry / 58) | 0;
        }
      }
      let str = '';
      for (const byte of bytes) {
        if (byte !== 0) break;
        str += '1';
      }
      for (let i = digits.length - 1; i >= 0; i--) {
        str += ALPHABET[digits[i]];
      }
      return str;
    }

    const publicKeyBase58 = `ed25519:${base58Encode(keyPair.publicKey)}`;
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [{ public_key: publicKeyBase58 }],
    });

    const challenge = createAuthChallenge(accountId);
    const signature = signChallenge(challenge, keyPair.secretKey);

    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(result.valid).toBe(true);
  });

  it('accepts a valid signed message even if the in-memory challenge store is empty', async () => {
    const now = Date.now();
    const issuedAt = new Date(now).toISOString();
    const expiresAt = new Date(now + 5 * 60 * 1000).toISOString();
    const nonceBytes = crypto.getRandomValues(new Uint8Array(32));
    const nonce = encodeBase64(nonceBytes);
    const challenge = {
      message: [
        'OnSocial API Auth',
        `Account: ${accountId}`,
        `Nonce: ${nonce}`,
        `Issued: ${issuedAt}`,
        `Expires: ${expiresAt}`,
        'Network: testnet',
      ].join('\n'),
      recipient: 'OnSocial Gateway',
      nonce,
    };

    const signature = signChallenge(challenge, keyPair.secretKey);

    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKeyBase64
    );
    expect(result.valid).toBe(true);
  });
});

const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function base58Encode(bytes: Uint8Array): string {
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let str = '';
  for (const byte of bytes) {
    if (byte !== 0) break;
    str += '1';
  }
  for (let i = digits.length - 1; i >= 0; i--) {
    str += BASE58_ALPHABET[digits[i]];
  }
  return str;
}

describe('ML-DSA-65 auth', () => {
  const accountId = 'alice.testnet';
  let secretKey: Uint8Array;
  let publicKey: string;
  let handle: string;

  beforeAll(() => {
    const key = ml_dsa65.keygen();
    secretKey = key.secretKey;
    publicKey = `ml-dsa-65:${base58Encode(key.publicKey)}`;
    const digest = createHash('sha3-256')
      .update('near:ml-dsa-65-pubkey-hash:v1')
      .update(key.publicKey)
      .digest();
    handle = `ml-dsa-65-hash:${base58Encode(new Uint8Array(digest))}`;
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  function signMlDsa(challenge: {
    message: string;
    recipient: string;
    nonce: string;
  }): string {
    const nonceBytes = Uint8Array.from(atob(challenge.nonce), (c) =>
      c.charCodeAt(0)
    );
    const hash = serializeAndHash(
      challenge.message,
      nonceBytes,
      challenge.recipient
    );
    return Buffer.from(ml_dsa65.sign(hash, secretKey)).toString('base64');
  }

  it('keeps ed25519 verification on the existing path', async () => {
    const keyPair = nacl.sign.keyPair();
    const edKey = `ed25519:${encodeBase64(keyPair.publicKey)}`;
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [{ public_key: edKey }],
    });
    const challenge = createAuthChallenge(accountId);
    const signature = signChallenge(challenge, keyPair.secretKey);
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      edKey
    );
    expect(result.valid).toBe(true);
    expect(vi.mocked(rpcQuery).mock.calls[0]?.[0]).toMatchObject({
      request_type: 'view_access_key_list',
    });
  });

  it('accepts a valid ml-dsa-65 signature matched by hash', async () => {
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [{ public_key: handle }],
    });
    const challenge = createAuthChallenge(accountId);
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signMlDsa(challenge),
      `ML-DSA-65:${publicKey.slice('ml-dsa-65:'.length)}`
    );
    expect(result.valid).toBe(true);
  });

  it('accepts a valid ml-dsa-65 signature matched by view_access_key', async () => {
    vi.mocked(rpcQuery).mockImplementation(async (params) => {
      const request = params as { request_type?: string };
      if (request.request_type === 'view_access_key') {
        return { permission: 'FullAccess', nonce: 1 };
      }
      return { keys: [] };
    });
    const challenge = createAuthChallenge(accountId);
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signMlDsa(challenge),
      publicKey
    );
    expect(result.valid).toBe(true);
  });

  it('rejects a tampered message', async () => {
    const challenge = createAuthChallenge(accountId);
    const result = await verifyNearSignature(
      accountId,
      `${challenge.message}\nextra`,
      signMlDsa(challenge),
      publicKey
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Message does not match challenge');
  });

  it('rejects a signature from a different ml-dsa-65 key', async () => {
    vi.mocked(rpcQuery).mockResolvedValue({
      keys: [{ public_key: handle }],
    });
    const challenge = createAuthChallenge(accountId);
    const other = ml_dsa65.keygen();
    const nonceBytes = Uint8Array.from(atob(challenge.nonce), (c) =>
      c.charCodeAt(0)
    );
    const hash = serializeAndHash(
      challenge.message,
      nonceBytes,
      challenge.recipient
    );
    const signature = Buffer.from(
      ml_dsa65.sign(hash, other.secretKey)
    ).toString('base64');
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signature,
      publicKey
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Invalid signature');
  });

  it('rejects a missing on-chain key from HTTP 200 result.error', async () => {
    vi.mocked(rpcQuery).mockImplementation(async (params) => {
      const request = params as { request_type?: string; public_key?: string };
      if (request.request_type === 'view_access_key') {
        return {
          error: `access key ${request.public_key} does not exist while viewing`,
        };
      }
      return { keys: [{ public_key: 'ed25519:not-the-key' }] };
    });
    const challenge = createAuthChallenge(accountId);
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      signMlDsa(challenge),
      publicKey
    );
    expect(result.valid).toBe(false);
    expect(result.error).toBe('Public key does not belong to account');
  });

  it('rejects an unknown prefix and a short ml-dsa-65 key', async () => {
    const challenge = createAuthChallenge(accountId);
    const prefix = await verifyNearSignature(
      accountId,
      challenge.message,
      encodeBase64(new Uint8Array(64)),
      'ml-dsa-44:abcd'
    );
    expect(prefix.valid).toBe(false);
    expect(prefix.error).toBe('Invalid public key format');

    const length = await verifyNearSignature(
      accountId,
      challenge.message,
      encodeBase64(new Uint8Array(64)),
      'ml-dsa-65:111'
    );
    expect(length.valid).toBe(false);
    expect(length.error).toBe('Invalid public key format');
  });
});

describe('oversized login keys', () => {
  const accountId = 'alice.testnet';

  async function rejectOversizedKey(publicKey: string): Promise<void> {
    vi.clearAllMocks();
    const challenge = createAuthChallenge(accountId);
    const started = performance.now();
    const result = await verifyNearSignature(
      accountId,
      challenge.message,
      encodeBase64(new Uint8Array(64)),
      publicKey
    );
    expect(performance.now() - started).toBeLessThan(50);
    expect(result).toEqual({
      valid: false,
      error: 'Invalid public key format',
    });
    expect(rpcQuery).not.toHaveBeenCalled();
  }

  it('rejects an ed25519 key longer than 60 characters without decoding', async () => {
    await rejectOversizedKey(`ed25519:${'1'.repeat(61)}`);
    await rejectOversizedKey(`ed25519:${'1'.repeat(80_000)}`);
  });

  it('rejects an ml-dsa-65 key longer than 2700 characters without decoding', async () => {
    await rejectOversizedKey(`ml-dsa-65:${'1'.repeat(2701)}`);
    await rejectOversizedKey(`ML-DSA-65:${'1'.repeat(80_000)}`);
  });
});

describe('JWT tokens', () => {
  it('generates and verifies a valid token', async () => {
    const token = await generateToken('bob.testnet');
    expect(token).toBeTruthy();

    const payload = verifyToken(token);
    expect(payload).not.toBeNull();
    expect(payload!.accountId).toBe('bob.testnet');
    expect(payload!.tier).toBe('free');
  });

  it('returns null for invalid token', () => {
    expect(verifyToken('garbage.token.data')).toBeNull();
  });

  it('returns null for tampered token', async () => {
    const token = await generateToken('bob.testnet');
    // Flip a character
    const tampered = token.slice(0, -2) + 'xx';
    expect(verifyToken(tampered)).toBeNull();
  });

  it('generates an app-scoped token with the listing appId', async () => {
    const token = await generateAppToken('bob.testnet', 'tracker');
    const payload = verifyToken(token);
    expect(payload).not.toBeNull();
    expect(payload!.accountId).toBe('bob.testnet');
    expect(payload!.tier).toBe('free');
    expect(payload!.appId).toBe('tracker');
    expect(payload!.kind).toBe('access');
  });

  it('does not attach appId on a full viewer token', async () => {
    const token = await generateToken('bob.testnet');
    expect(verifyToken(token)?.appId).toBeUndefined();
  });
});

describe('Refresh tokens', () => {
  it('generates and verifies a refresh token', () => {
    const token = generateRefreshToken('carol.testnet');
    expect(token).toBeTruthy();

    const result = verifyRefreshToken(token);
    expect(result).not.toBeNull();
    expect(result!.accountId).toBe('carol.testnet');
  });

  it('returns null for garbage refresh token', () => {
    expect(verifyRefreshToken('garbage.token.data')).toBeNull();
  });

  it('returns null when access token is used as refresh token', async () => {
    const accessToken = await generateToken('carol.testnet');
    // Access token has kind: 'access', not 'refresh'
    expect(verifyRefreshToken(accessToken)).toBeNull();
  });

  it('returns null for tampered refresh token', () => {
    const token = generateRefreshToken('carol.testnet');
    const tampered = token.slice(0, -2) + 'xx';
    expect(verifyRefreshToken(tampered)).toBeNull();
  });

  it('access token cannot be verified as refresh and vice versa', async () => {
    const accessToken = await generateToken('dave.testnet');
    const refreshToken = generateRefreshToken('dave.testnet');

    // Cross-verification must fail
    expect(verifyRefreshToken(accessToken)).toBeNull();
    expect(verifyToken(refreshToken)).toBeNull();
  });

  it('issues an app refresh that cannot mint a viewer session', () => {
    const token = generateAppRefreshToken('bob.testnet', 'tracker');
    expect(verifyAppRefreshToken(token)).toEqual({
      accountId: 'bob.testnet',
      appId: 'tracker',
    });
    expect(verifyRefreshToken(token)).toBeNull();
    expect(verifyToken(token)).toBeNull();
    expect(
      verifyAppRefreshToken(generateRefreshToken('bob.testnet'))
    ).toBeNull();
  });
});
