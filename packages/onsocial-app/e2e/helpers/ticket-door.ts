import type { Page } from '@playwright/test';

function contractViewResult(value: unknown) {
  const bytes = Array.from(Buffer.from(JSON.stringify(value ?? null), 'utf8'));
  return {
    jsonrpc: '2.0',
    id: 'onsocial-bff',
    result: { result: bytes },
  };
}

export type TicketDoorTokenStatusStub = {
  tokenId: string;
  ownerId: string;
  creatorId?: string;
  collectionId: string;
  title?: string;
  redeemCount?: number;
  maxRedeems?: number;
};

/**
 * Door / Redeem lookup reads `get_token_status` and the holder access-key list.
 * Other NEAR views answer empty so staff access can fall through to graph creator.
 */
export async function stubTicketDoorNearRpc(
  page: Page,
  opts: {
    tokenStatus: TicketDoorTokenStatusStub;
    ownerAccessKeys: string[];
  }
): Promise<void> {
  const {
    tokenId,
    ownerId,
    creatorId = ownerId,
    collectionId,
    title = 'Counter Coupon',
    redeemCount = 0,
    maxRedeems = 1,
  } = opts.tokenStatus;

  await page.route('**/api/near/rpc', async (route) => {
    const body = route.request().postDataJSON() as {
      params?: {
        request_type?: string;
        method_name?: string;
        account_id?: string;
      };
    };
    const params = body.params;
    if (
      params?.request_type === 'call_function' &&
      params.method_name === 'get_token_status'
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          contractViewResult({
            token_id: tokenId,
            owner_id: ownerId,
            creator_id: creatorId,
            minter_id: ownerId,
            collection_id: collectionId,
            metadata: { title, media: null },
            is_valid: true,
            is_revoked: false,
            is_expired: false,
            is_fully_redeemed: false,
            is_refunded: false,
            redeem_count: redeemCount,
            max_redeems: maxRedeems,
          })
        ),
      });
      return;
    }
    if (
      params?.request_type === 'view_access_key_list' &&
      params.account_id === ownerId
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'onsocial-bff',
          result: {
            keys: opts.ownerAccessKeys.map((publicKey) => ({
              public_key: publicKey,
              access_key: { nonce: 1, permission: 'FullAccess' },
            })),
          },
        }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(contractViewResult(null)),
    });
  });
}

/** Opt-in redeem rows for Door log E2E — register after `stubCollectionPageGraph`. */
export async function stubDoorLogRedeemGraph(
  page: Page,
  opts: {
    collectionId: string;
    tokenId: string;
    guestId: string;
    staffId: string;
    guestName?: string;
    staffName?: string;
  }
): Promise<void> {
  const blockTimestamp = Date.now() * 1_000_000;
  const guestName = opts.guestName ?? 'Maya Chen';
  const staffName = opts.staffName ?? 'Door Staff';

  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    try {
      query = String((JSON.parse(raw) as { query?: string }).query ?? '');
    } catch {
      query = raw;
    }

    if (query.includes('ScarcesEvents')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesEvents: [
              {
                eventType: 'SCARCE_UPDATE',
                operation: 'redeem',
                author: opts.staffId,
                blockHeight: 42,
                blockTimestamp,
                tokenId: opts.tokenId,
                collectionId: opts.collectionId,
                listingId: null,
                ownerId: opts.guestId,
                creatorId: null,
                buyerId: null,
                sellerId: null,
                bidder: null,
                accountId: null,
                appId: null,
                scarceContractId: null,
                amount: null,
                price: null,
                oldPrice: null,
                newPrice: null,
                bidAmount: null,
                marketplaceFee: null,
                appPoolAmount: null,
                creatorPayment: null,
                usdE6: null,
                quantity: null,
                totalSupply: null,
                redeemCount: 1,
                maxRedeems: 1,
                reservePrice: null,
                buyNowPrice: null,
                expiresAt: null,
                reason: null,
                memo: null,
                extraData: null,
              },
            ],
          },
        }),
      });
      return;
    }

    if (query.includes('ProfileStatsBatch')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            profileSearch: [
              { accountId: opts.staffId, name: staffName, avatar: null },
              { accountId: opts.guestId, name: guestName, avatar: null },
            ],
            profileKinds: [],
            reputationScores: [],
          },
        }),
      });
      return;
    }

    await route.fallback();
  });
}