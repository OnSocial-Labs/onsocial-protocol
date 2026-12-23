import { describe, expect, it, vi } from 'vitest';
import { ScarcesModule } from './index.js';
import { SCARCES_VERBS } from './verbs.js';
import type { HttpClient } from '../../internal/http.js';
import type { StorageProvider } from '../../storage/provider.js';

const HASH_32_RE = /^[A-Za-z0-9+/]{43}=$/;

// ---------------------------------------------------------------------------
// Harness — every write now goes through session-bridge:
//   - simple compose verbs   : POST /compose/prepare/<verb> then /relay/delegate
//   - client-built actions   : POST /relay/delegate (signAndRelay)
//   - FormData upload routes : POST /compose/prepare/<verb> (multipart) then
//                              /relay/delegate (composeFormAndSign).
// ---------------------------------------------------------------------------

interface HttpMock {
  requestForm: ReturnType<typeof vi.fn>;
  post: ReturnType<typeof vi.fn>;
  get: ReturnType<typeof vi.fn>;
  network: 'mainnet';
}

function makeHttp(): HttpMock {
  const mock: HttpMock = {
    requestForm: vi.fn(async (_method: string, path: string) => {
      if (path.startsWith('/compose/prepare/')) {
        const verb = path.replace('/compose/prepare/', '');
        const action: Record<string, unknown> = {
          type:
            verb === 'mint'
              ? 'quick_mint'
              : verb === 'create-collection'
                ? 'create_collection'
                : verb === 'lazy-list'
                  ? 'create_lazy_listing'
                  : 'prepared_stub',
          metadata: { media: 'ipfs://bafyServer' },
        };
        return {
          action,
          target_account: 'scarces.onsocial.near',
          media: {
            cid: 'bafyServer',
            url: 'https://gw/bafyServer',
            size: 100,
            hash: 'h',
          },
        };
      }
      throw new Error(`unexpected requestForm ${path}`);
    }),
    post: vi.fn(async (path: string) => {
      if (path.startsWith('/compose/prepare/')) {
        return {
          action: { type: 'prepared_stub' },
          target_account: 'scarces.onsocial.near',
        };
      }
      if (path.startsWith('/relay/delegate')) {
        return { ok: true, txHash: 'tok-signed' };
      }
      throw new Error(`unexpected POST ${path}`);
    }),
    get: vi.fn(async (path: string) => {
      if (path === '/relay/latest-block') return { block_height: 100 };
      throw new Error(`unexpected GET ${path}`);
    }),
    network: 'mainnet',
  };
  return mock;
}

function makeSessionGetter() {
  const signed: Array<{
    action: Record<string, unknown>;
    targetAccount: string;
    depositYocto?: string;
  }> = [];
  const session = {
    supportsAttachedDeposit: true,
    signComposeDelegate: vi.fn(
      async (args: {
        action: Record<string, unknown>;
        targetContract: string;
        depositYocto?: string | bigint;
      }) => {
        signed.push({
          action: args.action,
          targetAccount: args.targetContract,
          ...(args.depositYocto !== undefined && {
            depositYocto: String(args.depositYocto),
          }),
        });
        return { base64: 'BASE64_DELEGATE_BLOB', nonce: 1 };
      }
    ),
  };
  const getter = () => session as never;
  return { getter, signed };
}

function asHttp(h: HttpMock): HttpClient {
  return h as unknown as HttpClient;
}

function makeStorage(): StorageProvider {
  return {
    upload: vi.fn().mockResolvedValue({
      cid: 'bafyUploaded',
      mime: 'image/png',
      size: 42,
    }),
    uploadJson: vi.fn(),
    url: (cid: string) => `https://gw/${cid}`,
  } as unknown as StorageProvider;
}

function prepareCallPaths(post: ReturnType<typeof vi.fn>): string[] {
  return (post.mock.calls as unknown as Array<[string, unknown]>)
    .map(([p]) => p)
    .filter((p) => p.startsWith('/compose/prepare/'));
}

function prepareBodyFor(
  post: ReturnType<typeof vi.fn>,
  verb: string
): Record<string, unknown> {
  const calls = post.mock.calls as unknown as Array<
    [string, Record<string, unknown>]
  >;
  const call = [...calls]
    .reverse()
    .find(([p]) => p === `/compose/prepare/${verb}`);
  if (!call) throw new Error(`no /compose/prepare/${verb} call`);
  return call[1];
}

describe('ScarcesModule wiring', () => {
  it('exposes the eight sub-namespaces', () => {
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(makeHttp()), getter);
    expect(mod.tokens).toBeDefined();
    expect(mod.collections).toBeDefined();
    expect(mod.market).toBeDefined();
    expect(mod.auctions).toBeDefined();
    expect(mod.offers).toBeDefined();
    expect(mod.lazy).toBeDefined();
    expect(mod.fromPost).toBeDefined();
    expect(mod.apps).toBeDefined();
  });
});

describe('ScarcesModule.tokens — gateway upload route (no storage)', () => {
  it('mint without storage routes through /compose/prepare/mint then /relay/delegate', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    const result = await mod.tokens.mint({ title: 'Genesis' });
    expect(http.requestForm).toHaveBeenCalledWith(
      'POST',
      '/compose/prepare/mint',
      expect.any(FormData)
    );
    expect(signed[0].action.type).toBe('quick_mint');
    expect(signed[0].targetAccount).toBe('scarces.onsocial.near');
    expect(signed[0].depositYocto).toBeUndefined();
    expect(http.post).toHaveBeenCalledWith(
      '/relay/delegate?wait=true',
      expect.objectContaining({ signed_delegate: 'BASE64_DELEGATE_BLOB' })
    );
    expect(result.txHash).toBe('tok-signed');
    expect(result.media?.cid).toBe('bafyServer');
  });

  it('transfer / burn / batchTransfer go through compose/prepare/<verb>', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.tokens.transfer('1', 'b.near');
    await mod.tokens.burn('2');
    await mod.tokens.batchTransfer([{ token_id: '1', receiver_id: 'b.near' }]);
    expect(signed.map((s) => s.depositYocto)).toEqual(['1', '1', '1']);
    expect(prepareCallPaths(http.post)).toEqual([
      '/compose/prepare/transfer',
      '/compose/prepare/burn',
      '/compose/prepare/batch-transfer',
    ]);
    expect(prepareBodyFor(http.post, 'transfer')).toEqual({
      tokenId: '1',
      receiverId: 'b.near',
      memo: undefined,
    });
    expect(prepareBodyFor(http.post, 'burn')).toEqual({
      tokenId: '2',
      collectionId: undefined,
    });
    expect(prepareBodyFor(http.post, 'batch-transfer')).toEqual({
      transfers: [{ token_id: '1', receiver_id: 'b.near' }],
    });
  });
});

describe('ScarcesModule.tokens — local-upload path (storage configured)', () => {
  it('mint with image + storage uploads locally and submits via /relay/delegate', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter, undefined, storage);
    const file = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });
    await mod.tokens.mint({ title: 'Local', image: file });

    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(http.requestForm).not.toHaveBeenCalled();
    expect(signed[0]).toEqual({
      action: {
        type: 'quick_mint',
        metadata: {
          title: 'Local',
          media: 'https://gw/bafyUploaded',
          media_hash: expect.stringMatching(HASH_32_RE),
        },
      },
      targetAccount: 'scarces.onsocial.near',
    });
  });

  it('mint with mediaCid stays on the multipart prepare path even when image is present', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter, undefined, storage);
    const file = new Blob([new Uint8Array([4, 5, 6])], { type: 'image/png' });
    await mod.tokens.mint({
      title: 'PreUploaded',
      mediaCid: 'bafyExisting',
      image: file,
    });
    expect(storage.upload).not.toHaveBeenCalled();
    expect(http.requestForm).toHaveBeenCalledTimes(1);
    expect(http.requestForm).toHaveBeenCalledWith(
      'POST',
      '/compose/prepare/mint',
      expect.any(FormData)
    );
  });
});

type WalletDollarTx = {
  actions: Array<{
    deposit: string;
    args: { request: { action: Record<string, unknown> } };
  }>;
};

describe('ScarcesModule.collections', () => {
  it('create without storage routes through /compose/prepare/create-collection then /relay/delegate', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.create({
      collectionId: 'g',
      totalSupply: 10,
      title: 'G',
    });
    expect(http.requestForm).toHaveBeenCalledWith(
      'POST',
      '/compose/prepare/create-collection',
      expect.any(FormData)
    );
    expect(signed[0].action.type).toBe('create_collection');
    expect(signed[0].depositYocto).toBeUndefined();
    expect(signed[0].targetAccount).toBe('scarces.onsocial.near');
  });

  it('create with image + storage uploads locally and submits the action', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter, undefined, storage);
    const file = new Blob([new Uint8Array([1])], { type: 'image/png' });
    await mod.collections.create({
      collectionId: 'g',
      totalSupply: 10,
      title: 'G',
      priceNear: '1',
      image: file,
    });
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(signed[0].action.type).toBe('create_collection');
    expect((signed[0].action as Record<string, unknown>).collection_id).toBe(
      'g'
    );
    const metadataTemplate = JSON.parse(
      (signed[0].action as Record<string, unknown>).metadata_template as string
    ) as Record<string, unknown>;
    expect(metadataTemplate.media).toBe('https://gw/bafyUploaded');
    expect(metadataTemplate.media_hash).toEqual(
      expect.stringMatching(HASH_32_RE)
    );
    expect(signed[0].targetAccount).toBe('scarces.onsocial.near');
  });

  it('create with a pinned cover stores the storage URL', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter, undefined, storage);
    const mediaHash = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    await mod.collections.create({
      collectionId: 'g',
      totalSupply: 1,
      title: 'G',
      mediaCid: 'bafyPinned',
      mediaHash,
    });
    expect(storage.upload).not.toHaveBeenCalled();
    const metadataTemplate = JSON.parse(
      (signed[0].action as Record<string, unknown>).metadata_template as string
    ) as Record<string, unknown>;
    expect(metadataTemplate.media).toBe('https://gw/bafyPinned');
    expect(metadataTemplate.media_hash).toBe(mediaHash);
  });

  it('create with a dollar price batches the sticker into one wallet confirmation', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter } = makeSessionGetter();
    const signer = vi.fn(async (_tx: WalletDollarTx) => ({
      txHash: 'dollar-drop',
    }));
    const mod = new ScarcesModule(
      asHttp(http),
      getter,
      undefined,
      storage,
      () => ({ kind: 'wallet', signer }) as never
    );
    const file = new Blob([new Uint8Array([1])], { type: 'image/png' });
    await mod.collections.create({
      collectionId: 'g',
      totalSupply: 10,
      title: 'G',
      priceUsd: '50',
      image: file,
    });
    expect(signer).toHaveBeenCalledTimes(1);
    const tx = signer.mock.calls[0]![0];
    expect(tx.actions).toHaveLength(2);
    expect(tx.actions[0]?.args.request.action).toEqual(
      expect.objectContaining({
        type: 'create_collection',
        price_near: '0',
      })
    );
    expect(tx.actions[1]?.args.request.action).toEqual({
      type: 'update_collection_price',
      collection_id: 'g',
      new_price_near: '1',
      usd_e6: '50000000',
    });
    expect(tx.actions[1]?.deposit).toBe('1');
    expect(http.requestForm).not.toHaveBeenCalled();
  });

  it('create with a dollar price batches a gateway-composed drop', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const signer = vi.fn(async (_tx: WalletDollarTx) => ({
      txHash: 'dollar-gateway',
    }));
    const mod = new ScarcesModule(
      asHttp(http),
      getter,
      undefined,
      undefined,
      () => ({ kind: 'wallet', signer }) as never
    );
    await mod.collections.create({
      collectionId: 'g',
      totalSupply: 10,
      title: 'G',
      priceUsd: '12.5',
    });
    expect(http.requestForm).toHaveBeenCalledWith(
      'POST',
      '/compose/prepare/create-collection',
      expect.any(FormData)
    );
    const tx = signer.mock.calls[0]![0];
    expect(tx.actions[0]?.args.request.action.type).toBe('create_collection');
    expect(tx.actions[1]?.args.request.action).toEqual({
      type: 'update_collection_price',
      collection_id: 'g',
      new_price_near: '1',
      usd_e6: '12500000',
    });
  });

  it('create with a dollar price refuses a session that cannot batch', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await expect(
      mod.collections.create({
        collectionId: 'g',
        totalSupply: 10,
        title: 'G',
        priceUsd: '12',
      })
    ).rejects.toThrow(/dollar price/);
    expect(http.requestForm).not.toHaveBeenCalled();
  });

  it('mintFrom / purchaseFrom / airdrop / pause / resume / delete go through compose/prepare/*', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.mintFrom('g', 1);
    await mod.collections.purchaseFrom('g', '1', 1);
    await mod.collections.airdrop('g', ['a.near']);
    await mod.collections.pause('g');
    await mod.collections.resume('g');
    await mod.collections.delete('g');
    expect(signed.map((s) => s.depositYocto)).toEqual([
      undefined,
      undefined,
      undefined,
      '1',
      '1',
      '1',
    ]);
    expect(prepareCallPaths(http.post)).toEqual([
      '/compose/prepare/mint-from-collection',
      '/compose/prepare/purchase-from-collection',
      '/compose/prepare/airdrop-from-collection',
      '/compose/prepare/pause-collection',
      '/compose/prepare/resume-collection',
      '/compose/prepare/delete-collection',
    ]);
  });
});

describe('ScarcesModule.market', () => {
  it('sell / delist / purchase route through compose/prepare/*', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.market.sell({ tokenId: '1', priceNear: '1' });
    await mod.market.delist('1');
    await mod.market.purchase('1');
    expect(prepareCallPaths(http.post)).toEqual([
      '/compose/prepare/list-native-scarce',
      '/compose/prepare/delist-native-scarce',
      '/compose/prepare/purchase-native-scarce',
    ]);
  });
});

describe('ScarcesModule.auctions', () => {
  it('start / placeBid / settle / cancel route through compose/prepare/*', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.auctions.start({
      tokenId: '1',
      reservePriceNear: '1',
      minBidIncrementNear: '0.1',
    });
    await mod.auctions.placeBid('1', '1');
    await mod.auctions.settle('1');
    await mod.auctions.cancel('1');
    expect(prepareCallPaths(http.post)).toEqual([
      '/compose/prepare/list-auction',
      '/compose/prepare/place-bid',
      '/compose/prepare/settle-auction',
      '/compose/prepare/cancel-auction',
    ]);
  });
});

describe('ScarcesModule.offers', () => {
  it('make / cancel / accept (token + collection) route through compose/prepare/*', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.offers.make({ tokenId: '1', amountNear: '1' });
    await mod.offers.cancel('1');
    await mod.offers.accept('1', 'b.near');
    await mod.offers.makeCollection({ collectionId: 'g', amountNear: '1' });
    await mod.offers.cancelCollection('g');
    await mod.offers.acceptCollection('g', '1', 'b.near');
    expect(prepareCallPaths(http.post)).toEqual([
      '/compose/prepare/make-offer',
      '/compose/prepare/cancel-offer',
      '/compose/prepare/accept-offer',
      '/compose/prepare/make-collection-offer',
      '/compose/prepare/cancel-collection-offer',
      '/compose/prepare/accept-collection-offer',
    ]);
  });
});

describe('ScarcesModule.lazy', () => {
  it('create without storage routes through /compose/prepare/lazy-list then /relay/delegate', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.lazy.create({ title: 'L', priceNear: '5' });
    expect(http.requestForm).toHaveBeenCalledWith(
      'POST',
      '/compose/prepare/lazy-list',
      expect.any(FormData)
    );
    expect(signed[0].action.type).toBe('create_lazy_listing');
    expect(signed[0].targetAccount).toBe('scarces.onsocial.near');
  });

  it('create with image + storage uploads locally and submits action', async () => {
    const http = makeHttp();
    const storage = makeStorage();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter, undefined, storage);
    const file = new Blob([new Uint8Array([1])], { type: 'image/png' });
    await mod.lazy.create({ title: 'L', priceNear: '5', image: file });
    expect(storage.upload).toHaveBeenCalledTimes(1);
    expect(signed[0].action.type).toBe('create_lazy_listing');
    expect(
      (
        (signed[0].action as Record<string, unknown>).metadata as Record<
          string,
          unknown
        >
      ).media
    ).toBe('https://gw/bafyUploaded');
    expect(
      (
        (signed[0].action as Record<string, unknown>).metadata as Record<
          string,
          unknown
        >
      ).media_hash
    ).toEqual(expect.stringMatching(HASH_32_RE));
  });

  it('purchase routes through /compose/prepare/purchase-lazy-list', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.lazy.purchase('abc');
    expect(prepareBodyFor(http.post, SCARCES_VERBS.PURCHASE_LAZY_LIST)).toEqual(
      { listingId: 'abc', quantity: 1 }
    );
  });

  it('cancel routes through /compose/prepare/cancel-lazy-list', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.lazy.cancel('abc');
    expect(prepareBodyFor(http.post, 'cancel-lazy-list')).toEqual({
      listingId: 'abc',
    });
  });
});

describe('ScarcesModule.tokens — lifecycle helpers', () => {
  it('renew', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.tokens.renew('t1', 'col1', 1234);
    expect(prepareBodyFor(http.post, 'renew-token')).toEqual({
      tokenId: 't1',
      collectionId: 'col1',
      newExpiresAt: 1234,
    });
  });

  it('redeem', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.tokens.redeem('t1', 'col1');
    expect(prepareBodyFor(http.post, 'redeem-token')).toEqual({
      tokenId: 't1',
      collectionId: 'col1',
    });
  });

  it('revoke', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.tokens.revoke('t1', 'col1', 'spam');
    expect(prepareBodyFor(http.post, 'revoke-token')).toEqual({
      tokenId: 't1',
      collectionId: 'col1',
      memo: 'spam',
    });
  });

  it('claimRefund', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.tokens.claimRefund('t1', 'col1');
    expect(prepareBodyFor(http.post, 'claim-refund')).toEqual({
      tokenId: 't1',
      collectionId: 'col1',
    });
  });
});

describe('ScarcesModule.collections — management helpers', () => {
  it('updatePrice', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.updatePrice('col1', '2.5');
    expect(signed[0].depositYocto).toBe('1');
    expect(prepareBodyFor(http.post, 'update-collection-price')).toEqual({
      collectionId: 'col1',
      newPriceNear: '2.5',
    });
  });

  it('updateTiming', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.updateTiming('col1', { startTime: 1, endTime: 2 });
    expect(prepareBodyFor(http.post, 'update-collection-timing')).toEqual({
      collectionId: 'col1',
      startTime: 1,
      endTime: 2,
    });
  });

  it('setAllowlist', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.setAllowlist('col1', [
      { account_id: 'alice.near', allocation: 3 },
    ]);
    expect(prepareBodyFor(http.post, 'set-allowlist')).toEqual({
      collectionId: 'col1',
      entries: [{ account_id: 'alice.near', allocation: 3 }],
    });
  });

  it('removeFromAllowlist', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.removeFromAllowlist('col1', ['a.near', 'b.near']);
    expect(prepareBodyFor(http.post, 'remove-from-allowlist')).toEqual({
      collectionId: 'col1',
      accounts: ['a.near', 'b.near'],
    });
  });

  it('addRedeemer', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.addRedeemer('col1', 'door.near');
    expect(prepareBodyFor(http.post, 'add-redeemer')).toEqual({
      collectionId: 'col1',
      accountId: 'door.near',
    });
  });

  it('removeRedeemer', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.removeRedeemer('col1', 'door.near');
    expect(prepareBodyFor(http.post, 'remove-redeemer')).toEqual({
      collectionId: 'col1',
      accountId: 'door.near',
    });
  });

  it('setRedeemers', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.setRedeemers('col1', ['door.near', 'staff.near']);
    expect(prepareBodyFor(http.post, 'set-redeemers')).toEqual({
      collectionId: 'col1',
      accountIds: ['door.near', 'staff.near'],
    });
  });

  it('setMetadata', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.setMetadata('col1', '{"x":1}');
    expect(prepareBodyFor(http.post, 'set-collection-metadata')).toEqual({
      collectionId: 'col1',
      metadata: '{"x":1}',
    });
  });

  it('updateTemplateExpiry', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.updateTemplateExpiry('col1', 1_800_000_000_000);
    expect(
      prepareBodyFor(http.post, 'update-collection-template-expiry')
    ).toEqual({
      collectionId: 'col1',
      expiresAtMs: 1_800_000_000_000,
    });
  });

  it('updateTemplateExpiry can move a future start', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.updateTemplateExpiry(
      'col1',
      1_800_000_000_000,
      1_760_000_000_000
    );
    expect(
      prepareBodyFor(http.post, 'update-collection-template-expiry')
    ).toEqual({
      collectionId: 'col1',
      expiresAtMs: 1_800_000_000_000,
      startsAtMs: 1_760_000_000_000,
    });
  });

  it('postponeWithSale signs both moves in one wallet confirmation', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const signer = vi.fn(async () => ({ txHash: 'postpone-sale' }));
    const mod = new ScarcesModule(
      asHttp(http),
      getter,
      undefined,
      undefined,
      () => ({ kind: 'wallet', signer })
    );
    await mod.collections.postponeWithSale('col1', {
      expiresAtMs: 1_800_000_000_000,
      startsAtMs: 1_799_000_000_000,
      saleStartTime: 1_700_000_000_000_000_000,
      saleEndTime: 1_800_000_000_000_000_000,
    });
    expect(
      prepareBodyFor(http.post, 'update-collection-template-expiry')
    ).toEqual({
      collectionId: 'col1',
      expiresAtMs: 1_800_000_000_000,
      startsAtMs: 1_799_000_000_000,
    });
    expect(prepareBodyFor(http.post, 'update-collection-timing')).toEqual({
      collectionId: 'col1',
      startTime: 1_700_000_000_000_000_000,
      endTime: 1_800_000_000_000_000_000,
    });
    expect(signer).toHaveBeenCalledTimes(1);
    const tx = signer.mock.calls[0]![0] as {
      actions: Array<{ gas: string; deposit: string }>;
    };
    expect(tx.actions).toHaveLength(2);
    const totalGas = tx.actions.reduce((sum, a) => sum + BigInt(a.gas), 0n);
    expect(totalGas <= 300_000_000_000_000n).toBe(true);
    expect(tx.actions.every((a) => a.deposit === '1')).toBe(true);
  });

  it('postponeWithSale leaves a missing sale open unset', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const signer = vi.fn(async () => ({ txHash: 'postpone-sale' }));
    const mod = new ScarcesModule(
      asHttp(http),
      getter,
      undefined,
      undefined,
      () => ({ kind: 'wallet', signer })
    );
    await mod.collections.postponeWithSale('col1', {
      expiresAtMs: 1_800_000_000_000,
      saleEndTime: 1_800_000_000_000_000_000,
    });
    expect(prepareBodyFor(http.post, 'update-collection-timing')).toEqual({
      collectionId: 'col1',
      endTime: 1_800_000_000_000_000_000,
    });
  });

  it('setAppMetadata', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.setAppMetadata('app1', 'col1', null);
    expect(prepareBodyFor(http.post, 'set-collection-app-metadata')).toEqual({
      appId: 'app1',
      collectionId: 'col1',
      metadata: null,
    });
  });

  it('cancel', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    // Zero-pool cancel uses 1-yocto confirmation (gateway-safe). Funded
    // refunds attach depositYocto via wallet broadcast in the app.
    await mod.collections.cancel('col1', '0.5', {
      refundDeadlineNs: 99,
    });
    expect(signed[0].depositYocto).toBe('1');
    expect(prepareBodyFor(http.post, 'cancel-collection')).toEqual({
      collectionId: 'col1',
      refundPerTokenNear: '0.5',
      refundDeadlineNs: 99,
    });
  });

  it('withdrawUnclaimedRefunds', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.collections.withdrawUnclaimedRefunds('col1');
    expect(prepareBodyFor(http.post, 'withdraw-unclaimed-refunds')).toEqual({
      collectionId: 'col1',
    });
  });
});

describe('ScarcesModule.market — management helpers', () => {
  it('updateSalePrice', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.market.updateSalePrice('scarces.near', 't1', '7');
    expect(prepareBodyFor(http.post, 'update-sale-price')).toEqual({
      scarceContractId: 'scarces.near',
      tokenId: 't1',
      priceNear: '7',
    });
  });

  it('updateSalePrice keeps a dollar sticker', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.market.updateSalePrice('scarces.near', 't1', '1', {
      priceUsd: '1',
    });
    expect(prepareBodyFor(http.post, 'update-sale-price')).toEqual({
      scarceContractId: 'scarces.near',
      tokenId: 't1',
      priceUsd: '1',
    });
  });

  it('delistExternal', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.market.delistExternal('scarces.near', 't1');
    expect(prepareBodyFor(http.post, 'delist-external-scarce')).toEqual({
      scarceContractId: 'scarces.near',
      tokenId: 't1',
    });
  });
});

describe('ScarcesModule.apps', () => {
  it('register', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.register('app1', { primarySaleBps: 250, curated: true });
    expect(signed[0].depositYocto).toBe('1');
    expect(prepareBodyFor(http.post, 'register-app')).toEqual({
      appId: 'app1',
      primarySaleBps: 250,
      curated: true,
    });
  });

  it('setConfig', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.setConfig('app1', { metadata: 'x' });
    expect(signed[0].depositYocto).toBe('1');
    expect(prepareBodyFor(http.post, 'set-app-config')).toEqual({
      appId: 'app1',
      metadata: 'x',
    });
  });

  it('fundPool', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.fundPool('app1');
    expect(prepareBodyFor(http.post, 'fund-app-pool')).toEqual({
      appId: 'app1',
    });
  });

  it('withdrawPool', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.withdrawPool('app1', '1');
    expect(prepareBodyFor(http.post, 'withdraw-app-pool')).toEqual({
      appId: 'app1',
      amountNear: '1',
    });
  });

  it('transferOwnership', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.transferOwnership('app1', 'new.near');
    expect(prepareBodyFor(http.post, 'transfer-app-ownership')).toEqual({
      appId: 'app1',
      newOwner: 'new.near',
    });
    await mod.apps.transferOwnership('app1', 'new.near', {
      stayAs: 'moderator',
    });
    expect(prepareBodyFor(http.post, 'transfer-app-ownership')).toEqual({
      appId: 'app1',
      newOwner: 'new.near',
      stayAs: 'moderator',
    });
    await mod.apps.transferOwnership('app1', 'new.near', {
      stayAs: 'approved_creator',
    });
    expect(prepareBodyFor(http.post, 'transfer-app-ownership')).toEqual({
      appId: 'app1',
      newOwner: 'new.near',
      stayAs: 'approved_creator',
    });
  });

  it('addModerator', async () => {
    const http = makeHttp();
    const { getter, signed } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.addModerator('app1', 'mod.near');
    expect(signed[0].depositYocto).toBe('1');
    expect(prepareBodyFor(http.post, 'add-moderator')).toEqual({
      appId: 'app1',
      accountId: 'mod.near',
    });
  });

  it('makeModerator is addModerator (contract drops creator seat)', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.makeModerator('app1', 'creator.near');
    expect(prepareBodyFor(http.post, 'add-moderator')).toEqual({
      appId: 'app1',
      accountId: 'creator.near',
    });
  });

  it('makeApprovedCreator is addApprovedCreator (contract drops mod seat)', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.makeApprovedCreator('app1', 'mod.near');
    expect(prepareBodyFor(http.post, 'add-approved-creator')).toEqual({
      appId: 'app1',
      accountId: 'mod.near',
    });
  });

  it('removeModerator', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.removeModerator('app1', 'mod.near');
    expect(prepareBodyFor(http.post, 'remove-moderator')).toEqual({
      appId: 'app1',
      accountId: 'mod.near',
    });
  });

  it('banCollection', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.banCollection('app1', 'col1', 'spam');
    expect(prepareBodyFor(http.post, 'ban-collection')).toEqual({
      appId: 'app1',
      collectionId: 'col1',
      reason: 'spam',
    });
  });

  it('unbanCollection', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const mod = new ScarcesModule(asHttp(http), getter);
    await mod.apps.unbanCollection('app1', 'col1');
    expect(prepareBodyFor(http.post, 'unban-collection')).toEqual({
      appId: 'app1',
      collectionId: 'col1',
    });
  });

  it('requestPublish wallet calls attach 100 TGas, not the 300 ceiling', async () => {
    const http = makeHttp();
    const { getter } = makeSessionGetter();
    const signer = vi.fn(async () => ({ txHash: 'pub-req' }));
    const mod = new ScarcesModule(
      asHttp(http),
      getter,
      undefined,
      undefined,
      () => ({
        kind: 'wallet',
        signer,
      })
    );
    await mod.apps.requestPublish('app1', 'hi');
    expect(prepareBodyFor(http.post, 'request-publish')).toEqual({
      appId: 'app1',
      message: 'hi',
    });
    expect(signer).toHaveBeenCalledTimes(1);
    const tx = signer.mock.calls[0]![0] as {
      actions: Array<{ gas: string; deposit: string; methodName: string }>;
    };
    expect(tx.actions[0]?.methodName).toBe('execute');
    expect(tx.actions[0]?.deposit).toBe('1');
    expect(tx.actions[0]?.gas).toBe('100000000000000');
  });
});
