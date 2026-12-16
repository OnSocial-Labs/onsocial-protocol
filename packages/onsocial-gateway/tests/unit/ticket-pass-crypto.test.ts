import { describe, expect, it } from 'vitest';
import {
  encodeTicketPassPresentQr,
  parseTicketPassPresentScan,
  verifyTicketPassLivePayload,
} from '../../src/services/ticket-pass/crypto.js';
import {
  resetTicketPassPresentationStoreForTests,
  ticketPassPresentationStore,
} from '../../src/services/ticket-pass/store.js';

describe('ticket-pass crypto', () => {
  it('rejects malformed and expired live payloads', () => {
    expect(verifyTicketPassLivePayload('not-a-pass').ok).toBe(false);
    expect(
      verifyTicketPassLivePayload('os2|night-drive|night-drive:1|1|a|b|c').ok
    ).toBe(false);
    const staleExp = Date.now() - 60_000;
    expect(
      verifyTicketPassLivePayload(
        `os2|night-drive|night-drive:1|${staleExp}|AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA|BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB|CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC`
      ).ok
    ).toBe(false);
  });

  it('encodes os4 presentation qr values', () => {
    const qr = encodeTicketPassPresentQr('abc123');
    expect(qr).toBe('os4|abc123');
    expect(parseTicketPassPresentScan(qr)).toEqual({ passId: 'abc123' });
  });
});

describe('ticket-pass presentation store', () => {
  it('stores and resolves active passes', async () => {
    resetTicketPassPresentationStoreForTests();
    const passId = ticketPassPresentationStore.generatePassId();
    const now = Date.now();
    await ticketPassPresentationStore.put({
      passId,
      collectionId: 'c',
      tokenId: 'c:1',
      ownerId: 'alice.testnet',
      expMs: now + 60_000,
      signedPayload: 'os2|a',
      sessionPublicKey: 'ed25519:abc',
      createdAtMs: now,
      revokedAtMs: null,
    });
    expect((await ticketPassPresentationStore.get(passId))?.signedPayload).toBe(
      'os2|a'
    );
    await ticketPassPresentationStore.revoke(passId, 'alice.testnet', now + 1);
    expect(await ticketPassPresentationStore.get(passId)).toBeNull();
  });
});
