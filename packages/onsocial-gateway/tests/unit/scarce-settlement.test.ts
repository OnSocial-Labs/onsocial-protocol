import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MARKETPLACE_SETTLEMENT_MEMOS } from '../../src/services/notifications/scarce-settlement.js';
import {
  mapScarcesEventBatch,
  type ScarcesEventRow,
} from '../../src/services/notifications/worker.js';

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../..'
);

function contract(relativePath: string): string {
  return readFileSync(path.join(repoRoot, relativePath), 'utf8');
}

function row(
  partial: Partial<ScarcesEventRow> &
    Pick<ScarcesEventRow, 'id' | 'operation' | 'receipt_id'>
): ScarcesEventRow {
  return {
    block_height: 10,
    block_timestamp: '1730000000000000000',
    event_type: 'SCARCE_UPDATE',
    author: 'seller.testnet',
    token_id: 't1',
    collection_id: 'collection-1',
    listing_id: null,
    owner_id: null,
    creator_id: null,
    buyer_id: null,
    seller_id: null,
    bidder: null,
    winner_id: null,
    sender_id: null,
    receiver_id: null,
    account_id: null,
    amount: null,
    price: '500',
    bid_amount: null,
    app_id: null,
    scarce_contract_id: null,
    memo: null,
    token_ids: null,
    receivers: null,
    quantity: null,
    ...partial,
  };
}

describe('marketplace settlement memos', () => {
  it('matches the contract strings', () => {
    expect(
      contract('contracts/scarces-onsocial/src/sale/purchase.rs')
    ).toContain(MARKETPLACE_SETTLEMENT_MEMOS.purchase);
    expect(
      contract('contracts/scarces-onsocial/src/sale/auction.rs')
    ).toContain(MARKETPLACE_SETTLEMENT_MEMOS.auction);
    expect(contract('contracts/scarces-onsocial/src/offer/token.rs')).toContain(
      MARKETPLACE_SETTLEMENT_MEMOS.offer
    );
    expect(
      contract('contracts/scarces-onsocial/src/offer/collection.rs')
    ).toContain(MARKETPLACE_SETTLEMENT_MEMOS.collectionOffer);
    expect(
      contract('contracts/scarces-onsocial/src/scarce/transfer.rs')
    ).toContain(MARKETPLACE_SETTLEMENT_MEMOS.revert);
  });
});

describe('marketplace settlement sequences', () => {
  async function settle(
    transferMemo: string,
    sale: Partial<ScarcesEventRow> & Pick<ScarcesEventRow, 'operation'>
  ) {
    const receipt = `rcpt-${sale.operation}`;
    return mapScarcesEventBatch([
      row({
        id: `${receipt}-transfer`,
        operation: 'transfer',
        receipt_id: receipt,
        author: 'seller.testnet',
        sender_id: 'seller.testnet',
        receiver_id: 'buyer.testnet',
        memo: transferMemo,
        price: null,
      }),
      row({
        id: `${receipt}-sale`,
        receipt_id: receipt,
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
        ...sale,
      }),
    ]);
  }

  it('does not tell the buyer they received a purchase', async () => {
    const notes = await settle(MARKETPLACE_SETTLEMENT_MEMOS.purchase, {
      operation: 'purchase',
    });
    expect(notes.filter((note) => note.notificationType === 'scarces_received')).toEqual(
      []
    );
    expect(notes).toEqual([
      expect.objectContaining({
        notificationType: 'scarces_sold',
        recipient: 'seller.testnet',
        actor: 'buyer.testnet',
      }),
    ]);
  });

  it('does not tell the winner they received an auction settlement', async () => {
    const notes = await settle(MARKETPLACE_SETTLEMENT_MEMOS.auction, {
      operation: 'auction_settled',
      winner_id: 'buyer.testnet',
    });
    expect(notes.some((note) => note.notificationType === 'scarces_received')).toBe(
      false
    );
    expect(notes[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'seller.testnet',
      actor: 'buyer.testnet',
    });
  });

  it('does not tell the buyer they received an accepted offer', async () => {
    const notes = await settle(MARKETPLACE_SETTLEMENT_MEMOS.offer, {
      operation: 'offer_accepted',
      event_type: 'OFFER_UPDATE',
    });
    expect(notes.some((note) => note.notificationType === 'scarces_received')).toBe(
      false
    );
    expect(notes[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'seller.testnet',
    });
  });

  it('does not tell the buyer they received an accepted collection offer', async () => {
    const notes = await settle(MARKETPLACE_SETTLEMENT_MEMOS.collectionOffer, {
      operation: 'collection_offer_accepted',
      event_type: 'OFFER_UPDATE',
    });
    expect(notes.some((note) => note.notificationType === 'scarces_received')).toBe(
      false
    );
    expect(notes[0]).toMatchObject({
      notificationType: 'scarces_sold',
      recipient: 'seller.testnet',
    });
  });

  it('drops a reverted transfer and still keeps a real gift', async () => {
    const notes = await mapScarcesEventBatch([
      row({
        id: 'revert',
        operation: 'transfer',
        receipt_id: 'rcpt-revert',
        author: 'buyer.testnet',
        sender_id: 'buyer.testnet',
        receiver_id: 'seller.testnet',
        memo: MARKETPLACE_SETTLEMENT_MEMOS.revert,
        price: null,
      }),
      row({
        id: 'gift',
        operation: 'transfer',
        receipt_id: 'rcpt-gift',
        author: 'sender.testnet',
        sender_id: 'sender.testnet',
        receiver_id: 'receiver.testnet',
        memo: 'gift',
        price: null,
      }),
    ]);
    expect(notes.map((note) => note.dedupeKey)).toEqual([
      'gift:scarces_received:receiver.testnet',
    ]);
    expect(notes[0]?.context).toMatchObject({ gift: true });
  });

  it('skips a transfer whose receipt settles even when the memo is absent', async () => {
    const notes = await mapScarcesEventBatch([
      row({
        id: 'xfer',
        operation: 'transfer',
        receipt_id: 'rcpt-same',
        sender_id: 'seller.testnet',
        receiver_id: 'buyer.testnet',
        author: 'seller.testnet',
        memo: null,
        price: null,
      }),
      row({
        id: 'sale',
        operation: 'purchase',
        receipt_id: 'rcpt-same',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
      }),
    ]);
    expect(notes).toHaveLength(1);
    expect(notes[0]?.notificationType).toBe('scarces_sold');
  });
});
