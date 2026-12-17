import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PASS_DEEP_LINK_REMOUNT_MS,
  cancelPassDeepLinkDrop,
  clearPassDeepLinkIntentForTests,
  readPassDeepLinkIntent,
  resolvePassDeepLink,
  schedulePassDeepLinkDrop,
  writePassDeepLinkIntent,
  type PassDeepLinkRecord,
} from '@/features/scarces/collection-pass-deep-link';

const COLLECTION = 'gate-pass';
const TOKEN = 'gate-pass:1';
const PAGE = '/collection/gate-pass';
const NOW = 1_700_000_000_000;

function decide(
  overrides: Partial<Parameters<typeof resolvePassDeepLink>[0]> = {}
) {
  return resolvePassDeepLink({
    suspendDock: false,
    isPassKind: true,
    collectionId: COLLECTION,
    pathname: PAGE,
    search: `?pass=1&t=${TOKEN}`,
    ownedPassTokenId: null,
    now: NOW,
    record: null,
    ...overrides,
  });
}

afterEach(() => {
  vi.useRealTimers();
  clearPassDeepLinkIntentForTests();
});

describe('resolvePassDeepLink', () => {
  it('does not consume or strip ?pass=1 while the drop is parked', () => {
    const record: PassDeepLinkRecord = {
      tokenId: 'gate-pass:9',
      consumedAt: NOW,
    };
    const parked = decide({
      suspendDock: true,
      search: '?pass=1&t=other-drop:4',
      pathname: '/@alice.testnet',
      record,
    });
    expect(parked).toEqual({
      record,
      openTokenId: null,
      nextSearch: null,
      owned: false,
    });

    const otherPage = decide({
      pathname: '/collection/other-drop',
      search: '?pass=1&t=other-drop:4',
    });
    expect(otherPage.nextSearch).toBeNull();
    expect(otherPage.openTokenId).toBeNull();
    expect(otherPage.owned).toBe(false);
  });

  it('reopens across a hydration remount and not on a later visit', () => {
    const first = decide();
    expect(first.openTokenId).toBe(TOKEN);
    expect(first.nextSearch).toBe(`t=${encodeURIComponent(TOKEN)}`);
    expect(first.record).toEqual({ tokenId: TOKEN, consumedAt: NOW });

    const remount = decide({
      search: first.nextSearch ?? '',
      record: first.record,
      now: NOW + PASS_DEEP_LINK_REMOUNT_MS,
    });
    expect(remount.openTokenId).toBe(TOKEN);
    expect(remount.nextSearch).toBeNull();

    const later = decide({
      search: '',
      record: first.record,
      now: NOW + PASS_DEEP_LINK_REMOUNT_MS + 1,
    });
    expect(later.openTokenId).toBeNull();
    expect(later.record).toBeNull();
    expect(later.nextSearch).toBeNull();
  });

  it('drops the handoff on close and on unmount so a later open stays shut', () => {
    const first = decide();
    expect(first.record).not.toBeNull();
    writePassDeepLinkIntent(COLLECTION, first.record!);

    writePassDeepLinkIntent(COLLECTION, null);
    const afterClose = decide({
      search: '',
      record: readPassDeepLinkIntent(COLLECTION),
      now: NOW,
    });
    expect(afterClose.openTokenId).toBeNull();

    writePassDeepLinkIntent(COLLECTION, first.record!);
    vi.useFakeTimers();
    schedulePassDeepLinkDrop(COLLECTION, first.record!);
    vi.runAllTimers();
    expect(readPassDeepLinkIntent(COLLECTION)).toBeNull();

    writePassDeepLinkIntent(COLLECTION, first.record!);
    schedulePassDeepLinkDrop(COLLECTION, first.record!);
    cancelPassDeepLinkDrop(COLLECTION);
    vi.runAllTimers();
    expect(readPassDeepLinkIntent(COLLECTION)?.tokenId).toBe(TOKEN);
  });
});
