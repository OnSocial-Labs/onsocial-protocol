import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'crypto';
import nacl from 'tweetnacl';

const mockQuery = vi.fn();
const mockBuildRegisterAppGovernanceProposal = vi.fn();
const mockIsRewardsAppRegistered = vi.fn();
const mockFetch = vi.fn();
const mockEnsureDaoProposalsSynced = vi.fn();
const mockLoadAllDaoProposalSnapshots = vi.fn();
const mockGetMaxPersistedProposalId = vi.fn();

vi.stubGlobal('fetch', mockFetch);

vi.mock('../../src/db/index.js', () => ({
  query: (...args: unknown[]) => mockQuery(...args),
}));

vi.mock('../../src/services/governance-proposals.js', () => ({
  PARTNER_AUDIENCE_BANDS: ['<1k', '1k-10k', '10k-50k', '50k+'],
  getPartnerGovernanceParamsForAudienceBand: (audienceBand: string) => ({
    rewardPerAction: '0.1',
    dailyCap: '1',
    totalBudget:
      audienceBand === '<1k'
        ? '50000'
        : audienceBand === '1k-10k'
          ? '250000'
          : audienceBand === '50k+'
            ? '1500000'
            : '750000',
    dailyBudget:
      audienceBand === '<1k'
        ? '500'
        : audienceBand === '1k-10k'
          ? '2500'
          : audienceBand === '50k+'
            ? '15000'
            : '7500',
  }),
  buildRegisterAppGovernanceProposal: (...args: unknown[]) =>
    mockBuildRegisterAppGovernanceProposal(...args),
  isRewardsAppRegistered: (...args: unknown[]) =>
    mockIsRewardsAppRegistered(...args),
}));

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: vi.fn(),
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn(),
    fatal: vi.fn(),
  },
}));

vi.mock('../../src/services/governance-dao-proposal-sync.js', () => ({
  DAO_FEED_SYNC_BUDGET_MS: 750,
  ensureDaoProposalsSynced: (...args: unknown[]) =>
    mockEnsureDaoProposalsSynced(...args),
  isDaoProposalsSyncInFlight: () => false,
  syncDaoProposalById: vi.fn(),
  startDaoProposalBackfillInBackground: vi.fn(),
}));

vi.mock('../../src/services/governance-dao-proposal-store.js', () => ({
  loadAllDaoProposalSnapshots: (...args: unknown[]) =>
    mockLoadAllDaoProposalSnapshots(...args),
  getMaxPersistedProposalId: (...args: unknown[]) =>
    mockGetMaxPersistedProposalId(...args),
}));

import express from 'express';
import request from 'supertest';

const { default: partnerGovernanceRouter } = await import(
  '../../src/routes/partner-governance.js'
);
const { default: governanceRouter } = await import(
  '../../src/routes/governance.js'
);

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use('/v1/governance', governanceRouter);
  app.use('/v1/partners', partnerGovernanceRouter);
  return app;
}

function makeRows(rows: Record<string, unknown>[]) {
  return { rows };
}

function mockRpcViewResult(value: unknown) {
  return {
    ok: true,
    json: async () => ({
      result: {
        result: Array.from(Buffer.from(JSON.stringify(value))),
      },
    }),
  };
}

const DAO_POLICY_FIXTURE = {
  roles: [],
  proposal_period: '604800000000000',
};

function encodeU32(value: number): Uint8Array {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setUint32(0, value, true);
  return new Uint8Array(buffer);
}

function encodeString(value: string): Uint8Array {
  const bytes = new TextEncoder().encode(value);
  const encodedLength = encodeU32(bytes.length);
  const output = new Uint8Array(encodedLength.length + bytes.length);
  output.set(encodedLength);
  output.set(bytes, encodedLength.length);
  return output;
}

function encodeOptionalString(value: string | null): Uint8Array {
  if (value == null) {
    return new Uint8Array([0]);
  }

  const encodedValue = encodeString(value);
  const output = new Uint8Array(1 + encodedValue.length);
  output[0] = 1;
  output.set(encodedValue, 1);
  return output;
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

const DRAFT_PROPOSAL = {
  metadata: {
    proposal_id: null,
    status: 'draft',
    description: 'Register test app',
    dao_account: 'governance.onsocial.testnet',
    tx_hash: null,
    submitted_at: null,
  },
  payload: {
    proposal: {
      description: 'Register test app',
      kind: {
        FunctionCall: {
          receiver_id: 'rewards.onsocial.testnet',
          actions: [],
        },
      },
    },
  },
};

type DaoProposalFixture = {
  id: number;
  proposer: string;
  description: string;
  kind: Record<string, unknown>;
  status: string;
  submission_time: string;
};

function toStoredDaoProposalSnapshot(proposal: DaoProposalFixture) {
  return {
    daoAccountId: 'governance.onsocial.testnet',
    proposalId: proposal.id,
    status: proposal.status,
    submissionTime: proposal.submission_time,
    submissionBlockHeight: null,
    resolvedBlockHeight: null,
    resolvedAt: null,
    proposalSnapshot: {
      id: proposal.id,
      proposer: proposal.proposer,
      description: proposal.description,
      kind: proposal.kind,
      status: proposal.status,
      vote_counts: {},
      votes: {},
      submission_time: proposal.submission_time,
      resolved_at: null,
      last_actions_log: [],
      policy_snapshot: null,
    },
    policySnapshot: null,
    syncedAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function seedDaoProposalSnapshots(proposals: DaoProposalFixture[]) {
  mockLoadAllDaoProposalSnapshots.mockResolvedValueOnce(
    proposals.map(toStoredDaoProposalSnapshot)
  );
}

function seedDaoPolicyFetch(lastProposalId?: number) {
  mockFetch.mockResolvedValueOnce(mockRpcViewResult(DAO_POLICY_FIXTURE));
  if (lastProposalId !== undefined) {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(lastProposalId));
  }
}

beforeEach(() => {
  mockQuery.mockReset();
  mockBuildRegisterAppGovernanceProposal.mockReset();
  mockIsRewardsAppRegistered.mockReset();
  mockEnsureDaoProposalsSynced.mockReset();
  mockLoadAllDaoProposalSnapshots.mockReset();
  mockGetMaxPersistedProposalId.mockReset();
  mockQuery.mockResolvedValue(makeRows([]));
  mockBuildRegisterAppGovernanceProposal.mockReturnValue(DRAFT_PROPOSAL);
  mockIsRewardsAppRegistered.mockResolvedValue(false);
  mockEnsureDaoProposalsSynced.mockResolvedValue({ completed: true });
  mockLoadAllDaoProposalSnapshots.mockResolvedValue([]);
  mockGetMaxPersistedProposalId.mockResolvedValue(null);
  mockFetch.mockReset();
});

describe('POST /v1/partners/apply', () => {
  it('rejects missing label', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/label is required/);
  });

  it('creates a pending application and auto-generates the app id', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Cool Dapp 2026',
      description: 'A Telegram bot for community engagement.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
      website_url: 'https://example.com',
      telegram_handle: '@onsocial',
      x_handle: 'onsocial_app',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.app_id).toBe('cool_dapp_2026');
    expect(res.body.status).toBe('ready_for_governance');
  });

  it('creates a governance draft with the default partner terms', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'My Awesome Bot',
      wallet_id: 'alice.testnet',
      description: 'Partner app for community growth rewards.',
      audience_band: '10k-50k',
      website_url: 'https://example.com',
    });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready_for_governance');
    expect(mockBuildRegisterAppGovernanceProposal).toHaveBeenCalledWith(
      expect.objectContaining({
        appId: 'my_awesome_bot',
        label: 'My Awesome Bot',
        params: {
          rewardPerAction: '0.1',
          dailyCap: '1',
          totalBudget: '750000',
          dailyBudget: '7500',
        },
        metadata: expect.objectContaining({
          audienceBand: '10k-50k',
          description: 'Partner app for community growth rewards.',
          websiteUrl: 'https://example.com/',
          telegramHandle: '',
          xHandle: '',
        }),
      })
    );
    expect(res.body.governance_proposal).toEqual(
      expect.objectContaining({
        status: 'draft',
        dao_account: 'governance.onsocial.testnet',
        payload: DRAFT_PROPOSAL.payload,
      })
    );
  });

  it('normalizes shorthand website, Telegram, and X inputs', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Canonical App',
      wallet_id: 'alice.testnet',
      description: 'Partner app for community growth rewards.',
      audience_band: '1k-10k',
      website_url: 'example.com',
      telegram_handle: 't.me/onsocialgroup',
      x_handle: 'x.com/onsocial',
    });

    expect(res.status).toBe(200);
    expect(mockBuildRegisterAppGovernanceProposal).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          websiteUrl: 'https://example.com/',
          telegramHandle: 'onsocialgroup',
          xHandle: 'onsocial',
        }),
      })
    );
  });

  it('accepts clean project names and descriptions with basic punctuation', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'MENA / GCC Builders & Creators',
      wallet_id: 'alice.testnet',
      description:
        'Builders, creators, and community leads: events, updates, and support.',
      audience_band: '1k-10k',
      website_url: 'https://example.com',
    });

    expect(res.status).toBe(200);
    expect(mockBuildRegisterAppGovernanceProposal).toHaveBeenCalledWith(
      expect.objectContaining({
        label: 'MENA / GCC Builders & Creators',
        metadata: expect.objectContaining({
          description:
            'Builders, creators, and community leads: events, updates, and support.',
        }),
      })
    );
  });

  it('rejects project names with unsupported characters', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'fvkn;dfnvdfv',
      description: 'Partner app for community growth rewards.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
      website_url: 'https://example.com',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /label must use letters, numbers, spaces, and simple punctuation only/
    );
  });

  it('rejects descriptions with unsupported characters', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Clean Name',
      description: 'Community updates <script> with a strange payload.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
      website_url: 'https://example.com',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /description must use letters, numbers, spaces, and basic punctuation only/
    );
  });

  it('reuses a reopened application for the same wallet', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([{ id: 1, status: 'reopened', wallet_id: 'alice.testnet' }])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Test App',
      app_id: 'test_app',
      description: 'Partner app for community growth rewards.',
      audience_band: '<1k',
      wallet_id: 'alice.testnet',
      telegram_handle: '@testapp',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.app_id).toBe('test_app');
    expect(res.body.status).toBe('ready_for_governance');
  });

  it('rejects applications without any public channel', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'No Public Channel',
      description: 'Partner app for community growth rewards.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /At least one of website_url, telegram_handle, or x_handle is required/
    );
  });

  it('rejects applications without a valid audience band', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Unknown Audience',
      description: 'Partner app for community growth rewards.',
      audience_band: '100k+',
      wallet_id: 'alice.testnet',
      website_url: 'https://example.com',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/audience_band must be one of/);
  });

  it('rejects websites longer than 255 characters', async () => {
    const longDomain = `${'a'.repeat(244)}.com`;

    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Long Website App',
      description: 'Partner app for community growth rewards.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
      website_url: longDomain,
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /website_url must be 255 characters or fewer/
    );
  });

  it('rejects websites without a hostname before the suffix', async () => {
    const res = await request(buildApp()).post('/v1/partners/apply').send({
      label: 'Bare Suffix App',
      description: 'Partner app for community growth rewards.',
      audience_band: '1k-10k',
      wallet_id: 'alice.testnet',
      website_url: '.com',
    });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(
      /website_url must include a domain like example.com/
    );
  });
});

describe('GET /v1/governance/feed scoped results', () => {
  it('returns the public governance feed with parsed payloads', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'ready_for_governance',
          wallet_id: 'alice.testnet',
          description: 'Partner app for community growth rewards.',
          created_at: '2026-01-01',
          governance_proposal_id: null,
          governance_proposal_status: 'draft',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: null,
          governance_proposal_submitted_at: null,
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0].governance_proposal).toEqual(
      expect.objectContaining({
        status: 'draft',
        payload: DRAFT_PROPOSAL.payload,
      })
    );
  });

  it('keeps rejected governance proposals visible in the public feed', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'rejected',
          wallet_id: 'alice.testnet',
          description: 'Partner app for community growth rewards.',
          created_at: '2026-01-01',
          governance_proposal_id: 21,
          governance_proposal_status: 'rejected',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-123',
          governance_proposal_submitted_at: '2026-03-23T00:00:00.000Z',
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        app_id: 'test_app',
        status: 'rejected',
        governance_proposal: expect.objectContaining({
          proposal_id: 21,
          status: 'rejected',
        }),
      })
    );
  });

  it('keeps removed governance proposals visible in the public feed', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'rejected',
          wallet_id: 'alice.testnet',
          description: 'Partner app for community growth rewards.',
          created_at: '2026-01-01',
          governance_proposal_id: 21,
          governance_proposal_status: 'removed',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-123',
          governance_proposal_submitted_at: '2026-03-23T00:00:00.000Z',
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        status: 'rejected',
        governance_proposal: expect.objectContaining({
          proposal_id: 21,
          status: 'removed',
        }),
      })
    );
  });

  it('keeps expired governance proposals visible in the public feed', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'reopened',
          wallet_id: 'alice.testnet',
          description: 'Partner app for community growth rewards.',
          created_at: '2026-01-01',
          governance_proposal_id: 22,
          governance_proposal_status: 'expired',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-456',
          governance_proposal_submitted_at: '2026-03-24T00:00:00.000Z',
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        status: 'reopened',
        governance_proposal: expect.objectContaining({
          proposal_id: 22,
          status: 'expired',
        }),
      })
    );
  });

  it('auto-approves executed proposals when the app is already on-chain', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'proposal_submitted',
          api_key: null,
          governance_proposal_status: 'submitted',
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockIsRewardsAppRegistered.mockResolvedValueOnce(true);

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications[0].status).toBe('approved');
    expect(res.body.applications[0].api_key).toBeUndefined();
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(/UPDATE partner_keys/);
  });

  it('adds allowlisted protocol proposals to the public governance feed', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 25,
        proposer: 'voter2.onsocial.testnet',
        description: 'Upgrade boost contract to cleaned 1.0.0 artifact',
        kind: {
          FunctionCall: {
            receiver_id: 'boost.onsocial.testnet',
            actions: [
              {
                method_name: 'update_contract_from_hash',
              },
            ],
          },
        },
        status: 'Approved',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        governance_scope: 'protocol',
        protocol_kind: 'upgrade',
        protocol_subject: 'Boost contract',
        protocol_target_account: 'boost.onsocial.testnet',
        protocol_target_method: 'update_contract_from_hash',
        governance_proposal: expect.objectContaining({
          proposal_id: 25,
          proposer: 'voter2.onsocial.testnet',
          status: 'Approved',
        }),
      })
    );
  });

  it('classifies rewards register_app proposals as partner governance, not protocol governance', async () => {
    const partnerProposal = {
      id: 27,
      proposer: 'guardian.onsocial.testnet',
      description:
        'Register community app Partner Alpha (partner_alpha) on rewards.onsocial.testnet.',
      kind: {
        FunctionCall: {
          receiver_id: 'rewards.onsocial.testnet',
          actions: [
            {
              method_name: 'register_app',
              args: Buffer.from(
                JSON.stringify({
                  config: {
                    app_id: 'partner_alpha',
                    label: 'Partner Alpha',
                  },
                })
              ).toString('base64'),
            },
          ],
        },
      },
      status: 'InProgress',
      submission_time: '1773316924632618708',
    };

    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([partnerProposal]);
    seedDaoPolicyFetch();

    const partnersRes = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(partnersRes.status).toBe(200);
    expect(partnersRes.body.applications).toHaveLength(1);
    expect(partnersRes.body.applications[0]).toEqual(
      expect.objectContaining({
        app_id: 'partner_alpha',
        label: 'Partner Alpha',
        governance_scope: 'partners',
        governance_proposal: expect.objectContaining({
          proposal_id: 27,
          proposer: 'guardian.onsocial.testnet',
          status: 'InProgress',
        }),
      })
    );

    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([partnerProposal]);
    seedDaoPolicyFetch();

    const protocolRes = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(protocolRes.status).toBe(200);
    expect(protocolRes.body.applications).toHaveLength(0);
  });

  it('includes staking governance in the public governance feed', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 0,
        proposer: 'greenghost.onsocial.testnet',
        description: 'Set governance staking contract',
        kind: {
          SetStakingContract: {
            staking_id: 'staking-governance.onsocial.testnet',
          },
        },
        status: 'Approved',
        submission_time: '1773316571093161525',
      },
      {
        id: 25,
        proposer: 'voter2.onsocial.testnet',
        description: 'Upgrade boost contract to cleaned 1.0.0 artifact',
        kind: {
          FunctionCall: {
            receiver_id: 'boost.onsocial.testnet',
            actions: [
              {
                method_name: 'update_contract_from_hash',
              },
            ],
          },
        },
        status: 'Approved',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          app_id: 'protocol-proposal-0',
          protocol_kind: 'staking',
        }),
        expect.objectContaining({
          protocol_target_account: 'boost.onsocial.testnet',
        }),
      ])
    );
  });

  it('does not invent a Removed row for a hole that was never confirmed', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 0,
        proposer: 'greenghost.onsocial.testnet',
        description: 'Set governance staking contract',
        kind: {
          SetStakingContract: {
            staking_id: 'staking-governance.onsocial.testnet',
          },
        },
        status: 'Approved',
        submission_time: '1773316571093161525',
      },
      {
        id: 2,
        proposer: 'voter2.onsocial.testnet',
        description: 'Signaling idea',
        kind: { Vote: null },
        status: 'InProgress',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch(2);

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(
      res.body.applications.some(
        (app: { app_id?: string }) => app.app_id === 'protocol-proposal-1'
      )
    ).toBe(false);
    expect(res.body.applications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          app_id: 'protocol-proposal-2',
          protocol_kind: 'signaling',
        }),
      ])
    );
  });

  it('shows a Removed snapshot that was confirmed missing on chain', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 1,
        proposer: '',
        description:
          'This proposal ID was used on-chain, but the DAO no longer keeps its details.',
        kind: { Removed: null },
        status: 'Removed',
        submission_time: '',
      },
    ]);
    seedDaoPolicyFetch(2);

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          app_id: 'protocol-proposal-1',
          governance_proposal: expect.objectContaining({
            proposal_id: 1,
            status: 'Removed',
          }),
        }),
      ])
    );
  });

  it('skips tail placeholders when last proposal id runs ahead of sync', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 0,
        proposer: 'greenghost.onsocial.testnet',
        description: 'Set governance staking contract',
        kind: {
          SetStakingContract: {
            staking_id: 'staking-governance.onsocial.testnet',
          },
        },
        status: 'Approved',
        submission_time: '1773316571093161525',
      },
      {
        id: 2,
        proposer: 'voter2.onsocial.testnet',
        description: 'Signaling idea',
        kind: { Vote: null },
        status: 'InProgress',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch(3);

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(2);
    expect(
      res.body.applications.some(
        (app: { app_id?: string }) => app.app_id === 'protocol-proposal-1'
      )
    ).toBe(false);
    expect(
      res.body.applications.some(
        (app: { app_id?: string }) => app.app_id === 'protocol-proposal-3'
      )
    ).toBe(false);
  });

  // -----------------------------------------------------------------------
  // Rejected DAO proposal + reopen / reapply lifecycle
  // -----------------------------------------------------------------------

  function makeDaoRejectedPartnerProposal(
    id: number,
    appId: string,
    label: string
  ) {
    return {
      id,
      proposer: 'guardian.onsocial.testnet',
      description: `Register community app ${label} (${appId}) on rewards.onsocial.testnet.`,
      kind: {
        FunctionCall: {
          receiver_id: 'rewards.onsocial.testnet',
          actions: [
            {
              method_name: 'register_app',
              args: Buffer.from(
                JSON.stringify({ config: { app_id: appId, label } })
              ).toString('base64'),
            },
          ],
        },
      },
      status: 'Rejected',
      submission_time: '1773316924632618708',
    };
  }

  it('shows rejected DAO proposal with reopen button when DB status is rejected', async () => {
    // DB: app is rejected with governance fields still set
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_community_03',
          label: 'Test Community 03',
          status: 'rejected',
          wallet_id: 'test03.onsocial.testnet',
          description: 'Community app',
          created_at: '2026-01-01',
          governance_proposal_id: 21,
          governance_proposal_status: 'rejected',
          governance_proposal_description: 'Register test community 03',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: null,
          governance_proposal_tx_hash: 'tx-123',
          governance_proposal_submitted_at: '2026-03-26T00:00:00.000Z',
        },
      ])
    );
    seedDaoProposalSnapshots([
      makeDaoRejectedPartnerProposal(
        21,
        'test_community_03',
        'Test Community 03'
      ),
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    // Only the DB item survives (DAO duplicate is deduped by proposal_id)
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        app_id: 'test_community_03',
        status: 'rejected',
        governance_proposal: expect.objectContaining({
          proposal_id: 21,
          status: 'rejected',
        }),
      })
    );
  });

  it('hides reopen button when DB status is reopened (guardian already reopened)', async () => {
    // DB: guardian reopened → status is 'reopened', governance fields cleared
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_community_03',
          label: 'Test Community 03',
          status: 'reopened',
          wallet_id: 'test03.onsocial.testnet',
          description: 'Community app',
          created_at: '2026-01-01',
          governance_proposal_id: null,
          governance_proposal_status: null,
          governance_proposal_description: null,
          governance_proposal_dao: null,
          governance_proposal_payload: null,
          governance_proposal_tx_hash: null,
          governance_proposal_submitted_at: null,
        },
      ])
    );
    seedDaoProposalSnapshots([
      makeDaoRejectedPartnerProposal(
        21,
        'test_community_03',
        'Test Community 03'
      ),
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    // DB item (governance_proposal: null) + DAO item (mutated to reopened)
    const items = res.body.applications.filter(
      (a: { app_id: string }) => a.app_id === 'test_community_03'
    );
    // DAO item is kept and status propagated to 'reopened'
    const daoItem = items.find(
      (a: { governance_proposal: { proposal_id: number } | null }) =>
        a.governance_proposal?.proposal_id === 21
    );
    expect(daoItem).toBeDefined();
    expect(daoItem.status).toBe('reopened');
    expect(daoItem.governance_proposal.status).toBe('Rejected');
  });

  it('hides reopen button when partner has reapplied (status ready_for_governance)', async () => {
    // DB: partner reapplied after reopen → status is 'ready_for_governance'
    // The feed SQL does NOT return ready_for_governance rows, so the DB
    // item is absent from partnerItems. The dedup must do a secondary
    // lookup to discover the app has progressed past rejection.
    mockQuery.mockResolvedValueOnce(makeRows([])); // feed SQL: no matching rows
    seedDaoProposalSnapshots([
      makeDaoRejectedPartnerProposal(
        21,
        'test_community_03',
        'Test Community 03'
      ),
    ]);
    seedDaoPolicyFetch();
    // Secondary DB lookup for unmatched DAO app_ids
    mockQuery.mockResolvedValueOnce(
      makeRows([
        { app_id: 'test_community_03', status: 'ready_for_governance' },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(1);
    // DAO-scanned item's status is propagated to 'reopened' even though
    // the DB status is 'ready_for_governance' — hides the reopen button
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        app_id: 'test_community_03',
        status: 'reopened',
        governance_proposal: expect.objectContaining({
          proposal_id: 21,
          status: 'Rejected',
        }),
      })
    );
  });

  it('hides reopen button when partner has re-submitted a new proposal', async () => {
    // DB: partner reapplied AND submitted a new proposal → status is
    // 'proposal_submitted' with a NEW governance_proposal_id (30)
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_community_03',
          label: 'Test Community 03',
          status: 'proposal_submitted',
          wallet_id: 'test03.onsocial.testnet',
          description: 'Community app v2',
          created_at: '2026-04-01',
          governance_proposal_id: 30,
          governance_proposal_status: 'submitted',
          governance_proposal_description: 'Register test community 03 v2',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: null,
          governance_proposal_tx_hash: 'tx-456',
          governance_proposal_submitted_at: '2026-04-01T00:00:00.000Z',
        },
      ])
    );
    seedDaoProposalSnapshots([
      makeDaoRejectedPartnerProposal(
        21,
        'test_community_03',
        'Test Community 03'
      ),
      {
        id: 30,
        proposer: 'guardian.onsocial.testnet',
        description:
          'Register community app Test Community 03 (test_community_03) on rewards.onsocial.testnet.',
        kind: {
          FunctionCall: {
            receiver_id: 'rewards.onsocial.testnet',
            actions: [
              {
                method_name: 'register_app',
                args: Buffer.from(
                  JSON.stringify({
                    config: {
                      app_id: 'test_community_03',
                      label: 'Test Community 03',
                    },
                  })
                ).toString('base64'),
              },
            ],
          },
        },
        status: 'InProgress',
        submission_time: '1774560384669834575',
      },
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    const items = res.body.applications.filter(
      (a: { app_id: string }) => a.app_id === 'test_community_03'
    );
    // DB item has proposal_id 30 → dedup skips DAO #30 (exact match)
    // DAO #21 is deduped by app_id match → DB item carries a governance
    // proposal (id 30), so DAO #21 is also skipped
    // Only the DB item with proposal #30 survives
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual(
      expect.objectContaining({
        status: 'proposal_submitted',
        governance_proposal: expect.objectContaining({
          proposal_id: 30,
          status: 'submitted',
        }),
      })
    );
  });

  it('keeps rejected DAO proposal visible when app has no DB entry at all', async () => {
    // No DB row (DAO-only proposal, not submitted through application flow)
    mockQuery.mockResolvedValueOnce(makeRows([])); // feed SQL: empty
    seedDaoProposalSnapshots([
      makeDaoRejectedPartnerProposal(
        21,
        'test_community_03',
        'Test Community 03'
      ),
    ]);
    seedDaoPolicyFetch();
    // Secondary lookup returns nothing — no DB entry
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=partners'
    );

    expect(res.status).toBe(200);
    expect(res.body.applications).toHaveLength(1);
    // Status stays 'rejected' — reopen button will show (correct, since
    // this app was rejected on-chain and hasn't been reopened)
    expect(res.body.applications[0]).toEqual(
      expect.objectContaining({
        app_id: 'test_community_03',
        status: 'rejected',
        governance_proposal: expect.objectContaining({
          proposal_id: 21,
          status: 'Rejected',
        }),
      })
    );
  });
});

describe('GET /v1/governance/feed', () => {
  it('returns the mixed governance feed by default', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'ready_for_governance',
          wallet_id: 'alice.testnet',
          description: 'Partner app for community growth rewards.',
          created_at: '2026-01-01',
          governance_proposal_id: null,
          governance_proposal_status: 'draft',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: null,
          governance_proposal_submitted_at: null,
        },
      ])
    );
    seedDaoProposalSnapshots([
      {
        id: 25,
        proposer: 'voter2.onsocial.testnet',
        description: 'Upgrade boost contract to cleaned 1.0.0 artifact',
        kind: {
          FunctionCall: {
            receiver_id: 'boost.onsocial.testnet',
            actions: [{ method_name: 'update_contract_from_hash' }],
          },
        },
        status: 'Approved',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get('/v1/governance/feed');

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.scope).toBe('all');
    expect(res.body.applications).toHaveLength(2);
  });

  it('supports protocol-only scope', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));
    seedDaoProposalSnapshots([
      {
        id: 25,
        proposer: 'voter2.onsocial.testnet',
        description: 'Upgrade boost contract to cleaned 1.0.0 artifact',
        kind: {
          FunctionCall: {
            receiver_id: 'boost.onsocial.testnet',
            actions: [{ method_name: 'update_contract_from_hash' }],
          },
        },
        status: 'Approved',
        submission_time: '1773316924632618708',
      },
    ]);
    seedDaoPolicyFetch();

    const res = await request(buildApp()).get(
      '/v1/governance/feed?scope=protocol'
    );

    expect(res.status).toBe(200);
    expect(res.body.scope).toBe('protocol');
    expect(res.body.applications).toHaveLength(1);
    expect(res.body.applications[0].governance_scope).toBe('protocol');
    expect(mockLoadAllDaoProposalSnapshots).toHaveBeenCalledTimes(1);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});

describe('GET /v1/partners/status/:wallet', () => {
  it('returns none for unknown wallets', async () => {
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp()).get(
      '/v1/partners/status/unknown.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('none');
  });

  it('returns approved apps without exposing their api key', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'approved',
          api_key: 'os_live_abc123',
          created_at: '2026-01-01',
          governance_proposal_status: 'executed',
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/partners/status/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    expect(res.body.api_key).toBeUndefined();
  });

  it('auto-activates proposal-submitted apps after execution', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'proposal_submitted',
          api_key: null,
          created_at: '2026-01-01',
          governance_proposal_id: 42,
          governance_proposal_status: 'submitted',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-123',
          governance_proposal_submitted_at: '2026-03-23T00:00:00.000Z',
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockIsRewardsAppRegistered.mockResolvedValueOnce(true);

    const res = await request(buildApp()).get(
      '/v1/partners/status/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('approved');
    expect(res.body.api_key).toBeUndefined();
    expect(res.body.governance_proposal).toEqual(
      expect.objectContaining({
        proposal_id: 42,
        status: 'executed',
      })
    );
  });

  it('marks rejected DAO proposals as rejected in the partner flow', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'proposal_submitted',
          api_key: null,
          created_at: '2026-01-01',
          governance_proposal_id: 21,
          governance_proposal_status: 'submitted',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-123',
          governance_proposal_submitted_at: '2026-03-23T00:00:00.000Z',
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockFetch.mockResolvedValueOnce(mockRpcViewResult({ status: 'Rejected' }));

    const res = await request(buildApp()).get(
      '/v1/partners/status/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('rejected');
    expect(res.body.governance_proposal).toEqual(
      expect.objectContaining({
        proposal_id: 21,
        status: 'rejected',
      })
    );
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(/SET status = 'rejected'/);
  });

  it('returns expired DAO proposals to the apply flow', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'proposal_submitted',
          api_key: null,
          created_at: '2026-01-01',
          governance_proposal_id: 22,
          governance_proposal_status: 'submitted',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
          governance_proposal_tx_hash: 'tx-hash-456',
          governance_proposal_submitted_at: '2026-03-24T00:00:00.000Z',
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));
    mockFetch.mockResolvedValueOnce(mockRpcViewResult({ status: 'Expired' }));

    const res = await request(buildApp()).get(
      '/v1/partners/status/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('none');
    expect(res.body.governance_proposal).toEqual(
      expect.objectContaining({
        proposal_id: 22,
        status: 'expired',
      })
    );
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(/SET status = 'reopened'/);
  });

  it('maps reopened applications to none for the partner flow', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'reopened',
          api_key: null,
          created_at: '2026-01-01',
          description: 'Partner app for community growth rewards.',
          website_url: 'https://example.com/',
          telegram_handle: '@onsocial',
          x_handle: '@onsocial_app',
          governance_proposal_description:
            'Register test app\nAudience band: 10k-50k\nDescription: Partner app for community growth rewards.',
        },
      ])
    );

    const res = await request(buildApp()).get(
      '/v1/partners/status/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('none');
    expect(res.body.api_key).toBeUndefined();
    expect(res.body.application_form).toEqual(
      expect.objectContaining({
        appId: 'test_app',
        label: 'Test App',
        description: 'Partner app for community growth rewards.',
        audienceBand: '10k-50k',
        websiteUrl: 'https://example.com/',
        telegramHandle: '@onsocial',
        xHandle: '@onsocial_app',
      })
    );
  });
});

describe('POST /v1/partners/proposal-submitted/:appId', () => {
  it('returns a governance-ready application to the apply form', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          status: 'ready_for_governance',
          wallet_id: 'alice.testnet',
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp())
      .post('/v1/partners/cancel/test_app')
      .send({ wallet_id: 'alice.testnet' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('none');
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(/SET status = 'reopened'/);
  });

  it('rejects cancel when the application is already in governance', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          status: 'proposal_submitted',
          wallet_id: 'alice.testnet',
        },
      ])
    );

    const res = await request(buildApp())
      .post('/v1/partners/cancel/test_app')
      .send({ wallet_id: 'alice.testnet' });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Only governance-ready applications/);
  });

  it('requires both wallet_id and tx_hash', async () => {
    const res = await request(buildApp())
      .post('/v1/partners/proposal-submitted/test_app')
      .send({ wallet_id: 'alice.testnet' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/tx_hash is required/);
  });

  it('records a direct DAO proposal submission', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          status: 'ready_for_governance',
          wallet_id: 'alice.testnet',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
        },
      ])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp())
      .post('/v1/partners/proposal-submitted/test_app')
      .send({
        wallet_id: 'alice.testnet',
        proposal_id: 42,
        tx_hash: 'tx-hash-123',
      });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('proposal_submitted');
    expect(res.body.governance_proposal).toEqual(
      expect.objectContaining({
        proposal_id: 42,
        status: 'submitted',
        tx_hash: 'tx-hash-123',
        payload: DRAFT_PROPOSAL.payload,
      })
    );
  });

  it('rejects submissions from a different wallet', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          status: 'ready_for_governance',
          wallet_id: 'alice.testnet',
          governance_proposal_description: 'Register test app',
          governance_proposal_dao: 'governance.onsocial.testnet',
          governance_proposal_payload: JSON.stringify(DRAFT_PROPOSAL.payload),
        },
      ])
    );

    const res = await request(buildApp())
      .post('/v1/partners/proposal-submitted/test_app')
      .send({
        wallet_id: 'bob.testnet',
        proposal_id: 42,
        tx_hash: 'tx-hash-123',
      });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Wallet mismatch/);
  });
});

describe('POST /v1/partners/rotate-key/:wallet', () => {
  const storedKey =
    'os_live_abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890';

  it('requires the current api key header', async () => {
    const res = await request(buildApp()).post(
      '/v1/partners/rotate-key/alice.testnet'
    );

    expect(res.status).toBe(401);
    expect(res.body.error).toMatch(/X-Api-Key header required/);
  });

  it('rejects invalid current api keys', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([{ id: 1, app_id: 'test_app', api_key: storedKey }])
    );

    const res = await request(buildApp())
      .post('/v1/partners/rotate-key/alice.testnet')
      .set('X-Api-Key', 'short');

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Invalid API key/);
  });

  it('rotates the key for the active approved partner', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([{ id: 42, app_id: 'test_app', api_key: storedKey }])
    );
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp())
      .post('/v1/partners/rotate-key/alice.testnet')
      .set('X-Api-Key', storedKey);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.app_id).toBe('test_app');
    expect(res.body.api_key).toMatch(/^os_live_[a-f0-9]{64}$/);
    expect(res.body.api_key).not.toBe(storedKey);
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(
      /UPDATE partner_keys SET api_key/
    );
  });
});

describe('Partner key claim flow', () => {
  it('returns a stateless key-claim challenge for approved partners', async () => {
    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'approved',
          api_key: 'os_live_abc123',
          created_at: '2026-01-01',
          governance_proposal_status: 'executed',
        },
      ])
    );

    const res = await request(buildApp()).post(
      '/v1/partners/key-challenge/alice.testnet'
    );

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.challenge.wallet_id).toBe('alice.testnet');
    expect(res.body.challenge.app_id).toBe('test_app');
    expect(res.body.challenge.recipient).toBe('OnSocial Partner Portal');
    expect(res.body.challenge.message).toContain('Wallet: alice.testnet');
    expect(res.body.challenge.message).toContain('App: test_app');
  });

  it('reveals the api key only after a valid wallet signature', async () => {
    const keyPair = nacl.sign.keyPair();
    const publicKey = `ed25519:${Buffer.from(keyPair.publicKey).toString('base64')}`;

    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'approved',
          api_key: 'os_live_abc123',
          created_at: '2026-01-01',
          governance_proposal_status: 'executed',
        },
      ])
    );

    const challengeRes = await request(buildApp()).post(
      '/v1/partners/key-challenge/alice.testnet'
    );

    const message = challengeRes.body.challenge.message as string;
    const nonce = Buffer.from(
      challengeRes.body.challenge.nonce as string,
      'base64'
    );
    const signature = Buffer.from(
      nacl.sign.detached(
        serializeNep413Payload({
          message,
          nonce,
          recipient: challengeRes.body.challenge.recipient as string,
          callbackUrl: null,
        }),
        keyPair.secretKey
      )
    ).toString('base64');

    mockQuery.mockResolvedValueOnce(
      makeRows([
        {
          app_id: 'test_app',
          label: 'Test App',
          status: 'approved',
          api_key: 'os_live_abc123',
          created_at: '2026-01-01',
          governance_proposal_status: 'executed',
        },
      ])
    );
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        result: { keys: [{ public_key: publicKey }] },
      }),
    });

    const res = await request(buildApp())
      .post('/v1/partners/claim-key/alice.testnet')
      .send({
        account_id: 'alice.testnet',
        public_key: publicKey,
        signature,
        message,
      });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.api_key).toBe('os_live_abc123');
  });
});

describe('POST /v1/partners/reopen/:appId', () => {
  const councilPolicy = {
    roles: [{ name: 'council', kind: { Group: ['guardian.testnet'] } }],
  };

  it('allows a council member to reopen a rejected application', async () => {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(councilPolicy));
    mockQuery.mockResolvedValueOnce(makeRows([{ status: 'rejected' }]));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp())
      .post('/v1/partners/reopen/test_app')
      .send({ wallet_id: 'guardian.testnet' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('reopened');
    expect(res.body.already_reopened).toBe(false);
    expect(mockQuery.mock.calls[1]?.[0]).toMatch(/SET status = 'reopened'/);
  });

  it('returns success when another guardian already reopened the application', async () => {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(councilPolicy));
    mockQuery.mockResolvedValueOnce(makeRows([{ status: 'reopened' }]));

    const res = await request(buildApp())
      .post('/v1/partners/reopen/test_app')
      .send({ wallet_id: 'guardian.testnet' });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.status).toBe('reopened');
    expect(res.body.already_reopened).toBe(true);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('rejects missing wallet_id', async () => {
    const res = await request(buildApp())
      .post('/v1/partners/reopen/test_app')
      .send({});

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/wallet_id is required/);
  });

  it('rejects non-council callers', async () => {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(councilPolicy));

    const res = await request(buildApp())
      .post('/v1/partners/reopen/test_app')
      .send({ wallet_id: 'random.testnet' });

    expect(res.status).toBe(403);
    expect(res.body.error).toMatch(/Only DAO council members/);
  });

  it('rejects reopening non-rejected applications', async () => {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(councilPolicy));
    mockQuery.mockResolvedValueOnce(makeRows([{ status: 'approved' }]));

    const res = await request(buildApp())
      .post('/v1/partners/reopen/test_app')
      .send({ wallet_id: 'guardian.testnet' });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatch(/Only rejected applications/);
  });

  it('returns 404 for unknown app ids', async () => {
    mockFetch.mockResolvedValueOnce(mockRpcViewResult(councilPolicy));
    mockQuery.mockResolvedValueOnce(makeRows([]));

    const res = await request(buildApp())
      .post('/v1/partners/reopen/unknown_app')
      .send({ wallet_id: 'guardian.testnet' });

    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/Application not found/);
  });
});
