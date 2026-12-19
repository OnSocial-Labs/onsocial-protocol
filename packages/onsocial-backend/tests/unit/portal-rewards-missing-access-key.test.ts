import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import nacl from 'tweetnacl';

const mockRpcCall = vi.fn();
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

vi.mock('../../src/services/near-rpc-client.js', () => ({
  getBackendNearRpc: () => ({
    call: (...args: unknown[]) => mockRpcCall(...args),
  }),
  nearQueryCallFunctionRaw: vi.fn(),
}));

vi.mock('../../src/services/near.js', async () => {
  const actual = await vi.importActual<
    typeof import('../../src/services/near.js')
  >('../../src/services/near.js');
  return {
    ...actual,
    creditOnChain: (...args: unknown[]) => mockCreditOnChain(...args),
  };
});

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

function missingAccessKeyResponse(publicKey: string) {
  return {
    jsonrpc: '2.0',
    id: 'onsocial',
    result: {
      error: `access key ${publicKey} does not exist while viewing`,
    },
  };
}

function presentAccessKeyResponse() {
  return {
    jsonrpc: '2.0',
    id: 'onsocial',
    result: {
      nonce: 1,
      permission: 'FullAccess',
    },
  };
}

function installCreditMocks(): void {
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

function signEd25519() {
  const keyPair = nacl.sign.keyPair();
  const message = rewardMessage();
  const signature = nacl.sign.detached(
    new TextEncoder().encode(message),
    keyPair.secretKey
  );
  return {
    public_key: `ed25519:${base58Encode(keyPair.publicKey)}`,
    signature: Buffer.from(signature).toString('base64'),
    message,
  };
}

function signMlDsa() {
  const keys = ml_dsa65.keygen();
  const message = rewardMessage();
  const signature = ml_dsa65.sign(
    new TextEncoder().encode(message),
    keys.secretKey,
    { extraEntropy: false }
  );
  return {
    public_key: `ml-dsa-65:${base58Encode(keys.publicKey)}`,
    signature: Buffer.from(signature).toString('base64'),
    message,
  };
}

describe('POST /v1/portal/reward-action missing access key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    installCreditMocks();
  });

  it('rejects a valid ed25519 signature when view_access_key returns nested result.error', async () => {
    const auth = signEd25519();
    mockRpcCall.mockResolvedValue(missingAccessKeyResponse(auth.public_key));

    const res = await postReward(auth);

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid reward signature');
    expect(res.body.credited).toBeUndefined();
    expect(mockRpcCall).toHaveBeenCalledWith(
      'query',
      expect.objectContaining({
        request_type: 'view_access_key',
        account_id: ACCOUNT_ID,
        public_key: auth.public_key,
      })
    );
    expect(mockCreditOnChain).not.toHaveBeenCalled();
  });

  it('rejects a valid ML-DSA-65 signature when view_access_key returns nested result.error', async () => {
    const auth = signMlDsa();
    mockRpcCall.mockResolvedValue(missingAccessKeyResponse(auth.public_key));

    const res = await postReward(auth);

    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid reward signature');
    expect(res.body.credited).toBeUndefined();
    expect(mockRpcCall).toHaveBeenCalledWith(
      'query',
      expect.objectContaining({
        request_type: 'view_access_key',
        account_id: ACCOUNT_ID,
        public_key: auth.public_key,
      })
    );
    expect(mockCreditOnChain).not.toHaveBeenCalled();
  });

  it('accepts a valid ed25519 signature when the access key is present', async () => {
    const auth = signEd25519();
    mockRpcCall.mockResolvedValue(presentAccessKeyResponse());

    const res = await postReward(auth);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.credited).toBe(true);
    expect(res.body.error).toBeUndefined();
  });

  it('accepts a valid ML-DSA-65 signature when the access key is present', async () => {
    const auth = signMlDsa();
    mockRpcCall.mockResolvedValue(presentAccessKeyResponse());

    const res = await postReward(auth);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.credited).toBe(true);
    expect(res.body.error).toBeUndefined();
  });
});
