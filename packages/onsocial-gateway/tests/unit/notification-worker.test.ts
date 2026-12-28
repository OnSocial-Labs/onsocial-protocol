import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Client } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import * as blocks from '../../src/services/blocks/index.js';
import { sourcePostPathFromScarceExtra } from '../../src/services/notifications/scarce-token-records.js';
import {
  NotificationWorker,
  mapAppNotificationEventNotifications,
  mapBoostEventNotifications,
  mapDataUpdateNotifications,
  mapGroupInviteNotification,
  mapGroupProposalNotifications,
  mapRewardsEventNotifications,
  mapScarcesEventNotifications,
  mapSocialSpendNotifications,
  inboundNotificationSuppressed,
  isInboundBlockCheckUnavailable,
  sourceRetryDelayMs,
  lookupPriorEndorsementOperation,
  extractReactionTargetPath,
  postSnippetFromValue,
  shouldNotifyEndorsementSet,
} from '../../src/services/notifications/worker.js';

// ── Helpers ────────────────────────────────────────────────────────────────

function makeDataUpdate(
  overrides: Partial<Parameters<typeof mapDataUpdateNotifications>[0]> = {}
): Parameters<typeof mapDataUpdateNotifications>[0] {
  return {
    id: 'du-default',
    block_height: 100,
    block_timestamp: '1730000000000000000',
    receipt_id: 'rcpt-default',
    operation: 'set',
    author: 'alice.testnet',
    path: 'alice/post/main',
    value: '{"type":"md"}',
    account_id: 'alice.testnet',
    data_type: 'post',
    data_id: 'main',
    group_id: null,
    target_account: null,
    parent_path: null,
    parent_author: null,
    ref_path: null,
    ref_author: null,
    ref_type: null,
    extra_data: null,
    ...overrides,
  };
}

function makeScarcesEvent(
  overrides: Partial<Parameters<typeof mapScarcesEventNotifications>[0]> = {}
): Parameters<typeof mapScarcesEventNotifications>[0] {
  return {
    id: 'sc-default',
    block_height: 400,
    block_timestamp: '1730000007000000000',
    receipt_id: 'rcpt-default',
    event_type: 'SCARCE_UPDATE',
    operation: 'purchase',
    author: 'market.testnet',
    token_id: 'scarce-1',
    collection_id: 'collection-1',
    listing_id: 'listing-1',
    owner_id: 'seller.testnet',
    creator_id: 'creator.testnet',
    buyer_id: 'buyer.testnet',
    seller_id: 'seller.testnet',
    bidder: null,
    winner_id: null,
    sender_id: null,
    receiver_id: null,
    account_id: null,
    amount: '500',
    price: '500',
    bid_amount: null,
    app_id: 'portal',
    scarce_contract_id: 'scarces.onsocial.testnet',
    memo: null,
    token_ids: null,
    receivers: null,
    quantity: null,
    ...overrides,
  };
}

function scarcesDirectory(options?: {
  ownerId?: string | null;
  collectionId?: string | null;
  creatorId?: string | null;
}) {
  return {
    async ownerByToken() {
      return {
        ownerId: options?.ownerId ?? 'seller.testnet',
        collectionId: options?.collectionId ?? 'collection-1',
      };
    },
    async creatorByCollection() {
      return options?.creatorId ?? 'creator.testnet';
    },
  };
}

function makeBoostEvent(
  overrides: Partial<Parameters<typeof mapBoostEventNotifications>[0]> = {}
): Parameters<typeof mapBoostEventNotifications>[0] {
  return {
    id: 'boost-default',
    block_height: 350,
    block_timestamp: '1730000006500000000',
    receipt_id: 'rcpt-boost-default',
    account_id: 'alice.testnet',
    event_type: 'BOOST_LOCK',
    success: true,
    amount: '1000000000000000000',
    effective_boost: '2000000000000000000',
    months: 6,
    new_months: null,
    new_effective_boost: null,
    infra_share: null,
    rewards_share: null,
    deposit: null,
    ...overrides,
  };
}

describe('mapDataUpdateNotifications', () => {
  it('maps replies, quotes, and reposts from post writes', () => {
    const notifications = mapDataUpdateNotifications({
      id: 'du-1',
      block_height: 101,
      block_timestamp: '1730000000000000000',
      receipt_id: 'rcpt-1',
      operation: 'set',
      author: 'alice.testnet',
      path: 'alice/post/main',
      value: '{"type":"md"}',
      account_id: 'alice.testnet',
      data_type: 'post',
      data_id: 'main',
      group_id: null,
      target_account: null,
      parent_path: 'bob/post/root',
      parent_author: 'bob.testnet',
      ref_path: 'carol/post/root',
      ref_author: 'carol.testnet',
      ref_type: null,
      extra_data: null,
    });

    expect(notifications).toHaveLength(2);
    expect(
      notifications.map((notification) => notification.notificationType)
    ).toEqual(['reply', 'quote']);
    expect(notifications.map((notification) => notification.recipient)).toEqual(
      ['bob.testnet', 'carol.testnet']
    );

    const repostNotifications = mapDataUpdateNotifications({
      id: 'du-1b',
      block_height: 101,
      block_timestamp: '1730000000000000000',
      receipt_id: 'rcpt-1b',
      operation: 'set',
      author: 'alice.testnet',
      path: 'alice/post/share',
      value: '{"refType":"repost","text":""}',
      account_id: 'alice.testnet',
      data_type: 'post',
      data_id: 'share',
      group_id: null,
      target_account: null,
      parent_path: null,
      parent_author: null,
      ref_path: 'carol/post/root',
      ref_author: 'carol.testnet',
      ref_type: 'repost',
      extra_data: null,
    });
    expect(repostNotifications.map((n) => n.notificationType)).toEqual([
      'repost',
    ]);
  });

  it('seals a first-line snippet from post text', () => {
    expect(postSnippetFromValue('{"text":"Nice take"}')).toBe('Nice take');
    expect(postSnippetFromValue('{"type":"md"}')).toBeNull();
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        value: '{"text":"Nice take"}',
        parent_author: 'bob.testnet',
        parent_path: 'bob/post/root',
        ref_author: null,
        ref_path: null,
      })
    );
    expect(notifications[0]?.context).toMatchObject({ snippet: 'Nice take' });
  });

  it('maps reactions and standings to the target account', () => {
    const reactionNotifications = mapDataUpdateNotifications({
      id: 'du-2',
      block_height: 102,
      block_timestamp: '1730000001000000000',
      receipt_id: 'rcpt-2',
      operation: 'set',
      author: 'alice.testnet',
      path: 'alice/reaction/bob.testnet/post/42',
      value: 'like',
      account_id: 'alice.testnet',
      data_type: 'reaction',
      data_id: null,
      group_id: null,
      target_account: 'bob.testnet',
      parent_path: null,
      parent_author: null,
      ref_path: null,
      ref_author: null,
      extra_data: null,
    });

    const standingNotifications = mapDataUpdateNotifications({
      id: 'du-3',
      block_height: 103,
      block_timestamp: '1730000002000000000',
      receipt_id: 'rcpt-3',
      operation: 'set',
      author: 'alice.testnet',
      path: 'alice/standing/bob.testnet',
      value: '{"standing":"support"}',
      account_id: 'alice.testnet',
      data_type: 'standing',
      data_id: null,
      group_id: null,
      target_account: 'bob.testnet',
      parent_path: null,
      parent_author: null,
      ref_path: null,
      ref_author: null,
      extra_data: null,
    });

    expect(reactionNotifications).toHaveLength(1);
    expect(reactionNotifications[0]?.notificationType).toBe('reaction');
    expect(reactionNotifications[0]?.recipient).toBe('bob.testnet');
    expect(reactionNotifications[0]?.context).toMatchObject({
      reactionTargetPath: 'bob.testnet/post/42',
    });
    expect(
      extractReactionTargetPath('carol.near/reaction/alice.near/like/post/9')
    ).toBe('alice.near/post/9');
    expect(
      extractReactionTargetPath(
        'carol.near/reaction/alice.near/like/groups/dao/content/post/g1'
      )
    ).toBe('alice.near/groups/dao/content/post/g1');
    expect(
      extractReactionTargetPath('alice/reaction/bob.testnet/post/42')
    ).toBe('bob.testnet/post/42');
    expect(standingNotifications).toHaveLength(1);
    expect(standingNotifications[0]?.notificationType).toBe('standing_new');

    const endorsementNotifications = mapDataUpdateNotifications({
      id: 'du-4',
      block_height: 104,
      block_timestamp: '1730000003000000000',
      receipt_id: 'rcpt-4',
      operation: 'set',
      author: 'alice.testnet',
      path: 'alice.testnet/endorsement/bob.testnet/design',
      value: '{"v":1,"since":1,"topic":"design","note":"Shipped it."}',
      account_id: 'alice.testnet',
      data_type: 'endorsement',
      data_id: null,
      group_id: null,
      target_account: 'bob.testnet',
      parent_path: null,
      parent_author: null,
      ref_path: null,
      ref_author: null,
      extra_data: null,
    });

    expect(endorsementNotifications).toHaveLength(1);
    expect(endorsementNotifications[0]?.notificationType).toBe(
      'endorsement_new'
    );
    expect(endorsementNotifications[0]?.recipient).toBe('bob.testnet');
    expect(endorsementNotifications[0]?.context).toMatchObject({
      targetAccount: 'bob.testnet',
      topic: 'design',
      note: 'Shipped it.',
      snippet: 'Shipped it.',
    });
  });

  it('skips endorsement_new when the same path was already set', () => {
    expect(shouldNotifyEndorsementSet('set')).toBe(false);
    expect(shouldNotifyEndorsementSet('remove')).toBe(true);
    expect(shouldNotifyEndorsementSet(null)).toBe(true);

    const edit = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'du-4b',
        data_type: 'endorsement',
        path: 'alice.testnet/endorsement/bob.testnet/design',
        value: '{"v":1,"topic":"design","note":"Edited note."}',
        target_account: 'bob.testnet',
      }),
      { priorEndorsementOperation: 'set' }
    );
    expect(edit).toHaveLength(0);

    const readd = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'du-4c',
        data_type: 'endorsement',
        path: 'alice.testnet/endorsement/bob.testnet/design',
        value: '{"v":1,"topic":"design","note":"Back again."}',
        target_account: 'bob.testnet',
      }),
      { priorEndorsementOperation: 'remove' }
    );
    expect(readd).toHaveLength(1);
    expect(readd[0]?.notificationType).toBe('endorsement_new');
  });

  it('looks up the prior endorsement operation on the same path', async () => {
    const query = vi.fn(async () => ({ rows: [{ operation: 'set' }] }));
    const prior = await lookupPriorEndorsementOperation(
      { query } as unknown as Client,
      {
        id: 'du-4b',
        account_id: 'alice.testnet',
        author: 'alice.testnet',
        path: 'alice.testnet/endorsement/bob.testnet/design',
        block_height: 110,
      }
    );
    expect(prior).toBe('set');
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining("data_type = 'endorsement'"),
      [
        'alice.testnet',
        'alice.testnet/endorsement/bob.testnet/design',
        110,
        'du-4b',
      ]
    );
  });
});

describe('mapSocialSpendNotifications', () => {
  function makeSpend(
    overrides: Partial<Parameters<typeof mapSocialSpendNotifications>[0]> = {}
  ): Parameters<typeof mapSocialSpendNotifications>[0] {
    return {
      id: 'ss-1',
      block_height: 200,
      block_timestamp: '1730000004000000000',
      receipt_id: 'rcpt-ss-1',
      account_id: 'carol.testnet',
      event_type: 'SOCIAL_SPENT',
      success: true,
      spender_id: 'carol.testnet',
      amount: '12000000000000000000',
      target_amount: null,
      app_id: 'onpage',
      action: 'support_endorsement',
      target_type: 'endorsement',
      target_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      recipient_id: 'bob.testnet',
      metadata: '{"issuer":"alice.testnet","topic":"design"}',
      ...overrides,
    };
  }

  it('maps support_endorsement to the endorsement target', () => {
    const notifications = mapSocialSpendNotifications(makeSpend());
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.notificationType).toBe('endorsement_supported');
    expect(notifications[0]?.recipient).toBe('bob.testnet');
    expect(notifications[0]?.actor).toBe('carol.testnet');
    expect(notifications[0]?.appId).toBe('default');
    expect(notifications[0]?.context).toMatchObject({
      amount: '12000000000000000000',
      targetId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      targetAccount: 'bob.testnet',
      issuer: 'alice.testnet',
      topic: 'design',
    });
    expect(notifications[0]?.context).not.toHaveProperty('targetAmount');
  });

  it('stores target_amount as the credit and keeps the full spend', () => {
    // handle_spend: target_amount = amount * target_bps / 10_000.
    // support_profile default is 9_500. 12 SOCIAL → 11.40 credited.
    const notifications = mapSocialSpendNotifications(
      makeSpend({
        action: 'support_profile',
        target_type: 'profile',
        target_id: 'bob.testnet',
        recipient_id: 'bob.testnet',
        metadata: null,
        target_amount: '11400000000000000000',
      })
    );
    expect(notifications[0]?.context).toMatchObject({
      amount: '12000000000000000000',
      targetAmount: '11400000000000000000',
    });
  });

  it('maps support_profile to the profile being supported', () => {
    const notifications = mapSocialSpendNotifications(
      makeSpend({
        action: 'support_profile',
        target_type: 'profile',
        target_id: 'bob.testnet',
        recipient_id: null,
        metadata: null,
      })
    );
    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.notificationType).toBe('profile_supported');
    expect(notifications[0]?.recipient).toBe('bob.testnet');
    expect(notifications[0]?.actor).toBe('carol.testnet');
    expect(notifications[0]?.context).toMatchObject({
      amount: '12000000000000000000',
      targetAccount: 'bob.testnet',
    });
  });

  it('skips other spend actions, failed transfers, and self-support', () => {
    expect(
      mapSocialSpendNotifications(makeSpend({ action: 'join_rally' }))
    ).toHaveLength(0);
    expect(
      mapSocialSpendNotifications(makeSpend({ success: false }))
    ).toHaveLength(0);
    expect(
      mapSocialSpendNotifications(
        makeSpend({ spender_id: 'bob.testnet', recipient_id: 'bob.testnet' })
      )
    ).toHaveLength(0);
  });

  it('maps signal_profile to the profile account', () => {
    const notifications = mapSocialSpendNotifications(
      makeSpend({
        action: 'signal_profile',
        target_type: 'profile',
        target_id: 'bob.testnet',
        recipient_id: 'bob.testnet',
        metadata: null,
        app_id: 'default',
      })
    );
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      notificationType: 'signal_profile',
      recipient: 'bob.testnet',
      actor: 'carol.testnet',
      appId: 'default',
      sourceContract: 'social-spend',
      context: {
        amount: '12000000000000000000',
        targetId: 'bob.testnet',
        targetAccount: 'bob.testnet',
        targetType: 'profile',
        spendAppId: 'default',
      },
    });
  });

  it('maps signal_profile when the contract fills recipient from the profile target', () => {
    const notifications = mapSocialSpendNotifications(
      makeSpend({
        action: 'signal_profile',
        target_type: 'profile',
        target_id: 'bob.testnet',
        recipient_id: null,
        metadata: null,
      })
    );
    expect(notifications[0]?.recipient).toBe('bob.testnet');
    expect(notifications[0]?.notificationType).toBe('signal_profile');
  });

  it('maps boost_post to the post author and keeps the post path', () => {
    const notifications = mapSocialSpendNotifications(
      makeSpend({
        action: 'boost_post',
        target_type: 'post',
        target_id: 'bob.testnet/post/9',
        recipient_id: 'bob.testnet',
        metadata: null,
        app_id: 'onsocial',
        target_amount: '10800000000000000000',
      })
    );
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      notificationType: 'boost_post',
      recipient: 'bob.testnet',
      actor: 'carol.testnet',
      appId: 'default',
      context: {
        amount: '12000000000000000000',
        targetAmount: '10800000000000000000',
        targetId: 'bob.testnet/post/9',
        path: 'bob.testnet/post/9',
        targetType: 'post',
        spendAppId: 'onsocial',
      },
    });
  });

  it('skips a self signal, a self boost, and a boost with no author', () => {
    expect(
      mapSocialSpendNotifications(
        makeSpend({
          action: 'signal_profile',
          target_type: 'profile',
          target_id: 'carol.testnet',
          spender_id: 'carol.testnet',
          recipient_id: 'carol.testnet',
        })
      )
    ).toHaveLength(0);
    expect(
      mapSocialSpendNotifications(
        makeSpend({
          action: 'boost_post',
          target_type: 'post',
          target_id: 'carol.testnet/post/9',
          spender_id: 'carol.testnet',
          recipient_id: 'carol.testnet',
        })
      )
    ).toHaveLength(0);
    expect(
      mapSocialSpendNotifications(
        makeSpend({
          action: 'boost_post',
          target_type: 'post',
          target_id: 'bob.testnet/post/9',
          recipient_id: null,
        })
      )
    ).toHaveLength(0);
    expect(
      mapSocialSpendNotifications(
        makeSpend({
          action: 'signal_profile',
          target_type: 'post',
          target_id: 'bob.testnet/post/9',
          recipient_id: 'bob.testnet',
        })
      )
    ).toHaveLength(0);
  });
});

describe('notification source columns', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const workerSrc = readFileSync(
    path.join(here, '../../src/services/notifications/worker.ts'),
    'utf8'
  );
  const workerScript = readFileSync(
    path.join(here, '../../src/scripts/run-notification-worker.ts'),
    'utf8'
  );
  const socialSpend = readFileSync(
    path.join(here, '../../../../contracts/social-spend-onsocial/src/lib.rs'),
    'utf8'
  );
  const boost = readFileSync(
    path.join(here, '../../../../contracts/boost-onsocial/src/lib.rs'),
    'utf8'
  );

  function selectFor(table: string): string {
    const marker = `case '${table}':`;
    const start = workerSrc.indexOf(marker);
    const from = workerSrc.indexOf('FROM ' + table, start);
    return workerSrc.slice(start, from);
  }

  it('selects the social-spend and royalty columns the mappers read', () => {
    const spend = selectFor('social_spend_events');
    for (const column of [
      'spender_id',
      'amount',
      'target_amount',
      'app_id',
      'action',
      'target_type',
      'target_id',
      'recipient_id',
    ]) {
      expect(spend).toContain(column);
    }
    const scarces = selectFor('scarces_events');
    for (const column of [
      'creator_id',
      'buyer_id',
      'seller_id',
      'token_id',
      'amount',
      'price',
      'app_id',
      'scarce_contract_id',
    ]) {
      expect(scarces).toContain(column);
    }
    expect(selectFor('boost_events')).not.toContain('target_id');
    expect(workerScript).toContain("'social_spend_events'");
  });

  it('reads boost_post and signal_profile from social-spend, not the boost lock contract', () => {
    expect(socialSpend).toContain('"signal_profile"');
    expect(socialSpend).toContain('"boost_post"');
    expect(socialSpend).toContain('emit("SOCIAL_SPENT"');
    expect(socialSpend).toContain('"spender_id"');
    expect(socialSpend).toContain('"recipient_id"');
    expect(socialSpend).toContain('"target_id"');
    expect(socialSpend).toContain('"target_amount"');
    expect(socialSpend).toContain(
      'amount.saturating_mul(config.target_bps as u128) / BPS_DENOMINATOR as u128'
    );
    expect(socialSpend).toContain('"app_id"');
    expect(boost).not.toContain('boost_post');
    expect(boost).not.toContain('target_id');
  });

  it('locks royalty buyback and post scarce ids against the contracts', () => {
    const routing = readFileSync(
      path.join(
        here,
        '../../../../contracts/scarces-onsocial/src/fees/routing.rs'
      ),
      'utf8'
    );
    const purchase = readFileSync(
      path.join(
        here,
        '../../../../contracts/scarces-onsocial/src/sale/purchase.rs'
      ),
      'utf8'
    );
    const mint = readFileSync(
      path.join(
        here,
        '../../../../contracts/scarces-onsocial/src/scarce/mint.rs'
      ),
      'utf8'
    );
    expect(routing).toContain('for (recipient_id, amount) in &royalty_shares');
    expect(routing).toContain('events::emit_royalty_paid');
    expect(purchase).toContain('buyer_id == sale.owner_id');
    expect(mint).toContain('format!("s:{id}")');
    const schema = readFileSync(
      path.join(
        here,
        '../../../../indexers/chain-index/social_spend_schema.sql'
      ),
      'utf8'
    );
    expect(schema).toContain('target_amount TEXT');
  });
});

function postScarceRoyaltyRow() {
  return {
    id: 'royalty-1',
    block_height: 9,
    block_timestamp: '1700000000000000000',
    receipt_id: 'rcpt-1',
    operation: 'royalty_paid',
    author: 'buyer.near',
    creator_id: 'creator.near',
    buyer_id: 'buyer.near',
    seller_id: 'seller.near',
    token_id: 's:17',
    amount: '98000000000000000000000',
  };
}

describe('NotificationWorker', () => {
  it('skips missing indexer source tables instead of crashing', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'data_updates',
              last_block_height: 12,
              last_event_id: 'du-12',
            },
          ],
        };
      }
      if (sql.includes('FROM data_updates')) {
        throw Object.assign(
          new Error('relation "data_updates" does not exist'),
          {
            code: '42P01',
          }
        );
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);

    await expect(worker.processSourceTable('data_updates')).resolves.toEqual({
      sourceTable: 'data_updates',
      processedRows: 0,
      insertedNotifications: 0,
      lastBlockHeight: '12',
      lastEventId: 'du-12',
    });
    expect(query).toHaveBeenCalledWith('ROLLBACK');
  });

  it('backs off a scarces lookup failure without blocking later sources', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-10T00:00:00.000Z'));
    const tokenLookups: string[] = [];
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'x',
              last_block_height: 0,
              last_event_id: '',
            },
          ],
        };
      }
      if (sql.includes('token_id = ANY')) {
        tokenLookups.push(sql);
        throw new Error('scarces_token scan failed');
      }
      if (sql.includes('receipt_id = ANY')) return { rows: [] };
      if (sql.includes('FROM scarces_events') && sql.includes('LIMIT')) {
        return {
          rows: [
            {
              id: 'sc-1',
              block_height: 4,
              token_id: 'night-drive:9',
              receipt_id: 'rcpt-1',
              operation: 'transfer',
            },
          ],
        };
      }
      if (sql.includes('LIMIT')) return { rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);

    try {
      const first = await worker.runOnce();
      expect(
        first.find((result) => result.sourceTable === 'scarces_events')
      ).toMatchObject({ processedRows: 0, insertedNotifications: 0 });
      expect(
        first.find((result) => result.sourceTable === 'social_spend_events')
      ).toMatchObject({ processedRows: 0 });
      expect(
        first.find((result) => result.sourceTable === 'app_notification_events')
      ).toMatchObject({ processedRows: 0 });
      expect(tokenLookups).toHaveLength(1);

      tokenLookups.length = 0;
      await worker.runOnce();
      expect(tokenLookups).toHaveLength(0);

      vi.setSystemTime(new Date('2026-09-10T00:01:01.000Z'));
      await worker.runOnce();
      expect(tokenLookups).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds the scarces cursor when the source-post lookup fails', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-09-10T00:00:00.000Z'));
    const sourceReads: string[] = [];
    const cursorWrites: string[] = [];
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('UPDATE notification_cursors')) {
        cursorWrites.push(sql);
        return { rows: [] };
      }
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'scarces_events',
              last_block_height: 3,
              last_event_id: 'sc-0',
            },
          ],
        };
      }
      if (sql.includes('scarces_active_listings')) {
        sourceReads.push(sql);
        throw new Error('connection reset');
      }
      if (sql.includes('receipt_id = ANY')) return { rows: [] };
      if (sql.includes('token_ids LIKE')) return { rows: [] };
      if (sql.includes('token_id = ANY')) return { rows: [] };
      if (sql.includes('FROM scarces_events') && sql.includes('LIMIT')) {
        return { rows: [postScarceRoyaltyRow()] };
      }
      if (sql.includes('LIMIT')) return { rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);

    try {
      const first = await worker.runOnce();
      expect(
        first.find((result) => result.sourceTable === 'scarces_events')
      ).toMatchObject({ processedRows: 0, insertedNotifications: 0 });
      expect(sourceReads).toHaveLength(1);
      expect(cursorWrites).toHaveLength(0);
      expect(query).toHaveBeenCalledWith('ROLLBACK');

      sourceReads.length = 0;
      await worker.runOnce();
      expect(sourceReads).toHaveLength(0);

      vi.setSystemTime(new Date('2026-09-10T00:01:01.000Z'));
      await worker.runOnce();
      expect(sourceReads).toHaveLength(1);
      expect(cursorWrites).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('reads a post scarce source path from list_native when nothing is listed', async () => {
    const block = vi.spyOn(blocks, 'checkBlockEitherWay').mockResolvedValue({
      ok: true,
      blocked: false,
    });
    let context: Record<string, unknown> | null = null;
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('UPDATE notification_cursors')) return { rows: [] };
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'scarces_events',
              last_block_height: 0,
              last_event_id: '',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO notifications')) {
        context = JSON.parse(String(params?.[9] ?? '{}')) as Record<
          string,
          unknown
        >;
        return { rows: [{ id: 'note-1' }] };
      }
      if (sql.includes('scarces_active_listings')) return { rows: [] };
      if (sql.includes("operation = 'list_native'")) {
        return {
          rows: [
            {
              token_id: 's:17',
              extra_data: JSON.stringify({
                extra: {
                  postPath: 'test01.onsocial.testnet/post/1776500794777',
                },
              }),
            },
          ],
        };
      }
      if (sql.includes('FROM user_mutes')) return { rows: [] };
      if (sql.includes('receipt_id = ANY')) return { rows: [] };
      if (sql.includes('token_ids LIKE')) return { rows: [] };
      if (sql.includes('token_id = ANY')) return { rows: [] };
      if (sql.includes('FROM scarces_events') && sql.includes('LIMIT')) {
        return { rows: [postScarceRoyaltyRow()] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);
    try {
      const result = await worker.processSourceTable('scarces_events');
      expect(result.insertedNotifications).toBe(1);
      expect(context).toMatchObject({
        tokenId: 's:17',
        sourcePostPath: 'test01.onsocial.testnet/post/1776500794777',
      });
    } finally {
      block.mockRestore();
    }
  });

  it('still reads list_native when the listings column is missing', async () => {
    const block = vi.spyOn(blocks, 'checkBlockEitherWay').mockResolvedValue({
      ok: true,
      blocked: false,
    });
    let context: Record<string, unknown> | null = null;
    const query = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('UPDATE notification_cursors')) return { rows: [] };
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'scarces_events',
              last_block_height: 0,
              last_event_id: '',
            },
          ],
        };
      }
      if (sql.includes('INSERT INTO notifications')) {
        context = JSON.parse(String(params?.[9] ?? '{}')) as Record<
          string,
          unknown
        >;
        return { rows: [{ id: 'note-1' }] };
      }
      if (sql.includes('scarces_active_listings')) {
        throw Object.assign(
          new Error('column "source_post_path" does not exist'),
          {
            code: '42703',
          }
        );
      }
      if (sql.includes("operation = 'list_native'")) {
        return {
          rows: [
            {
              token_id: 's:17',
              extra_data: JSON.stringify({
                extra: {
                  postPath: 'test01.onsocial.testnet/post/1776500794777',
                },
              }),
            },
          ],
        };
      }
      if (sql.includes('FROM user_mutes')) return { rows: [] };
      if (sql.includes('receipt_id = ANY')) return { rows: [] };
      if (sql.includes('token_ids LIKE')) return { rows: [] };
      if (sql.includes('token_id = ANY')) return { rows: [] };
      if (sql.includes('FROM scarces_events') && sql.includes('LIMIT')) {
        return { rows: [postScarceRoyaltyRow()] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);
    try {
      const result = await worker.processSourceTable('scarces_events');
      expect(result).toMatchObject({
        processedRows: 1,
        insertedNotifications: 1,
        lastBlockHeight: '9',
      });
      expect(context).toMatchObject({
        sourcePostPath: 'test01.onsocial.testnet/post/1776500794777',
      });
    } finally {
      block.mockRestore();
    }
  });

  it('still exits the cycle when the block check is unavailable', async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql === 'BEGIN' || sql === 'ROLLBACK') return { rows: [] };
      if (sql.includes('INSERT INTO notification_cursors')) return { rows: [] };
      if (sql.includes('SELECT source_table')) {
        return {
          rows: [
            {
              source_table: 'data_updates',
              last_block_height: 0,
              last_event_id: '',
            },
          ],
        };
      }
      if (sql.includes('FROM data_updates')) {
        throw new Error('Inbound block check unavailable');
      }
      if (sql.includes('LIMIT')) return { rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    });
    const worker = new NotificationWorker({ query } as unknown as Client);
    await expect(worker.runOnce()).rejects.toThrow(/block check unavailable/i);
    expect(
      isInboundBlockCheckUnavailable(
        new Error('Inbound block check unavailable')
      )
    ).toBe(true);
    expect(sourceRetryDelayMs(0)).toBe(1000);
    expect(sourceRetryDelayMs(1)).toBe(2000);
    expect(sourceRetryDelayMs(20)).toBe(60_000);
  });
});

describe('group notifications', () => {
  it('maps direct invites', () => {
    const notifications = mapGroupInviteNotification({
      id: 'gu-1',
      block_height: 200,
      block_timestamp: '1730000003000000000',
      receipt_id: 'rcpt-4',
      operation: 'member_invited',
      author: 'owner.testnet',
      group_id: 'guild',
      member_id: 'newmember.testnet',
      role: 'member',
      proposal_id: null,
      proposal_type: null,
      status: null,
      title: null,
      description: null,
      sequence_number: null,
    });

    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.notificationType).toBe('group_invite');
    expect(notifications[0]?.recipient).toBe('newmember.testnet');
  });

  it('fans out proposal notifications to current members', () => {
    const notifications = mapGroupProposalNotifications(
      {
        id: 'gu-2',
        block_height: 201,
        block_timestamp: '1730000004000000000',
        receipt_id: 'rcpt-5',
        operation: 'proposal_created',
        author: 'owner.testnet',
        group_id: 'guild',
        member_id: null,
        role: null,
        proposal_id: 'proposal-1',
        proposal_type: 'custom_proposal',
        status: 'open',
        title: 'Add reward lane',
        description: 'Proposal body',
        sequence_number: 12,
      },
      ['owner.testnet', 'member1.testnet', 'member2.testnet']
    );

    expect(notifications).toHaveLength(2);
    expect(
      notifications.every(
        (notification) => notification.notificationType === 'group_proposal'
      )
    ).toBe(true);
    expect(notifications.map((notification) => notification.recipient)).toEqual(
      ['member1.testnet', 'member2.testnet']
    );
  });
});

describe('mapRewardsEventNotifications', () => {
  it('maps reward credits and claims into first-party Activity (appId default)', () => {
    const credited = mapRewardsEventNotifications({
      id: 'rw-1',
      block_height: 300,
      block_timestamp: '1730000005000000000',
      receipt_id: 'rcpt-6',
      account_id: 'alice.testnet',
      event_type: 'REWARD_CREDITED',
      success: true,
      amount: '2500000000000000000',
      source: 'content_reward',
      credited_by: 'rewards.onsocial.testnet',
      app_id: 'onsocial_portal',
    });

    const claimed = mapRewardsEventNotifications({
      id: 'rw-2',
      block_height: 301,
      block_timestamp: '1730000006000000000',
      receipt_id: 'rcpt-7',
      account_id: 'alice.testnet',
      event_type: 'REWARD_CLAIMED',
      success: true,
      amount: '1000000000000000000',
      source: null,
      credited_by: null,
      app_id: 'onsocial_portal',
    });

    expect(credited).toHaveLength(1);
    expect(credited[0]?.notificationType).toBe('reward_credited');
    expect(credited[0]?.appId).toBe('default');
    expect(credited[0]?.ownerAccountId).toBe('alice.testnet');
    expect(credited[0]?.context).toMatchObject({
      amount: '2500000000000000000',
      source: 'content_reward',
      rewardsAppId: 'onsocial_portal',
    });
    expect(claimed).toHaveLength(0);
  });

  it('still maps when on-chain app_id is global', () => {
    const credited = mapRewardsEventNotifications({
      id: 'rw-global',
      block_height: 302,
      block_timestamp: '1730000007000000000',
      receipt_id: 'rcpt-8',
      account_id: 'alice.testnet',
      event_type: 'REWARD_CREDITED',
      success: true,
      amount: '1',
      source: 'daily_active',
      credited_by: 'rewards.onsocial.testnet',
      app_id: 'global',
    });
    expect(credited).toHaveLength(1);
    expect(credited[0]?.appId).toBe('default');
    expect(credited[0]?.context).toMatchObject({ rewardsAppId: 'global' });
  });
});

describe('mapBoostEventNotifications', () => {
  it('does not notify the viewer for their own boost taps', () => {
    expect(mapBoostEventNotifications(makeBoostEvent())).toHaveLength(0);
    expect(
      mapBoostEventNotifications(makeBoostEvent({ event_type: 'BOOST_EXTEND' }))
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(makeBoostEvent({ event_type: 'BOOST_UNLOCK' }))
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'REWARDS_CLAIM' })
      )
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'CREDITS_PURCHASE' })
      )
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'STORAGE_DEPOSIT' })
      )
    ).toHaveLength(0);
  });

  it('ignores failed or non-user-facing boost events', () => {
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'CLAIM_FAILED', success: false })
      )
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'SCHEDULED_FUND' })
      )
    ).toHaveLength(0);
    expect(
      mapBoostEventNotifications(
        makeBoostEvent({ event_type: 'OWNER_CHANGED' })
      )
    ).toHaveLength(0);
  });
});

describe('mapScarcesEventNotifications', () => {
  it('maps a secondary purchase and an offer_made from the contract payload', async () => {
    // SCARCE_UPDATE purchase — emit_scarce_purchase. No collection_id.
    const sold = await mapScarcesEventNotifications(
      makeScarcesEvent({
        id: 'sc-1',
        operation: 'purchase',
        author: 'buyer.testnet',
        collection_id: null,
        listing_id: null,
        owner_id: null,
        creator_id: null,
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
        token_id: 'scarce-1',
        price: '500',
        amount: null,
        app_id: 'night-drive',
      }),
      scarcesDirectory({ collectionId: 'collection-from-owner' })
    );

    // OFFER_UPDATE offer_made — buyer, token, amount. Owner is not on the event.
    const offer = await mapScarcesEventNotifications(
      makeScarcesEvent({
        id: 'sc-2',
        event_type: 'OFFER_UPDATE',
        operation: 'offer_made',
        author: 'buyer.testnet',
        token_id: 'scarce-1',
        collection_id: null,
        listing_id: null,
        owner_id: null,
        creator_id: null,
        buyer_id: 'buyer.testnet',
        seller_id: null,
        bidder: null,
        amount: '450',
        price: null,
        bid_amount: null,
        app_id: null,
      }),
      scarcesDirectory({
        ownerId: 'seller.testnet',
        collectionId: 'collection-from-owner',
      })
    );

    expect(sold).toHaveLength(1);
    expect(sold[0]?.notificationType).toBe('scarces_sold');
    expect(sold[0]?.recipient).toBe('seller.testnet');
    expect(sold[0]?.actor).toBe('buyer.testnet');
    expect(sold[0]?.appId).toBe('default');
    expect(sold[0]?.context).toMatchObject({
      tokenId: 'scarce-1',
      collectionId: 'collection-from-owner',
      scarceAppId: 'night-drive',
      price: '500',
    });
    expect(offer).toHaveLength(1);
    expect(offer[0]?.notificationType).toBe('scarces_offer');
    expect(offer[0]?.actor).toBe('buyer.testnet');
    expect(offer[0]?.recipient).toBe('seller.testnet');
    expect(offer[0]?.appId).toBe('default');
    expect(offer[0]?.context).toMatchObject({
      collectionId: 'collection-from-owner',
      bidAmount: '450',
    });
  });

  it('maps auction settlement, accepted offers, and a lazy purchase onto the creator', async () => {
    const settled = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'auction_settled',
        author: 'winner.testnet',
        buyer_id: 'winner.testnet',
        winner_id: 'winner.testnet',
        seller_id: 'seller.testnet',
        collection_id: null,
        price: '900',
      }),
      scarcesDirectory()
    );
    const accepted = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'OFFER_UPDATE',
        operation: 'offer_accepted',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
        collection_id: null,
        amount: '450',
        price: '450',
      }),
      scarcesDirectory()
    );
    const collectionAccepted = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'OFFER_UPDATE',
        operation: 'collection_offer_accepted',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
        collection_id: 'collection-1',
        token_id: 'scarce-9',
        amount: '300',
        price: '300',
      })
    );
    const lazy = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'LAZY_LISTING_UPDATE',
        operation: 'purchased',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: null,
        creator_id: 'creator.testnet',
        owner_id: null,
        token_id: 'lazy-1',
        listing_id: 'listing-1',
        price: '100',
      })
    );

    expect(settled[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'seller.testnet',
      actor: 'winner.testnet',
      appId: 'default',
    });
    expect(settled[0]?.context.collectionId).toBe('collection-1');
    expect(accepted[0]?.notificationType).toBe('scarces_sold');
    expect(collectionAccepted[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'seller.testnet',
    });
    expect(lazy[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'creator.testnet',
      actor: 'buyer.testnet',
    });
  });

  it('resolves collection offers and auction bids to the owner', async () => {
    const collectionOffer = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'OFFER_UPDATE',
        operation: 'collection_offer_made',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: null,
        owner_id: null,
        token_id: null,
        collection_id: 'collection-1',
        amount: '200',
        price: null,
      }),
      scarcesDirectory({ creatorId: 'creator.testnet' })
    );
    const bid = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'auction_bid',
        author: 'bidder.testnet',
        bidder: 'bidder.testnet',
        buyer_id: null,
        seller_id: null,
        owner_id: null,
        collection_id: null,
        token_id: 'scarce-1',
        bid_amount: '80',
        amount: null,
        price: null,
      }),
      scarcesDirectory({
        ownerId: 'seller.testnet',
        collectionId: 'from-token',
      })
    );

    expect(collectionOffer[0]).toMatchObject({
      notificationType: 'scarces_offer',
      recipient: 'creator.testnet',
      actor: 'buyer.testnet',
    });
    expect(bid[0]).toMatchObject({
      notificationType: 'scarces_offer',
      recipient: 'seller.testnet',
      actor: 'bidder.testnet',
    });
    expect(bid[0]?.context).toMatchObject({
      collectionId: 'from-token',
      bidAmount: '80',
    });
  });

  it('maps transfer, gift, airdrop, and a mint to someone else', async () => {
    const transfer = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'transfer',
        author: 'sender.testnet',
        sender_id: 'sender.testnet',
        receiver_id: 'receiver.testnet',
        buyer_id: null,
        seller_id: null,
        collection_id: null,
        token_id: 'scarce-1',
        memo: null,
        price: null,
        amount: null,
      }),
      scarcesDirectory({ collectionId: 'from-token' })
    );
    const gift = await mapScarcesEventNotifications(
      makeScarcesEvent({
        id: 'sc-gift',
        operation: 'transfer',
        author: 'sender.testnet',
        sender_id: 'sender.testnet',
        receiver_id: 'receiver.testnet',
        buyer_id: null,
        seller_id: null,
        token_id: 'scarce-2',
        memo: 'gift',
        price: null,
        amount: null,
      })
    );
    const airdrop = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'COLLECTION_UPDATE',
        operation: 'airdrop',
        author: 'creator.testnet',
        buyer_id: null,
        seller_id: null,
        collection_id: 'collection-1',
        token_id: null,
        token_ids: JSON.stringify(['t1', 't2', 't3']),
        receivers: JSON.stringify([
          'alice.testnet',
          'alice.testnet',
          'creator.testnet',
        ]),
        price: null,
        amount: null,
      })
    );
    const minted = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'COLLECTION_UPDATE',
        operation: 'creator_mint',
        author: 'creator.testnet',
        receiver_id: 'friend.testnet',
        buyer_id: null,
        seller_id: null,
        collection_id: 'collection-1',
        token_ids: JSON.stringify(['m1', 'm2']),
        quantity: 2,
        price: null,
        amount: null,
      })
    );

    expect(transfer[0]).toMatchObject({
      notificationType: 'scarces_received',
      recipient: 'receiver.testnet',
      actor: 'sender.testnet',
      appId: 'default',
      context: {
        tokenId: 'scarce-1',
        collectionId: 'from-token',
        count: 1,
        gift: false,
      },
    });
    expect(gift[0]?.context).toMatchObject({
      gift: true,
      memo: 'gift',
      count: 1,
    });
    expect(airdrop).toHaveLength(1);
    expect(airdrop[0]).toMatchObject({
      recipient: 'alice.testnet',
      actor: 'creator.testnet',
      context: { count: 2, tokenId: 't1', gift: false },
    });
    expect(minted[0]).toMatchObject({
      notificationType: 'scarces_received',
      recipient: 'friend.testnet',
      actor: 'creator.testnet',
      context: { count: 2, tokenId: 'm1' },
    });
  });

  it('stores a scarce medium kind from the token or collection view', async () => {
    const transfer = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'transfer',
        author: 'sender.testnet',
        sender_id: 'sender.testnet',
        receiver_id: 'receiver.testnet',
        buyer_id: null,
        seller_id: null,
        collection_id: 'collection-1',
        token_id: 'scarce-1',
        memo: null,
        price: null,
        amount: null,
      }),
      {
        ...scarcesDirectory(),
        async mediumKindByToken() {
          return 'ticket';
        },
        async mediumKindByCollection() {
          return 'postcard';
        },
      }
    );
    expect(transfer[0]?.context).toMatchObject({ mediumKind: 'ticket' });

    const fromCollection = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'transfer',
        author: 'sender.testnet',
        sender_id: 'sender.testnet',
        receiver_id: 'receiver.testnet',
        buyer_id: null,
        seller_id: null,
        collection_id: 'collection-1',
        token_id: 'scarce-1',
        memo: null,
        price: null,
        amount: null,
      }),
      {
        ...scarcesDirectory(),
        async mediumKindByToken() {
          return null;
        },
        async mediumKindByCollection() {
          return 'postcard';
        },
      }
    );
    expect(fromCollection[0]?.context).toMatchObject({
      mediumKind: 'postcard',
    });
  });

  it('skips a purchase the buyer made and a mint or transfer to self', async () => {
    const purchase = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'purchase',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
      })
    );
    expect(
      purchase.every((row) => row.notificationType !== 'scarces_received')
    ).toBe(true);
    expect(purchase[0]?.recipient).toBe('seller.testnet');

    const selfTransfer = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'transfer',
        author: 'alice.testnet',
        sender_id: 'alice.testnet',
        receiver_id: 'alice.testnet',
        buyer_id: null,
        seller_id: null,
      })
    );
    const selfMint = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'quick_mint',
        author: 'alice.testnet',
        owner_id: 'alice.testnet',
        buyer_id: null,
        seller_id: null,
        token_id: 'q1',
      })
    );
    const selfCreatorMint = await mapScarcesEventNotifications(
      makeScarcesEvent({
        event_type: 'COLLECTION_UPDATE',
        operation: 'creator_mint',
        author: 'alice.testnet',
        receiver_id: 'alice.testnet',
        buyer_id: null,
        seller_id: null,
      })
    );
    expect(selfTransfer).toHaveLength(0);
    expect(selfMint).toHaveLength(0);
    expect(selfCreatorMint).toHaveLength(0);
  });

  it('ignores operation names the contract does not emit', async () => {
    for (const operation of [
      'offer_make',
      'lazy_purchase',
      'offer_accept',
      'list',
    ]) {
      const notifications = await mapScarcesEventNotifications(
        makeScarcesEvent({ operation })
      );
      expect(notifications).toHaveLength(0);
    }
  });

  it('maps royalty_paid from the contract payload to the payee', async () => {
    // SCARCE_UPDATE royalty_paid — emit_royalty_paid. creator_id is the payee.
    const notes = await mapScarcesEventNotifications(
      makeScarcesEvent({
        id: 'royalty-1',
        operation: 'royalty_paid',
        author: 'creator.near',
        collection_id: null,
        listing_id: null,
        owner_id: null,
        creator_id: 'creator.near',
        buyer_id: 'buyer.near',
        seller_id: 'seller.near',
        token_id: 's:325',
        price: '1000000000000000000000000',
        amount: '98000000000000000000000',
        app_id: null,
        scarce_contract_id: 'scarces.near',
      }),
      scarcesDirectory({ collectionId: 'night-drive' })
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({
      notificationType: 'royalty_paid',
      recipient: 'creator.near',
      actor: 'buyer.near',
      appId: 'default',
      sourceContract: 'scarces',
      context: {
        operation: 'royalty_paid',
        tokenId: 's:325',
        amount: '98000000000000000000000',
        price: '1000000000000000000000000',
        scarceContractId: 'scarces.near',
        buyerId: 'buyer.near',
        sellerId: 'seller.near',
      },
    });
    expect(notes[0]?.context).not.toHaveProperty('collectionId');
  });

  it('routes a post scarce royalty to the source post, not a collection', async () => {
    const notes = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'royalty_paid',
        author: 'creator.near',
        collection_id: 'night-drive',
        creator_id: 'creator.near',
        buyer_id: 'buyer.near',
        seller_id: 'seller.near',
        token_id: 's:325',
        amount: '98000000000000000000000',
      }),
      {
        ...scarcesDirectory({ collectionId: 'night-drive' }),
        async sourcePostByToken(tokenId: string) {
          return tokenId === 's:325' ? 'alice.near/post/9' : null;
        },
      }
    );
    expect(notes[0]?.context).toMatchObject({
      tokenId: 's:325',
      sourcePostPath: 'alice.near/post/9',
    });
    expect(notes[0]?.context).not.toHaveProperty('collectionId');
  });

  it('reads the list_native source post the indexer stores', () => {
    expect(
      sourcePostPathFromScarceExtra(
        '{"token_id":"s:thought","price":"1","title":"What\'s up","extra":{"kind":"thought","sourcePost":{"path":"test03.onsocial.testnet/post/1"}}}'
      )
    ).toBe('test03.onsocial.testnet/post/1');
    // nft_token s:17 metadata.extra from tx 6ZVwwc5imPrLd6ubRR5KLnykzi5ryZxien2nN3LPT9ez
    expect(
      sourcePostPathFromScarceExtra(
        '{"operation":"quick_mint","token_id":"s:17","extra":"{\\"postAuthor\\":\\"test01.onsocial.testnet\\",\\"postId\\":\\"1776500794777\\",\\"postPath\\":\\"test01.onsocial.testnet/post/1776500794777\\",\\"mintedAt\\":1776500796456}"}'
      )
    ).toBe('test01.onsocial.testnet/post/1776500794777');
  });

  it('keeps a buyback royalty and still skips the seller share', async () => {
    const self = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'royalty_paid',
        author: 'buyer.near',
        creator_id: 'buyer.near',
        buyer_id: 'buyer.near',
        seller_id: 'seller.near',
        amount: '98000000000000000000000',
      })
    );
    expect(self).toHaveLength(1);
    expect(self[0]).toMatchObject({
      recipient: 'buyer.near',
      actor: 'buyer.near',
      notificationType: 'royalty_paid',
      context: { buyback: true },
    });
    const sellerShare = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'royalty_paid',
        author: 'seller.near',
        creator_id: 'seller.near',
        buyer_id: 'buyer.near',
        seller_id: 'seller.near',
        amount: '98000000000000000000000',
      })
    );
    const empty = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'royalty_paid',
        creator_id: 'creator.near',
        buyer_id: 'buyer.near',
        seller_id: 'seller.near',
        amount: '0',
      })
    );
    expect(sellerShare).toHaveLength(0);
    expect(empty).toHaveLength(0);
  });
});

describe('mapAppNotificationEventNotifications', () => {
  it('maps queued custom app events into managed notifications', () => {
    const notifications = mapAppNotificationEventNotifications({
      id: 'app-evt-1',
      block_height: 1,
      created_at: '2026-04-13T12:00:00.000Z',
      owner_account_id: 'alice.testnet',
      app_id: 'portal',
      recipient: 'bob.testnet',
      actor: 'system',
      event_type: 'comment.reply',
      dedupe_key: 'reply:post-1:bob',
      object_id: 'post-1',
      group_id: 'writers',
      source_contract: 'app',
      source_receipt_id: 'rcpt-1',
      source_block_height: 500,
      context: { title: 'New reply', unreadReason: 'followed-thread' },
    });

    expect(notifications).toHaveLength(1);
    expect(notifications[0]?.notificationType).toBe('app_event');
    expect(notifications[0]?.ownerAccountId).toBe('alice.testnet');
    expect(notifications[0]?.appId).toBe('portal');
    expect(notifications[0]?.recipient).toBe('bob.testnet');
    expect(notifications[0]?.context).toEqual({
      title: 'New reply',
      unreadReason: 'followed-thread',
      eventType: 'comment.reply',
      objectId: 'post-1',
      groupId: 'writers',
    });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Edge cases & correctness
// ═══════════════════════════════════════════════════════════════════════════

describe('self-notification suppression', () => {
  it('suppresses reply notification when author replies to own post', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        author: 'alice.testnet',
        parent_author: 'alice.testnet',
        parent_path: 'alice/post/root',
        ref_author: null,
        ref_path: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('suppresses reaction notification when user reacts to own post', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        data_type: 'reaction',
        author: 'alice.testnet',
        target_account: 'alice.testnet',
        path: 'alice/reaction/alice.testnet/post/42',
        value: 'like',
        parent_path: null,
        parent_author: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('suppresses standing notification when user somehow stands with self', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        data_type: 'standing',
        author: 'alice.testnet',
        target_account: 'alice.testnet',
        path: 'alice/standing/alice.testnet',
        parent_path: null,
        parent_author: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('suppresses endorsement notification when user endorses self', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        data_type: 'endorsement',
        author: 'alice.testnet',
        target_account: 'alice.testnet',
        path: 'alice.testnet/endorsement/alice.testnet/design',
        value: '{"v":1,"topic":"design"}',
        parent_path: null,
        parent_author: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('suppresses scarces_sold when buyer is also seller', async () => {
    const notifications = await mapScarcesEventNotifications(
      makeScarcesEvent({
        seller_id: 'alice.testnet',
        buyer_id: 'alice.testnet',
        author: 'alice.testnet',
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('suppresses scarces_offer when the bidder already owns the token', async () => {
    const notifications = await mapScarcesEventNotifications(
      makeScarcesEvent({
        operation: 'auction_bid',
        event_type: 'SCARCE_UPDATE',
        author: 'alice.testnet',
        bidder: 'alice.testnet',
        buyer_id: null,
        seller_id: null,
        owner_id: null,
      }),
      scarcesDirectory({ ownerId: 'alice.testnet' })
    );
    expect(notifications).toHaveLength(0);
  });
});

describe('operation filtering', () => {
  it('ignores delete operations on data_updates (standing removal, etc.)', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        operation: 'delete',
        data_type: 'standing',
        target_account: 'bob.testnet',
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('ignores non-set operations (update, etc.)', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({ operation: 'update' })
    );
    expect(notifications).toHaveLength(0);
  });

  it('ignores null operations', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({ operation: null })
    );
    expect(notifications).toHaveLength(0);
  });

  it('only maps member_invited for group invites', () => {
    expect(
      mapGroupInviteNotification({
        id: 'gu-x',
        block_height: 200,
        block_timestamp: '1730000003000000000',
        receipt_id: 'rcpt-x',
        operation: 'add_member',
        author: 'owner.testnet',
        group_id: 'guild',
        member_id: 'new.testnet',
        role: 'member',
        proposal_id: null,
        proposal_type: null,
        status: null,
        title: null,
        description: null,
        sequence_number: null,
      })
    ).toHaveLength(0);
  });

  it('ignores failed reward events', () => {
    const notifications = mapRewardsEventNotifications({
      id: 'rw-fail',
      block_height: 300,
      block_timestamp: '1730000005000000000',
      receipt_id: 'rcpt-fail',
      account_id: 'alice.testnet',
      event_type: 'REWARD_CREDITED',
      success: false,
      amount: '100',
      source: 'content_reward',
      credited_by: 'rewards.onsocial.testnet',
      app_id: 'portal',
    });
    expect(notifications).toHaveLength(0);
  });

  it('ignores unknown scarces operations', async () => {
    const notifications = await mapScarcesEventNotifications(
      makeScarcesEvent({ operation: 'delist' })
    );
    expect(notifications).toHaveLength(0);
  });
});

describe('inboundNotificationSuppressed', () => {
  const open = {
    async checkBlock() {
      return { ok: true as const, blocked: false };
    },
    async recipientMutesActor() {
      return false;
    },
  };

  it('drops a pair blocked in either direction', async () => {
    await expect(
      inboundNotificationSuppressed('bob.testnet', 'alice.testnet', {
        ...open,
        async checkBlock() {
          return { ok: true, blocked: true };
        },
      })
    ).resolves.toBe(true);
  });

  it('drops a pair the recipient has muted', async () => {
    await expect(
      inboundNotificationSuppressed('bob.testnet', 'alice.testnet', {
        ...open,
        async recipientMutesActor(recipient, actor) {
          return recipient === 'bob.testnet' && actor === 'alice.testnet';
        },
      })
    ).resolves.toBe(true);
  });

  it('keeps a pair that is neither blocked nor muted', async () => {
    await expect(
      inboundNotificationSuppressed('bob.testnet', 'Alice.testnet', open)
    ).resolves.toBe(false);
  });

  it('retries the batch when the block check is unavailable', async () => {
    await expect(
      inboundNotificationSuppressed('bob.testnet', 'alice.testnet', {
        ...open,
        async checkBlock() {
          return { ok: false, unavailable: true };
        },
      })
    ).rejects.toThrow(/block check unavailable/i);
  });
});

describe('malformed/null field handling', () => {
  it('returns empty when author is null', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        author: null,
        account_id: null,
        parent_author: 'bob.testnet',
        parent_path: 'bob/post/root',
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('returns empty when recipient fields are null/empty', () => {
    // Post with no parent and no ref → no reply, no quote
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        parent_author: null,
        parent_path: null,
        ref_author: null,
        ref_path: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('returns empty for reaction with no target_account', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        data_type: 'reaction',
        target_account: null,
        path: 'alice/reaction/bob.testnet/post/42',
        value: 'like',
        parent_path: null,
        parent_author: null,
      })
    );
    expect(notifications).toHaveLength(0);
  });

  it('returns empty for app event with missing required fields', () => {
    const noRecipient = mapAppNotificationEventNotifications({
      id: 'app-bad',
      block_height: 1,
      created_at: '2026-01-01T00:00:00Z',
      owner_account_id: 'alice.testnet',
      app_id: 'portal',
      recipient: '',
      actor: 'bob.testnet',
      event_type: 'custom',
      dedupe_key: 'test',
      object_id: null,
      group_id: null,
      source_contract: 'app',
      source_receipt_id: null,
      source_block_height: null,
      context: {},
    });
    expect(noRecipient).toHaveLength(0);
  });
});

describe('dedup key correctness', () => {
  it('generates unique dedup keys per row+type+recipient', () => {
    const n1 = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'row-A',
        data_type: 'standing',
        target_account: 'bob.testnet',
      })
    );
    const n2 = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'row-B',
        data_type: 'standing',
        target_account: 'bob.testnet',
      })
    );
    expect(n1).toHaveLength(1);
    expect(n2).toHaveLength(1);
    expect(n1[0]?.dedupeKey).not.toBe(n2[0]?.dedupeKey);
  });

  it('same row processed twice produces same dedup key', () => {
    const input = makeDataUpdate({
      id: 'row-C',
      data_type: 'standing',
      target_account: 'bob.testnet',
    });
    const n1 = mapDataUpdateNotifications(input);
    const n2 = mapDataUpdateNotifications(input);
    expect(n1[0]?.dedupeKey).toBe(n2[0]?.dedupeKey);
  });

  it('reply and quote from same row have different dedup keys', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        parent_author: 'bob.testnet',
        parent_path: 'bob/post/root',
        ref_author: 'carol.testnet',
        ref_path: 'carol/post/root',
      })
    );
    expect(notifications).toHaveLength(2);
    expect(notifications[0]?.dedupeKey).not.toBe(notifications[1]?.dedupeKey);
  });
});

describe('group proposal fan-out', () => {
  it('excludes the proposal author from recipients', () => {
    const notifications = mapGroupProposalNotifications(
      {
        id: 'gu-fan',
        block_height: 201,
        block_timestamp: '1730000004000000000',
        receipt_id: 'rcpt-fan',
        operation: 'proposal_created',
        author: 'owner.testnet',
        group_id: 'guild',
        member_id: null,
        role: null,
        proposal_id: 'p-1',
        proposal_type: 'add_member',
        status: 'open',
        title: 'Add Alice',
        description: null,
        sequence_number: 1,
      },
      ['owner.testnet', 'member1.testnet', 'member2.testnet']
    );
    // owner.testnet is the author → should be excluded (self-notification)
    const recipients = notifications.map((n) => n.recipient);
    expect(recipients).not.toContain('owner.testnet');
    expect(recipients).toEqual(['member1.testnet', 'member2.testnet']);
  });
});

describe('mention notifications', () => {
  it('generates mention notifications from post value.mentions', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'du-mention-1',
        value: JSON.stringify({
          v: 1,
          text: 'hey @bob.testnet @carol.testnet',
          mentions: ['bob.testnet', 'carol.testnet'],
        }),
      })
    );

    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(2);
    expect(mentions.map((m) => m.recipient).sort()).toEqual([
      'bob.testnet',
      'carol.testnet',
    ]);
    expect(mentions[0]?.actor).toBe('alice.testnet');
    expect(mentions[0]?.context).toEqual(
      expect.objectContaining({ postId: 'main', path: 'alice/post/main' })
    );
  });

  it('suppresses self-mention (author mentions themselves)', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        value: JSON.stringify({
          v: 1,
          text: '@alice.testnet',
          mentions: ['alice.testnet'],
        }),
      })
    );

    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('generates mention alongside reply notification', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        parent_author: 'dave.testnet',
        parent_path: 'dave/post/root',
        value: JSON.stringify({
          v: 1,
          text: 'reply @bob.testnet',
          mentions: ['bob.testnet'],
        }),
      })
    );

    const types = notifications.map((n) => n.notificationType).sort();
    expect(types).toEqual(['mention', 'reply']);
  });

  it('handles null value gracefully', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({ value: null })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('handles malformed JSON in value', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({ value: 'not-json{' })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('handles value without mentions field', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        value: JSON.stringify({ v: 1, text: 'hi', hashtags: ['web3'] }),
      })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('does not read mentions from extra_data envelope', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        value: JSON.stringify({ v: 1, text: 'plain post' }),
        extra_data: JSON.stringify({
          mentions: ['bob.testnet'],
        }),
      })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('skips non-string entries in mentions array', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        value: JSON.stringify({
          v: 1,
          text: 'hi',
          mentions: ['bob.testnet', 42, null, '', 'carol.testnet'],
        }),
      })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(2);
    expect(mentions.map((m) => m.recipient).sort()).toEqual([
      'bob.testnet',
      'carol.testnet',
    ]);
  });

  it('does not generate mentions for non-post data types', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        data_type: 'reaction',
        target_account: 'bob.testnet',
        value: JSON.stringify({
          mentions: ['carol.testnet'],
        }),
      })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(0);
  });

  it('dedup keys are unique per mentioned account', () => {
    const notifications = mapDataUpdateNotifications(
      makeDataUpdate({
        id: 'du-dedup-mention',
        value: JSON.stringify({
          v: 1,
          text: 'hi',
          mentions: ['bob.testnet', 'carol.testnet'],
        }),
      })
    );
    const mentions = notifications.filter(
      (n) => n.notificationType === 'mention'
    );
    expect(mentions).toHaveLength(2);
    expect(mentions[0]?.dedupeKey).not.toBe(mentions[1]?.dedupeKey);
  });
});
