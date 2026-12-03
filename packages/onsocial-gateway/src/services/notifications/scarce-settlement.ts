/**
 * Marketplace settlement moves the token with `transfer` before it emits the
 * sale. Those memos are the contract strings. A copy change that is not
 * reflected here fails `scarce-settlement.test.ts`.
 */
export const MARKETPLACE_SETTLEMENT_MEMOS = {
  purchase: 'Purchased on OnSocial Marketplace',
  auction: 'Auction settled on OnSocial Marketplace',
  offer: 'Offer accepted on OnSocial Marketplace',
  collectionOffer: 'Collection offer accepted on OnSocial Marketplace',
  revert: 'transfer reverted',
} as const;

export const MARKETPLACE_SETTLEMENT_MEMO_LIST = Object.values(
  MARKETPLACE_SETTLEMENT_MEMOS
);

const SETTLEMENT_MEMO_SET = new Set<string>(MARKETPLACE_SETTLEMENT_MEMO_LIST);

/** Operations that settle a sale on the same receipt as the preceding transfer. */
export const SETTLEMENT_OPERATIONS = [
  'purchase',
  'auction_settled',
  'offer_accepted',
  'collection_offer_accepted',
  'purchased',
] as const;

const SETTLEMENT_OPERATION_SET = new Set<string>(SETTLEMENT_OPERATIONS);

export function isMarketplaceSettlementMemo(
  memo: string | null | undefined
): boolean {
  const text = memo?.trim();
  if (!text) return false;
  return SETTLEMENT_MEMO_SET.has(text);
}

export function isSettlementOperation(
  operation: string | null | undefined
): boolean {
  const text = operation?.trim();
  if (!text) return false;
  return SETTLEMENT_OPERATION_SET.has(text);
}
