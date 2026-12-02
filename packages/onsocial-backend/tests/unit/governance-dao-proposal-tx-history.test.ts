import { afterEach, describe, expect, it, vi } from 'vitest';
import { reconstructDaoProposalVotesFromTxHistory } from '../../src/services/governance-dao-proposal-tx-history.js';

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.unstubAllGlobals();
});

function b64Json(value: unknown): string {
  return Buffer.from(JSON.stringify(value)).toString('base64');
}

describe('reconstructDaoProposalVotesFromTxHistory', () => {
  it('rebuilds Remove ballots for a pruned proposal from receiver tx history', async () => {
    const dao = 'dao.testnet';
    globalThis.fetch = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const body = init?.body ? JSON.parse(String(init.body)) : {};

        if (url.includes('/v0/account')) {
          return new Response(
            JSON.stringify({
              account_txs: [
                { transaction_hash: 'hash-remove-bob' },
                { transaction_hash: 'hash-remove-alice' },
                { transaction_hash: 'hash-other' },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        if (url.includes('/v0/transactions')) {
          expect(body.tx_hashes).toEqual([
            'hash-remove-bob',
            'hash-remove-alice',
            'hash-other',
          ]);
          return new Response(
            JSON.stringify({
              transactions: [
                {
                  transaction: {
                    signer_id: 'bob.testnet',
                    actions: [
                      {
                        FunctionCall: {
                          method_name: 'act_proposal',
                          args: b64Json({
                            id: 15,
                            action: 'VoteRemove',
                            proposal: { Vote: {} },
                          }),
                        },
                      },
                    ],
                  },
                },
                {
                  transaction: {
                    signer_id: 'alice.testnet',
                    actions: [
                      {
                        FunctionCall: {
                          method_name: 'act_proposal',
                          args: b64Json({
                            id: 15,
                            action: 'VoteRemove',
                            proposal: { Vote: {} },
                          }),
                        },
                      },
                    ],
                  },
                },
                {
                  transaction: {
                    signer_id: 'carol.testnet',
                    actions: [
                      {
                        FunctionCall: {
                          method_name: 'act_proposal',
                          args: b64Json({
                            id: 14,
                            action: 'VoteApprove',
                            proposal: { Vote: {} },
                          }),
                        },
                      },
                    ],
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }

        return new Response('not found', { status: 404 });
      }
    ) as typeof fetch;

    const rebuilt = await reconstructDaoProposalVotesFromTxHistory(dao, 15);
    expect(rebuilt?.votes).toEqual({
      'bob.testnet': 'Remove',
      'alice.testnet': 'Remove',
    });
    expect(rebuilt?.vote_counts.council).toEqual(['0', '0', '2']);
  });

  it('returns null when history has no matching act_proposal votes', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/v0/account')) {
        return new Response(JSON.stringify({ account_txs: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('{}', {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    await expect(
      reconstructDaoProposalVotesFromTxHistory('dao.testnet', 15)
    ).resolves.toBeNull();
  });
});
