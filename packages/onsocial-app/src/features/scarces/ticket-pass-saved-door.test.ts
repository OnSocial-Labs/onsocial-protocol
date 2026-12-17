import { describe, expect, it } from 'vitest';
import {
  savedTicketPassDoorEligible,
  savedTicketPassNeedsAppAccessRecovery,
} from '@/features/scarces/ticket-pass-saved-door';
import { encodeTicketPassLivePayload } from '@/features/scarces/ticket-pass-live';

describe('ticket-pass-saved-door', () => {
  it('rejects missing and expired saves', async () => {
    expect(
      await savedTicketPassDoorEligible(null, {
        ownerId: 'alice.near',
        collectionId: 'night',
        checkPresentation: false,
      })
    ).toEqual({ ok: false, reason: 'missing' });

    const payload = encodeTicketPassLivePayload({
      format: 'os2',
      collectionId: 'night',
      tokenId: 'night:1',
      expMs: Date.now() - 1,
      publicKeyB64u: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
      nonceB64u: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
      signatureB64u:
        'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
    })!;

    expect(
      await savedTicketPassDoorEligible(
        {
          tokenId: 'night:1',
          ownerId: 'alice.near',
          payload,
          expMs: Date.now() - 1,
        },
        { ownerId: 'alice.near', collectionId: 'night', checkPresentation: false }
      )
    ).toEqual({ ok: false, reason: 'expired' });
  });

  it('flags recovery reasons', () => {
    expect(savedTicketPassNeedsAppAccessRecovery('owner_key')).toBe(true);
    expect(savedTicketPassNeedsAppAccessRecovery('presentation')).toBe(true);
    expect(savedTicketPassNeedsAppAccessRecovery('expired')).toBe(false);
  });
});