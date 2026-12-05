import { describe, expect, it, vi } from 'vitest';
import {
  HttpClient,
  RelayExecutionError,
  executionFailureMessage,
} from './http.js';

describe('HttpClient mutation response normalization', () => {
  it('preserves txHash when the backend returns the canonical field', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ txHash: 'abc123' }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    const result = await http.post<{ txHash?: string; ok?: boolean }>(
      '/relay/delegate',
      { signed_delegate: 'BASE64_BLOB' }
    );

    expect(result.txHash).toBe('abc123');
    expect(result.ok).toBeUndefined();
  });

  it('maps alternate hash field names onto txHash', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ transaction_hash: 'alt-hash' }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    const result = await http.post<{ txHash?: string }>('/compose/set', {
      path: 'profile/name',
      value: 'Alice',
    });

    expect(result.txHash).toBe('alt-hash');
  });

  it('rejects a relay response that has no transaction hash', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ status: 'accepted' }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    await expect(
      http.post('/relay/delegate', { signed_delegate: 'BASE64_BLOB' })
    ).rejects.toMatchObject({
      name: 'RelayExecutionError',
      message: 'Transaction did not send.',
    });
  });

  it('reads a wallet outcome hash nested on the relay body', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          transaction_outcome: { id: 'outcome-hash' },
        }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    const result = await http.post<{ txHash?: string }>('/relay/delegate', {
      signed_delegate: 'BASE64_BLOB',
    });

    expect(result.txHash).toBe('outcome-hash');
  });

  it('normalizes reward and claim endpoints without txHash', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ claimed: '0' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: () => Promise.resolve({ status: 'credited' }),
      });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    const claim = await http.post<{
      claimed?: string;
      ok?: boolean;
      txHash?: string;
    }>('/v1/claim', { account_id: 'alice.near' });
    const credit = await http.post<{
      status?: string;
      ok?: boolean;
      txHash?: string;
    }>('/v1/reward', { account_id: 'alice.near', amount: '1000' });

    expect(claim.claimed).toBe('0');
    expect(claim.ok).toBe(true);
    expect(claim.txHash).toBeUndefined();

    expect(credit.status).toBe('credited');
    expect(credit.ok).toBe(true);
    expect(credit.txHash).toBeUndefined();
  });

  it('does not normalize non-mutation GET responses', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ unread: 5 }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    const result = await http.get<{ unread: number }>(
      '/developer/notifications/count'
    );

    expect(result).toEqual({ unread: 5 });
  });

  it('throws RelayExecutionError when the relayer reports an on-chain failure', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          success: false,
          status: 'failure',
          error: 'Direct grant on member-driven group path is not allowed',
          tx_hash: 'rev-tx-hash',
        }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    await expect(
      http.post('/relay/delegate?wait=true', {
        signed_delegate: 'BASE64_BLOB',
      })
    ).rejects.toMatchObject({
      name: 'RelayExecutionError',
      txHash: 'rev-tx-hash',
      message: 'Direct grant on member-driven group path is not allowed',
    });
  });

  it('RelayExecutionError surfaces success:false even without an explicit status', async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          success: false,
          error: 'reverted',
        }),
    });
    const http = new HttpClient({ fetch, apiKey: 'key' });

    await expect(
      http.post('/relay/delegate?wait=true', { signed_delegate: 'X' })
    ).rejects.toBeInstanceOf(RelayExecutionError);
  });
});

describe('executionFailureMessage', () => {
  it('keeps a Failure with no execution text as the generic revert', () => {
    expect(
      executionFailureMessage({
        status: { Failure: { ActionError: {} } },
      })
    ).toBe('Transaction reverted on-chain');
  });

  it('reads the panic text from status.Failure and ignores logs', () => {
    expect(
      executionFailureMessage({
        status: {
          Failure: {
            ActionError: {
              kind: {
                FunctionCallError: {
                  ExecutionError: 'Smart contract panicked: app auth expired',
                },
              },
            },
          },
        },
        logs: ['app auth expired'],
      })
    ).toBe(
      'Transaction reverted on-chain: Smart contract panicked: app auth expired'
    );
  });

  it('does not read the phrase from a successful outcome', () => {
    expect(
      executionFailureMessage({
        status: { SuccessValue: '' },
        logs: ['app auth expired'],
        receipts: [{ result: 'app auth expired' }],
      })
    ).toBeNull();
  });
});
