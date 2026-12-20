// @vitest-environment jsdom
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isProtocolCreateKindChainAvailable } from '@/features/protocol/protocol-propose-chain-filter';
import { useProtocolProposeChainContext } from '@/features/protocol/use-protocol-propose-chain-context';

const DAO = 'governance.onsocial.testnet';

const BOOST_CONTEXT = {
  contractId: 'boost.onsocial.testnet',
  infraPoolYocto: '1',
  ownerId: DAO,
  infraWithdrawAuthority: DAO,
  treasuryDaoAccountId: 'treasury.onsocial.testnet',
  defaultReceiverId: 'treasury.onsocial.testnet',
  canWithdrawBoostInfra: true,
  canSetBoostInfraAuthority: true,
};

const TRANSFER_ASSET = {
  tokenId: '',
  symbol: 'NEAR',
  name: 'NEAR',
  icon: null,
  decimals: 24,
  balanceSmallest: '1',
};

const fetchMock = vi.fn();

function jsonResponse(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function stubDaoContextFetch(overrides?: {
  boostStatus?: number;
  assetsStatus?: number;
  managedStatus?: number;
  socialSpendStatus?: number;
}) {
  fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/governance/dao/boost-infra')) {
      const status = overrides?.boostStatus ?? 200;
      if (status !== 200) {
        return jsonResponse(status, {
          error: 'Boost infra context unavailable',
          context: null,
        });
      }
      return jsonResponse(200, { context: BOOST_CONTEXT });
    }
    if (url.includes('/api/governance/dao/assets')) {
      const status = overrides?.assetsStatus ?? 200;
      if (status !== 200) {
        return jsonResponse(status, { error: 'DAO assets unavailable' });
      }
      return jsonResponse(200, { assets: [TRANSFER_ASSET] });
    }
    if (url.includes('/api/governance/dao/managed-contracts')) {
      const status = overrides?.managedStatus ?? 200;
      if (status !== 200) {
        return jsonResponse(status, { error: 'Managed contracts unavailable' });
      }
      return jsonResponse(200, {
        contracts: [
          {
            contractId: 'boost.onsocial.testnet',
            label: 'Boost',
            transferMethod: 'change_owner',
            transferArgField: 'new_owner',
            gas: 1,
            deposit: '0',
            upgradable: true,
          },
        ],
      });
    }
    if (url.includes('/api/governance/dao/social-spend-treasury')) {
      const status = overrides?.socialSpendStatus ?? 200;
      if (status !== 200) {
        return jsonResponse(status, {
          error: 'Social spend treasury unavailable',
        });
      }
      return jsonResponse(200, {
        context: {
          canFundSeasonPool: true,
          canSetSeasonConfig: true,
          fundableSeasonIds: ['season-two'],
        },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);
}

describe('useProtocolProposeChainContext', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it('keeps Signal, Transfer, and membership listed when boost-infra returns 502', async () => {
    stubDaoContextFetch({ boostStatus: 502 });

    const { result } = renderHook(() =>
      useProtocolProposeChainContext(DAO, true)
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    expect(result.current.chain.boostInfraContext).toBeNull();
    expect(result.current.chain.transferAssetsCount).toBe(1);
    expect(
      isProtocolCreateKindChainAvailable('signal', result.current.chain)
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable('transfer', result.current.chain)
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable('join_self', result.current.chain)
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable('add_member', result.current.chain)
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable('leave_self', result.current.chain)
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable(
        'withdraw_boost_infra',
        result.current.chain
      )
    ).toBe(false);
    expect(
      isProtocolCreateKindChainAvailable(
        'set_boost_infra_authority',
        result.current.chain
      )
    ).toBe(false);
  });

  it.each([
    ['assetsStatus', { assetsStatus: 502 }],
    ['managedStatus', { managedStatus: 502 }],
    ['socialSpendStatus', { socialSpendStatus: 502 }],
  ] as const)('still errors when %s fails', async (_label, overrides) => {
    stubDaoContextFetch(overrides);

    const { result } = renderHook(() =>
      useProtocolProposeChainContext(DAO, true)
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('error');
    });
  });

  it('keeps boost kinds when boost-infra succeeds', async () => {
    stubDaoContextFetch();

    const { result } = renderHook(() =>
      useProtocolProposeChainContext(DAO, true)
    );

    await waitFor(() => {
      expect(result.current.loadState).toBe('ready');
    });

    expect(result.current.chain.boostInfraContext?.canWithdrawBoostInfra).toBe(
      true
    );
    expect(
      isProtocolCreateKindChainAvailable(
        'withdraw_boost_infra',
        result.current.chain
      )
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable(
        'set_boost_infra_authority',
        result.current.chain
      )
    ).toBe(true);
    expect(
      isProtocolCreateKindChainAvailable('signal', result.current.chain)
    ).toBe(true);
  });
});
