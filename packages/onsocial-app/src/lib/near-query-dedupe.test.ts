import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NearRpc, NearRpcResponse } from '@onsocial/rpc';
import {
  resetNearQueryDedupeForTests,
  withInflightQueryDedupe,
} from '@/lib/near-query-dedupe';

function rpc(call: NearRpc['call']): NearRpc {
  return {
    call,
    getActiveUrl: () => 'https://rpc.example',
    resetCircuit: () => {},
  };
}

describe('withInflightQueryDedupe', () => {
  afterEach(() => {
    resetNearQueryDedupeForTests();
  });

  it('shares one in-flight query and always sends other methods', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const call = vi.fn(async () => {
      await gate;
      return {
        jsonrpc: '2.0' as const,
        id: '1',
        result: { ok: true },
      } satisfies NearRpcResponse;
    });
    const client = withInflightQueryDedupe(
      rpc(call as unknown as NearRpc['call'])
    );
    const params = {
      request_type: 'view_account',
      account_id: 'alice.testnet',
    };
    const pending = Promise.all([
      client.call('query', params),
      client.call('query', {
        account_id: 'alice.testnet',
        request_type: 'view_account',
      }),
    ]);
    expect(call).toHaveBeenCalledTimes(1);
    release();
    await pending;

    await client.call('query', params);
    expect(call).toHaveBeenCalledTimes(2);

    await Promise.all([
      client.call('EXPERIMENTAL_tx_status', { tx: '1' }),
      client.call('EXPERIMENTAL_tx_status', { tx: '1' }),
    ]);
    expect(call).toHaveBeenCalledTimes(4);
  });
});
