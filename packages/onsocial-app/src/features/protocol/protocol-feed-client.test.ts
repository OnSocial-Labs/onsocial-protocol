import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchProtocolProposal } from '@/features/protocol/protocol-feed-client';

describe('fetchProtocolProposal', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('treats live get_proposal failure as a pruned proposal (null)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: false,
            error: 'RPC error calling get_proposal: undefined',
          }),
          { status: 400, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    await expect(
      fetchProtocolProposal({
        daoAccountId: 'test-dao-21.sputnikv2.testnet',
        proposalId: 15,
        live: true,
      })
    ).resolves.toEqual({ proposal: null, daoPolicy: null });
  });

  it('returns the proposal body on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            success: true,
            proposal: {
              id: 16,
              status: 'InProgress',
              description: 'Register hub',
              kind: { Vote: {} },
              votes: {},
              vote_counts: {},
              proposer: 'alice.testnet',
              submission_time: '1',
            },
            daoPolicy: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        )
      )
    );

    const result = await fetchProtocolProposal({
      daoAccountId: 'test-dao-21.sputnikv2.testnet',
      proposalId: 16,
      live: true,
    });
    expect(result.proposal?.id).toBe(16);
    expect(result.proposal?.status).toBe('InProgress');
  });
});
