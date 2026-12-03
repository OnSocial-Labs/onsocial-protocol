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
    expect(
      notes.filter((note) => note.notificationType === 'scarces_received')
    ).toEqual([]);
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
    expect(
      notes.some((note) => note.notificationType === 'scarces_received')
    ).toBe(false);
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
    expect(
      notes.some((note) => note.notificationType === 'scarces_received')
    ).toBe(false);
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
    expect(
      notes.some((note) => note.notificationType === 'scarces_received')
    ).toBe(false);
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

  it('pays a royalty beside the sale and does not also tell the seller', async () => {
    const receipt = 'rcpt-royalty';
    const royalty = {
      operation: 'royalty_paid' as const,
      author: 'creator.testnet',
      creator_id: 'creator.testnet',
      buyer_id: 'buyer.testnet',
      seller_id: 'seller.testnet',
      token_id: 's:325',
      price: '1000000000000000000000000',
      amount: '98000000000000000000000',
      scarce_contract_id: 'scarces.near',
      app_id: null,
      collection_id: null,
    };
    const purchase = await mapScarcesEventBatch([
      row({
        id: 'xfer',
        operation: 'transfer',
        receipt_id: receipt,
        sender_id: 'seller.testnet',
        receiver_id: 'buyer.testnet',
        author: 'seller.testnet',
        memo: MARKETPLACE_SETTLEMENT_MEMOS.purchase,
        price: null,
      }),
      row({
        id: 'sale',
        operation: 'purchase',
        receipt_id: receipt,
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
        price: '1000000000000000000000000',
      }),
      row({
        id: 'royalty',
        receipt_id: receipt,
        ...royalty,
      }),
    ]);
    expect(purchase.map((note) => note.notificationType).sort()).toEqual([
      'royalty_paid',
      'scarces_sold',
    ]);
    expect(
      purchase.find((note) => note.notificationType === 'scarces_sold')
    ).toMatchObject({
      recipient: 'seller.testnet',
      actor: 'buyer.testnet',
    });
    expect(
      purchase.find((note) => note.notificationType === 'royalty_paid')
    ).toMatchObject({
      recipient: 'creator.testnet',
      actor: 'buyer.testnet',
      context: { amount: '98000000000000000000000', tokenId: 's:325' },
    });

    const sellerIsPayee = await mapScarcesEventBatch([
      row({
        id: 'auction-xfer',
        operation: 'transfer',
        receipt_id: 'rcpt-auction-royalty',
        sender_id: 'seller.testnet',
        receiver_id: 'buyer.testnet',
        author: 'seller.testnet',
        memo: MARKETPLACE_SETTLEMENT_MEMOS.auction,
        price: null,
      }),
      row({
        id: 'auction',
        operation: 'auction_settled',
        receipt_id: 'rcpt-auction-royalty',
        author: 'buyer.testnet',
        buyer_id: 'buyer.testnet',
        winner_id: 'buyer.testnet',
        seller_id: 'seller.testnet',
      }),
      row({
        id: 'auction-royalty',
        receipt_id: 'rcpt-auction-royalty',
        ...royalty,
        author: 'seller.testnet',
        creator_id: 'seller.testnet',
      }),
    ]);
    expect(sellerIsPayee.map((note) => note.notificationType)).toEqual([
      'scarces_sold',
    ]);
    expect(sellerIsPayee[0]?.recipient).toBe('seller.testnet');
  });
});

describe('royalty event fields', () => {
  it('matches emit_royalty_paid and the seller skip on an external purchase', () => {
    const events = contract('contracts/scarces-onsocial/src/events/scarce.rs');
    expect(events).toContain('pub fn emit_royalty_paid');
    expect(events).toContain('.field("creator_id", e.recipient_id)');
    expect(events).toContain('.field("buyer_id", e.buyer_id)');
    expect(events).toContain('.field("seller_id", e.seller_id)');
    expect(events).toContain('.field("token_id", e.token_id)');
    expect(events).toContain('.field("price", e.sale_price)');
    expect(events).toContain('.field("amount", e.amount)');
    expect(
      contract('contracts/scarces-onsocial/src/sale/purchase.rs')
    ).toContain('recipient_id != &seller_id');
    expect(
      contract('contracts/scarces-onsocial/src/fees/routing.rs')
    ).toContain('emit_royalty_paid');
    expect(
      contract('contracts/scarces-onsocial/src/sale/auction.rs')
    ).toContain('settle_secondary_sale');
  });
});
