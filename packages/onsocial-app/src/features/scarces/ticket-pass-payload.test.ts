import { describe, expect, it } from 'vitest';
import {
  encodeTicketPassPayload,
  isPassMediumKind,
  parseTicketPassPayload,
  passStaffVoice,
  ticketPassLiveCodePreview,
  ticketPassOriginLabel,
  ticketPassRemaining,
  ticketPassSeatLabel,
  showPassQrHint,
  showPassQrPlate,
  ticketPassStatusLabel,
} from '@/features/scarces/ticket-pass-payload';

describe('ticket-pass-payload', () => {
  it('encodes and parses os1 payloads', () => {
    const encoded = encodeTicketPassPayload('night-drive', 'night-drive:3');
    expect(encoded).toBe('os1:night-drive:night-drive:3');
    expect(parseTicketPassPayload(encoded!)).toEqual({
      collectionId: 'night-drive',
      tokenId: 'night-drive:3',
    });
  });

  it('parses live os3 payloads for collection + token', () => {
    expect(
      parseTicketPassPayload(
        'os3|night-drive|night-drive:3|1700000000000|pk|nonce|sig',
        'night-drive'
      )
    ).toEqual({
      collectionId: 'night-drive',
      tokenId: 'night-drive:3',
    });
  });

  it('parses live os2 payloads for collection + token', () => {
    expect(
      parseTicketPassPayload(
        'os2|night-drive|night-drive:3|1700000000000|pk|nonce|sig',
        'night-drive'
      )
    ).toEqual({
      collectionId: 'night-drive',
      tokenId: 'night-drive:3',
    });
    expect(
      parseTicketPassPayload(
        'os2|other|other:1|1700000000000|pk|nonce|sig',
        'night-drive'
      )
    ).toBeNull();
  });

  it('parses bare token ids for the expected collection', () => {
    expect(parseTicketPassPayload('night-drive:3', 'night-drive')).toEqual({
      collectionId: 'night-drive',
      tokenId: 'night-drive:3',
    });
    expect(parseTicketPassPayload('other:1', 'night-drive')).toBeNull();
    expect(parseTicketPassPayload('s:post')).toBeNull();
  });

  it('rejects payloads for a different collection', () => {
    expect(
      parseTicketPassPayload('os1:other:other:1', 'night-drive')
    ).toBeNull();
  });

  it('identifies pass mediums and staff voice', () => {
    expect(isPassMediumKind('ticket')).toBe(true);
    expect(isPassMediumKind('membership')).toBe(true);
    expect(isPassMediumKind('coupon')).toBe(true);
    expect(isPassMediumKind('writing')).toBe(false);
    expect(passStaffVoice('ticket')).toBe('admit');
    expect(passStaffVoice('membership')).toBe('admit');
    expect(passStaffVoice('coupon')).toBe('redeem');
  });

  it('computes remaining check-ins and status copy', () => {
    expect(ticketPassRemaining({ redeemCount: 0, maxRedeems: 1 })).toBe(1);
    expect(ticketPassRemaining({ redeemCount: 1, maxRedeems: 1 })).toBe(0);
    expect(
      ticketPassRemaining({ redeemCount: 0, maxRedeems: null })
    ).toBeNull();

    expect(
      ticketPassStatusLabel({
        isValid: true,
        isFullyRedeemed: false,
        isRevoked: false,
        isExpired: false,
        redeemCount: 0,
        maxRedeems: 1,
      })
    ).toBe('1 check-in left');

    expect(
      ticketPassStatusLabel({
        isValid: false,
        isFullyRedeemed: true,
        isRevoked: false,
        isExpired: false,
        redeemCount: 1,
        maxRedeems: 1,
      })
    ).toBe('Fully checked in');

    expect(
      ticketPassStatusLabel({
        isValid: true,
        isFullyRedeemed: false,
        isRevoked: false,
        isExpired: false,
        redeemCount: 0,
        maxRedeems: 1,
        voice: 'redeem',
      })
    ).toBe('1 redeem left');

    expect(
      ticketPassStatusLabel({
        isValid: false,
        isFullyRedeemed: true,
        isRevoked: false,
        isExpired: false,
        redeemCount: 1,
        maxRedeems: 1,
        voice: 'redeem',
      })
    ).toBe('Fully redeemed');

    expect(
      ticketPassStatusLabel({
        isValid: true,
        isFullyRedeemed: false,
        isRevoked: false,
        isExpired: false,
        redeemCount: 7,
        maxRedeems: 10,
        voice: 'redeem',
      })
    ).toBe('3 redeems left · used 7');

    expect(
      ticketPassStatusLabel({
        isValid: true,
        isFullyRedeemed: false,
        isRevoked: false,
        isExpired: false,
        redeemCount: 7,
        maxRedeems: 10,
        voice: 'admit',
      })
    ).toBe('3 check-ins left · used 7');
  });

  it('shows a guest seat label instead of collection:id', () => {
    expect(ticketPassSeatLabel('onsocial-14oliw:1')).toBe('Pass #1');
    expect(ticketPassSeatLabel('night-drive:12')).toBe('Pass #12');
    expect(ticketPassSeatLabel('')).toBe('Pass');
    expect(ticketPassSeatLabel('night-drive:12', 'admit')).toBe('Pass #12');
    expect(ticketPassSeatLabel('night-drive:12', 'redeem')).toBe('Coupon #12');
    expect(ticketPassSeatLabel('', 'redeem')).toBe('Coupon');
  });

  it('previews live pass codes without truncating short values', () => {
    expect(ticketPassLiveCodePreview('os2|a|1|x')).toBe('os2|a|1|x');
    expect(
      ticketPassLiveCodePreview(
        'os2|onsocial-1|token:1|1710000000000|pk|nonce|sigABCDEF'
      )
    ).toBe('os2|onsoci…ABCDEF');
  });

  it('flags received passes when owner differs from minter', () => {
    expect(
      ticketPassOriginLabel({
        ownerId: 'test05.onsocial.testnet',
        minterId: 'test05.onsocial.testnet',
      })
    ).toBeNull();
    expect(
      ticketPassOriginLabel({
        ownerId: 'bob.near',
        minterId: 'alice.near',
      })
    ).toBe('Received');
  });

  it('labels refunded passes', () => {
    expect(
      ticketPassStatusLabel({
        isValid: true,
        isFullyRedeemed: false,
        isRevoked: false,
        isExpired: false,
        isRefunded: true,
        redeemCount: 0,
        maxRedeems: 1,
      })
    ).toBe('Refunded');
  });

  it('keeps the QR plate for owner prepare only — guests stay clean', () => {
    expect(
      showPassQrPlate({
        livePayload: 'os2|a|a:1|x',
        liveReady: true,
        liveError: null,
        viewerIsOwner: false,
      })
    ).toBe(true);
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: false,
        liveError: null,
        viewerIsOwner: true,
      })
    ).toBe(true);
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: false,
        liveError: null,
        viewerIsOwner: false,
      })
    ).toBe(false);
    expect(
      showPassQrHint({
        livePayload: null,
        liveReady: true,
        liveError: 'Only the pass owner can save this pass.',
        viewerIsOwner: false,
      })
    ).toBeNull();
    expect(
      showPassQrHint({
        livePayload: null,
        liveReady: false,
        liveError: null,
        viewerIsOwner: true,
      })
    ).toBe('Preparing pass code…');
    expect(
      showPassQrHint({
        livePayload: null,
        liveReady: true,
        liveError: 'Connect once to save this pass.',
        viewerIsOwner: false,
        connectLiveHint: 'Connect once to save this pass.',
      })
    ).toBe('Connect once to save this pass.');
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: true,
        liveError: null,
        viewerIsOwner: true,
      })
    ).toBe(true);
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: true,
        liveError: 'Connect once to save this pass.',
        viewerIsOwner: true,
        connectLiveHint: 'Connect once to save this pass.',
      })
    ).toBe(false);
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: true,
        liveError: null,
        viewerIsOwner: true,
        presentationPending: true,
      })
    ).toBe(true);
    expect(
      showPassQrHint({
        livePayload: null,
        liveReady: true,
        liveError: null,
        viewerIsOwner: true,
        presentationPending: true,
      })
    ).toBe('Saving door code…');
    expect(
      showPassQrHint({
        livePayload: null,
        liveReady: false,
        liveError: null,
        viewerIsOwner: true,
        doorChecking: true,
      })
    ).toBe('Checking door code…');
    expect(
      showPassQrPlate({
        livePayload: null,
        liveReady: false,
        liveError: null,
        viewerIsOwner: true,
        doorChecking: true,
      })
    ).toBe(true);
  });
});
