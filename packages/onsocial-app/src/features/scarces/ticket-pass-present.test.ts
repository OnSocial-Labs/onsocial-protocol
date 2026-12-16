import { describe, expect, it } from 'vitest';
import { encode } from 'uqr';
import {
  encodeTicketPassPresentQr,
  isTicketPassDoorScan,
  isTicketPassPresentQr,
  parseTicketPassPresentScan,
  ticketPassQrDisplayValue,
} from '@/features/scarces/ticket-pass-present';

describe('ticket-pass-present', () => {
  it('encodes and parses os4 presentation ids', () => {
    const passId = 'a1b2c3d4e5f6';
    const qr = encodeTicketPassPresentQr(passId);
    expect(qr).toBe(`os4|${passId}`);
    expect(parseTicketPassPresentScan(qr)).toBe(passId);
    expect(parseTicketPassPresentScan('  os4|abc  ')).toBe('abc');
    expect(parseTicketPassPresentScan('os3|x')).toBeNull();
  });

  it('fits os4 in a standard QR', () => {
    const qr = encodeTicketPassPresentQr(
      '0123456789abcdef0123456789abcdef'
    );
    expect(() => encode(qr, { ecc: 'M' })).not.toThrow();
    expect(qr.length).toBeLessThan(80);
  });

  it('recognizes door scans', () => {
    expect(isTicketPassDoorScan('os2|a|1|2|pk|n|s')).toBe(true);
    expect(isTicketPassDoorScan('os3|a|1|2|pk|n|s')).toBe(true);
    expect(isTicketPassDoorScan('os4|deadbeef')).toBe(true);
    expect(isTicketPassDoorScan('not-a-pass')).toBe(false);
  });

  it('passes through display value', () => {
    const raw = 'os4|abc';
    expect(ticketPassQrDisplayValue(`  ${raw}  `)).toBe(raw);
  });

  it('detects presentation qr values', () => {
    expect(isTicketPassPresentQr('os4|abc')).toBe(true);
    expect(isTicketPassPresentQr('os2|a|1|2|pk|n|s')).toBe(false);
  });
});