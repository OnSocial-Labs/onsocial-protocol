import { describe, expect, it } from 'vitest';
import {
  canonicalAtAccountPathname,
  normalizeAccountRoute,
} from './account-route';

describe('normalizeAccountRoute', () => {
  it('returns the account id for @-prefixed routes', () => {
    expect(normalizeAccountRoute('@greenghost.testnet')).toBe(
      'greenghost.testnet'
    );
  });

  it('lowercases mixed-case @ routes (NEAR ids are case-insensitive)', () => {
    // Fail-before: returned BerrySamba.testnet and fetchPublicPageData 404'd.
    expect(normalizeAccountRoute('@BerrySamba.testnet')).toBe(
      'berrysamba.testnet'
    );
    expect(normalizeAccountRoute('@BERRYSAMBA.TESTNET')).toBe(
      'berrysamba.testnet'
    );
  });

  it('returns null when the route is missing the @ prefix', () => {
    expect(normalizeAccountRoute('greenghost.testnet')).toBeNull();
  });

  it('returns null when the route does not include an account id', () => {
    expect(normalizeAccountRoute('@')).toBeNull();
  });

  it('decodes and trims the route segment', () => {
    expect(normalizeAccountRoute('%40alice.testnet%20')).toBe('alice.testnet');
  });
});

describe('canonicalAtAccountPathname', () => {
  it('returns null when the @ segment is already lowercase', () => {
    expect(
      canonicalAtAccountPathname('/@berrysamba.testnet/collectibles')
    ).toBeNull();
    expect(canonicalAtAccountPathname('/@alice.near')).toBeNull();
  });

  it('rewrites mixed-case @ heads and keeps the path suffix', () => {
    expect(
      canonicalAtAccountPathname('/@BerrySamba.testnet/collectibles')
    ).toBe('/@berrysamba.testnet/collectibles');
    expect(canonicalAtAccountPathname('/@GreenGhost.testnet')).toBe(
      '/@greenghost.testnet'
    );
    expect(
      canonicalAtAccountPathname('/@Ada.Near/posts/1/quotes')
    ).toBe('/@ada.near/posts/1/quotes');
  });

  it('ignores non-account paths', () => {
    expect(canonicalAtAccountPathname('/home')).toBeNull();
    expect(canonicalAtAccountPathname('/collectibles')).toBeNull();
    expect(canonicalAtAccountPathname('BerrySamba.testnet')).toBeNull();
  });
});
