import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import nacl from 'tweetnacl';

const mockAccessKeyExists = vi.fn();
const mockCreditOnChain = vi.fn();
const mockEvaluateAppCredit = vi.fn();
const mockLoadProgress = vi.fn();
const mockConnect = vi.fn();
const mockQuery = vi.fn();

vi.mock('../../src/config/index.js', () => ({
  config: { portalRewardsAppId: 'onsocial_portal' },
}));

vi.mock('../../src/middleware/partnerAuth.js', () => ({
  partnerAuth: (
    req: Record<string, unknown>,
    _res: unknown,
    next: () => void
  ) => {
    req.partnerAppId = 'onsocial_portal';
    next();
  },
}));

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../src/db/index.js', () => ({
  pool: { connect: (...args: unknown[]) => mockConnect(...args) },
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/services/near.js', () => ({
  accessKeyExists: (...args: unknown[]) => mockAccessKeyExists(...args),
  creditOnChain: (...args: unknown[]) => mockCreditOnChain(...args),
}));

vi.mock('../../src/services/app-reward-limits.js', () => ({
  evaluateAppCredit: (...args: unknown[]) => mockEvaluateAppCredit(...args),
}));

vi.mock('../../src/services/portal-reward-progress.js', () => ({
  loadPortalRewardActionProgress: (...args: unknown[]) =>
    mockLoadProgress(...args),
}));

import express from 'express';
import request from 'supertest';

const { default: portalRewardsRoutes } = await import(
  '../../src/routes/portal-rewards.js'
);

const ACCOUNT_ID = 'alice.testnet';
const ACTION = 'daily_active';
const REWARD_AMOUNT = '100000000000000000';
const BASE58_ALPHABET =
  '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/v1/portal', portalRewardsRoutes);
  return app;
}

function base58Encode(bytes: Uint8Array): string {
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let i = 0; i < digits.length; i += 1) {
      const next = digits[i] * 256 + carry;
      digits[i] = next % 58;
      carry = Math.floor(next / 58);
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = Math.floor(carry / 58);
    }
  }

  let encoded = '';
  for (const byte of bytes) {
    if (byte !== 0) break;
    encoded += '1';
  }
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    encoded += BASE58_ALPHABET[digits[i]];
  }
  return encoded;
}

function rewardMessage(): string {
  return JSON.stringify({
    account_id: ACCOUNT_ID,
    action: ACTION,
    target_account_id: null,
    topic: null,
    tx_hash: '',
    issued_at: Date.now(),
  });
}

function installCreditMocks(): void {
  mockAccessKeyExists.mockResolvedValue(true);
  mockEvaluateAppCredit.mockResolvedValue({
    allowed: true,
    amountYocto: 100000000000000000n,
    headroom: {
      appId: 'onsocial_portal',
      dailyEarnedYocto: 0n,
      dailyRemainingYocto: 1000000000000000000n,
      dailyCapYocto: 1000000000000000000n,
      rewardPerActionYocto: 100000000000000000n,
      appActive: true,
    },
  });
  mockCreditOnChain.mockResolvedValue('mock-tx-hash');
  mockLoadProgress.mockResolvedValue({});
  mockQuery.mockResolvedValue({ rows: [] });
  mockConnect.mockResolvedValue({
    query: vi.fn(async (sql: string) => {
      if (sql.includes('INSERT INTO portal_reward_events')) {
        return { rows: [{ id: 'evt-1' }] };
      }
      if (sql.includes('count(*)')) {
        return { rows: [{ count: '0' }] };
      }
      return { rows: [] };
    }),
    release: vi.fn(),
  });
}

async function postReward(auth: {
  public_key: string;
  signature: string;
  message: string;
}) {
  return request(buildApp()).post('/v1/portal/reward-action').send({
    account_id: ACCOUNT_ID,
    action: ACTION,
    auth,
  });
}

describe('POST /v1/portal/reward-action signatures', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installCreditMocks();
  });

  it('accepts a valid ed25519 reward signature', async () => {
    const keyPair = nacl.sign.keyPair();
    const message = rewardMessage();
    const signature = nacl.sign.detached(
      new TextEncoder().encode(message),
      keyPair.secretKey
    );

    const res = await postReward({
      public_key: `ed25519:${base58Encode(keyPair.publicKey)}`,
      signature: Buffer.from(signature).toString('base64'),
      message,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.credited).toBe(true);
    expect(res.body.amount).toBe(REWARD_AMOUNT);
    expect(res.body.error).toBeUndefined();
  });

  it('accepts a valid ML-DSA-65 reward signature', async () => {
    const keys = ml_dsa65.keygen();
    const message = rewardMessage();
    const signature = ml_dsa65.sign(
      new TextEncoder().encode(message),
      keys.secretKey,
      { extraEntropy: false }
    );
    const publicKey = `ml-dsa-65:${base58Encode(keys.publicKey)}`;

    const res = await postReward({
      public_key: publicKey,
      signature: Buffer.from(signature).toString('base64'),
      message,
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.credited).toBe(true);
    expect(res.body.amount).toBe(REWARD_AMOUNT);
    expect(res.body.error).toBeUndefined();
    expect(mockAccessKeyExists).toHaveBeenCalledWith(ACCOUNT_ID, publicKey);
  });

  it('rejects a bad ML-DSA-65 reward signature', async () => {
    const keys = ml_dsa65.keygen();
    const message = rewardMessage();
    const signature = ml_dsa65.sign(
      new TextEncoder().encode(message),
      keys.secretKey,
      { extraEntropy: false }
    );
    signature[0] ^= 0xff;

    const res = await postReward({
      public_key: `ml-dsa-65:${base58Encode(keys.publicKey)}`,
      signature: Buffer.from(signature).toString('base64'),
      message,
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid reward signature');
    expect(res.body.credited).toBeUndefined();
    expect(mockCreditOnChain).not.toHaveBeenCalled();
  });

  it('rejects an ml-dsa-65-hash key before any RPC', async () => {
    const keys = ml_dsa65.keygen();
    const message = rewardMessage();
    const signature = ml_dsa65.sign(
      new TextEncoder().encode(message),
      keys.secretKey,
      { extraEntropy: false }
    );

    const res = await postReward({
      public_key: `ml-dsa-65-hash:${base58Encode(keys.publicKey.slice(0, 32))}`,
      signature: Buffer.from(signature).toString('base64'),
      message,
    });

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid reward signature');
    expect(res.body.credited).toBeUndefined();
    expect(mockAccessKeyExists).not.toHaveBeenCalled();
    expect(mockCreditOnChain).not.toHaveBeenCalled();
  });

  it('rejects ML-DSA-65 keys and signatures with the wrong length', async () => {
    const keys = ml_dsa65.keygen();
    const message = rewardMessage();
    const signature = ml_dsa65.sign(
      new TextEncoder().encode(message),
      keys.secretKey,
      { extraEntropy: false }
    );
    const publicKey = `ml-dsa-65:${base58Encode(keys.publicKey)}`;

    const shortKey = await postReward({
      public_key: `ml-dsa-65:${base58Encode(keys.publicKey.slice(0, 32))}`,
      signature: Buffer.from(signature).toString('base64'),
      message,
    });
    expect(shortKey.status).toBe(401);
    expect(shortKey.body.success).toBe(false);
    expect(shortKey.body.error).toBe('Invalid reward signature');
    expect(shortKey.body.credited).toBeUndefined();

    const shortSignature = await postReward({
      public_key: publicKey,
      signature: Buffer.from(signature.slice(0, 64)).toString('base64'),
      message,
    });
    expect(shortSignature.status).toBe(401);
    expect(shortSignature.body.success).toBe(false);
    expect(shortSignature.body.error).toBe('Invalid reward signature');
    expect(shortSignature.body.credited).toBeUndefined();
    expect(mockCreditOnChain).not.toHaveBeenCalled();
  });
});
