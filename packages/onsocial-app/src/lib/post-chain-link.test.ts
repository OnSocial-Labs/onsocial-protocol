import { describe, expect, it } from 'vitest';
import { nearExplorerReceiptHref } from '@/lib/app-config';
import { postChainExplorerHref } from '@/lib/post-tx-hash';

describe('post chain link', () => {
  it('opens a real receipt and ignores a stub id', () => {
    expect(
      nearExplorerReceiptHref('4zT5AU8KwN5LQL62vr4z7zYXqqvDug85hqWHUWdSv4fF')
    ).toContain('/hash/4zT5AU8KwN5LQL62vr4z7zYXqqvDug85hqWHUWdSv4fF');
    expect(nearExplorerReceiptHref('receipt-root-post')).toBeNull();
    expect(nearExplorerReceiptHref('')).toBeNull();
  });

  it('uses the receipt when this browser has no transaction hash', () => {
    expect(
      postChainExplorerHref({
        accountId: 'test05.onsocial.testnet',
        postId: '1792390404475',
        receiptId: '4zT5AU8KwN5LQL62vr4z7zYXqqvDug85hqWHUWdSv4fF',
      })
    ).toContain('/hash/4zT5AU8KwN5LQL62vr4z7zYXqqvDug85hqWHUWdSv4fF');
  });
});
